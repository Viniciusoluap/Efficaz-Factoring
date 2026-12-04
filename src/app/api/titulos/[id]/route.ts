import { requireRole, INTERNOS, SO_ADMIN } from '@/lib/auth';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { sincronizarCobranca, cancelarCobrancaDoTitulo } from '@/lib/servicos/boletos';
import { calcularOperacao, calcularFiscal, validarTaxas } from '@/lib/calculos';

export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await requireRole(INTERNOS);
  if (session instanceof NextResponse) return session;

  const titulo = await prisma.titulo.findUnique({
    where: { id: params.id },
    include: { cliente: true, fornecedor: true, contrato: true, comunicacoes: true },
  });
  if (!titulo) return NextResponse.json({ error: 'Não encontrado.' }, { status: 404 });
  return NextResponse.json(titulo);
}

// Campos que a edição pode alterar diretamente. Valores financeiros nunca vêm do cliente:
// são recalculados aqui, com a configuração fiscal do banco (mesma regra da criação).
const CAMPOS_TEXTO = ['tipo', 'numero', 'emitenteNome', 'emitenteCpfCnpj', 'sacadoNome', 'sacadoCpfCnpj', 'observacoes', 'garantiaUrl'] as const;
const STATUS_VALIDOS = ['PENDENTE', 'APROVADO', 'VENCIDO', 'LIQUIDADO', 'PROTESTADO', 'CANCELADO'];
const TIPOS_VALIDOS = ['CHEQUE', 'BOLETO', 'PROMISSORIA'];

