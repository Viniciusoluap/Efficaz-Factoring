import { requireRole, INTERNOS } from '@/lib/auth';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { calcularProrrogacao } from '@/lib/calculos';
import { differenceInDays } from 'date-fns';

// Normaliza a data (yyyy-MM-dd ou ISO) para meio-dia UTC, como na criação do título
const parseDia = (v: unknown) => {
  const s = String(v ?? '').slice(0, 10);
  const d = new Date(`${s}T12:00:00.000Z`);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(d.getTime()) ? d : null;
};

/**
 * Prorrogação (regra do dono): o encargo, o líquido do cliente e o spread originais ficam congelados.
 * A prorrogação cobra só a extensão, com a taxa nova, do D+2 do vencimento anterior até o D+2 da nova data.
 */
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await requireRole(INTERNOS);
  if (session instanceof NextResponse) return session;

  let body: any;
  try { body = await req.json(); } catch { return NextResponse.json({ error: 'Dados inválidos.' }, { status: 400 }); }

  try {
    const { novaData, taxaCliente, taxaFornecedor: taxaFornecedorProrr = 0 } = body ?? {};
    const taxaClienteNum = parseFloat(String(taxaCliente ?? '').replace(',', '.'));
    if (!novaData || !Number.isFinite(taxaClienteNum) || taxaClienteNum <= 0) {
      return NextResponse.json({ error: 'Nova data e taxa são obrigatórias.' }, { status: 400 });
    }

    const titulo = await prisma.titulo.findUnique({ where: { id: params.id } });
    if (!titulo) return NextResponse.json({ error: 'Título não encontrado.' }, { status: 404 });
    if (titulo.status === 'LIQUIDADO' || titulo.status === 'CANCELADO') {
      return NextResponse.json({ error: 'Título liquidado ou cancelado não pode ser prorrogado.' }, { status: 400 });
    }

    const dataVencAnterior = parseDia(titulo.dataVencimento.toISOString())!;
    const dataVencNova = parseDia(novaData);
    if (!dataVencNova) return NextResponse.json({ error: 'Nova data inválida.' }, { status: 400 });
    if (differenceInDays(dataVencNova, dataVencAnterior) < 1) {
      return NextResponse.json({ error: 'Nova data deve ser posterior ao vencimento atual.' }, { status: 400 });
    }

    const taxaFornecedorNum = parseFloat(String(taxaFornecedorProrr).replace(',', '.')) || 0;
    const taxaFornFinal = taxaFornecedorNum > 0 ? taxaFornecedorNum : Number(titulo.taxaFornecedor);
    const valor = Number(titulo.valor);

    const ext = calcularProrrogacao({
      valor,
      taxaCliente: taxaClienteNum,
      taxaFornecedor: taxaFornFinal,
      vencimentoAnterior: dataVencAnterior,
      novoVencimento: dataVencNova,
    });

    const prorrogacao = await prisma.$transaction(async (tx) => {
      const p = await tx.prorrogacao.create({
        data: {
          tituloId: params.id,
          dataVencAnterior,
          dataVencNova,
          taxaCliente: taxaClienteNum,
          encargoProrrogacao: ext.encargo,
          custoProrrogacao: ext.custo,
        },
      });
      // Só a data muda; valores contratados ficam como estavam
      await tx.titulo.update({
        where: { id: params.id },
        data: {
          dataVencimento: dataVencNova,
          prazo: differenceInDays(dataVencNova, titulo.dataEmissao),
          ...(titulo.status === 'VENCIDO' ? { status: 'PENDENTE' as const } : {}),
        },
      });
      return p;
    });

    return NextResponse.json({
      encargoProrrogacao: ext.encargo,
      custoProrrogacao: ext.custo,
      spreadProrrogacao: ext.spread,
      diasCobrados: ext.diasCliente,
      prorrogacaoId: prorrogacao.id,
    });
  } catch (err) {
    console.error('[POST /api/titulos/[id]/prorrogar]', err);
    return NextResponse.json({ error: 'Erro ao prorrogar título.' }, { status: 500 });
  }
}
