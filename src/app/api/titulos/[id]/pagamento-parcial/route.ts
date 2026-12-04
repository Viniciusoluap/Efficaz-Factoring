import { requireRole, INTERNOS } from '@/lib/auth';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';

/**
 * Pagamento parcial (regra do dono): registra valor e data do pagamento e reduz só o saldo
 * a receber. Encargo, líquido do cliente e spread contratados não mudam.
 */
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await requireRole(INTERNOS);
  if (session instanceof NextResponse) return session;

  let body: any;
  try { body = await req.json(); } catch { return NextResponse.json({ error: 'Dados inválidos.' }, { status: 400 }); }

  try {
    const pgtoNum = Math.round(parseFloat(String(body?.valorPagamento ?? '').replace(',', '.')) * 100) / 100;
    if (!Number.isFinite(pgtoNum) || pgtoNum <= 0) {
      return NextResponse.json({ error: 'Valor de pagamento inválido.' }, { status: 400 });
    }

    const titulo = await prisma.titulo.findUnique({
      where: { id: params.id },
      include: { pagamentos: { select: { valor: true } } },
    });
    if (!titulo) return NextResponse.json({ error: 'Título não encontrado.' }, { status: 404 });
    if (titulo.status === 'LIQUIDADO' || titulo.status === 'CANCELADO') {
      return NextResponse.json({ error: 'Título liquidado ou cancelado não aceita pagamento parcial.' }, { status: 400 });
    }

    const pago = titulo.pagamentos.reduce((s, p) => s + Number(p.valor), 0);
    const saldo = Math.round((Number(titulo.valor) - pago) * 100) / 100;
    if (pgtoNum >= saldo) {
      return NextResponse.json({
        error: 'O pagamento parcial precisa ser menor que o saldo. Para quitar, use Liquidar.',
      }, { status: 400 });
    }

    const pagamento = await prisma.pagamentoTitulo.create({
      data: { tituloId: params.id, valor: pgtoNum },
    });

    return NextResponse.json({
      pagamentoId: pagamento.id,
      valorPago: pgtoNum,
      saldo: Math.round((saldo - pgtoNum) * 100) / 100,
    });
  } catch (err) {
    console.error('[POST /api/titulos/[id]/pagamento-parcial]', err);
    return NextResponse.json({ error: 'Erro ao registrar pagamento parcial.' }, { status: 500 });
  }
}