// Normaliza qualquer data (yyyy-MM-dd ou ISO) para meio-dia UTC do mesmo dia, como na criação
const parseDia = (v: unknown) => {
  const s = String(v ?? '').slice(0, 10);
  const d = new Date(`${s}T12:00:00.000Z`);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(d.getTime()) ? d : null;
};
const parseNum = (v: unknown) => {
  const n = parseFloat(String(v ?? '').replace(',', '.'));
  return Number.isFinite(n) ? n : null;
};

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await requireRole(INTERNOS);
  if (session instanceof NextResponse) return session;

  let body: any;
  try { body = await req.json(); } catch { return NextResponse.json({ error: 'Dados inválidos.' }, { status: 400 }); }

  const atual = await prisma.titulo.findUnique({ where: { id: params.id } });
  if (!atual) return NextResponse.json({ error: 'Título não encontrado.' }, { status: 404 });

  const data: any = {};
  for (const k of CAMPOS_TEXTO) {
    if (body[k] !== undefined) data[k] = body[k] === null ? null : String(body[k]);
  }
  if (data.tipo && !TIPOS_VALIDOS.includes(data.tipo)) return NextResponse.json({ error: 'Tipo inválido.' }, { status: 400 });
  if (body.status !== undefined) {
    if (!STATUS_VALIDOS.includes(body.status)) return NextResponse.json({ error: 'Status inválido.' }, { status: 400 });
    data.status = body.status;
  }

  const mudaFinanceiro = ['valor', 'taxaCliente', 'taxaFornecedor', 'dataEmissao', 'dataVencimento'].some(k => body[k] !== undefined);
  if (mudaFinanceiro) {
    const valor = body.valor !== undefined ? parseNum(body.valor) : Number(atual.valor);
    const taxaCliente = body.taxaCliente !== undefined ? parseNum(body.taxaCliente) : Number(atual.taxaCliente);
    const taxaFornecedor = body.taxaFornecedor !== undefined ? parseNum(body.taxaFornecedor) : Number(atual.taxaFornecedor);
    const dataEmissao = body.dataEmissao !== undefined ? parseDia(body.dataEmissao) : parseDia(atual.dataEmissao.toISOString());
    const dataVencimento = body.dataVencimento !== undefined ? parseDia(body.dataVencimento) : parseDia(atual.dataVencimento.toISOString());
    if (valor === null || valor <= 0 || taxaCliente === null || taxaCliente < 0 || taxaFornecedor === null || taxaFornecedor < 0 || !dataEmissao || !dataVencimento) {
      return NextResponse.json({ error: 'Valor, taxas ou datas inválidos.' }, { status: 400 });
    }

    const erroTaxa = validarTaxas(taxaCliente, taxaFornecedor);
    if (erroTaxa) return NextResponse.json({ error: erroTaxa }, { status: 400 });

    let config: any = null;
    try {
      const rows = await prisma.$queryRaw<any[]>`SELECT "taxaMinimaFiscal", "aliquotaImposto" FROM configuracoes WHERE id = 'default'`;
      config = rows[0] ?? null;
    } catch {}

    let resultado;
    try {
      resultado = calcularOperacao({ valor, taxaCliente, taxaFornecedor, dataEmissao, dataVencimento });
    } catch (e) {
      return NextResponse.json({ error: e instanceof Error ? e.message : 'Datas inválidas.' }, { status: 400 });
    }
    if (resultado.valorLiquidoCliente <= 0) {
      return NextResponse.json({ error: 'O valor do título é menor que o encargo (mínimo R$ 50,00); o líquido do cliente ficaria zero ou negativo.' }, { status: 400 });
    }
    const fiscal = calcularFiscal(
      resultado, valor, resultado.prazoEfetivo,
      Number(config?.taxaMinimaFiscal ?? 0.5),
      Number(config?.aliquotaImposto ?? 38.63),
    );
    Object.assign(data, {
      valor, taxaCliente, taxaFornecedor, dataEmissao, dataVencimento,
      prazo: resultado.prazo,
      encargo: resultado.encargo,
      valorLiquidoCliente: resultado.valorLiquidoCliente,
      custoCedente: resultado.custoCedente,
      spreadBruto: resultado.spreadBruto,
      taxaEspelho: fiscal.taxaEspelho,
      baseEspelho: fiscal.baseEspelho,
      impostoProvisao: fiscal.impostoProvisao,
      spreadLiquido: fiscal.spreadLiquido,
    });
  }

  const titulo = await prisma.titulo.update({ where: { id: params.id }, data });

  // Mantém o boleto do Asaas igual ao título
  let avisoAsaas: string | null = null;
  const abertoAntes = !['LIQUIDADO', 'CANCELADO'].includes(atual.status);
  if (abertoAntes && (titulo.status === 'LIQUIDADO' || titulo.status === 'CANCELADO')) {
    avisoAsaas = await cancelarCobrancaDoTitulo(atual);
  } else if (mudaFinanceiro && abertoAntes) {
    const mudouVenc = titulo.dataVencimento.getTime() !== atual.dataVencimento.getTime();
    const mudouValor = Number(titulo.valor) !== Number(atual.valor);
    if (mudouVenc || mudouValor) {
      avisoAsaas = await sincronizarCobranca(atual, {
        ...(mudouVenc ? { vencimento: titulo.dataVencimento } : {}),
        ...(mudouValor ? { valor: Number(titulo.valor) } : {}),
      });
    }
  }
  return NextResponse.json({ ...titulo, avisoAsaas });
}

export async function DELETE(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await requireRole(SO_ADMIN);
  if (session instanceof NextResponse) return session;

  const atual = await prisma.titulo.findUnique({ where: { id: params.id }, select: { id: true, status: true, boletoId: true, boletoProvedor: true } });
  if (!atual) return NextResponse.json({ error: 'Título não encontrado.' }, { status: 404 });
  // Excluir título com boleto em aberto no Asaas: cancela a cobrança lá também
  const avisoAsaas = ['LIQUIDADO', 'CANCELADO'].includes(atual.status) ? null : await cancelarCobrancaDoTitulo(atual);
  await prisma.titulo.delete({ where: { id: params.id } });
  return NextResponse.json({ ok: true, avisoAsaas });
}
