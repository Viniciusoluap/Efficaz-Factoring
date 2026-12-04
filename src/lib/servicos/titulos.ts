import { prisma } from '@/lib/prisma';
import { calcularProrrogacao } from '@/lib/calculos';
import { differenceInDays } from 'date-fns';
import { sincronizarCobranca, cancelarCobrancaDoTitulo } from './boletos';

// Ações sobre títulos usadas pelas telas (rotas /api/titulos/[id]/…) e pela Menina — mesma lógica.
export interface Resposta { status: number; body: any }
const resp = (body: any, init?: { status?: number }): Resposta => ({ body, status: init?.status ?? 200 });

// Normaliza a data (yyyy-MM-dd ou ISO) para meio-dia UTC, como na criação do título
const parseDia = (v: unknown) => {
  const s = String(v ?? '').slice(0, 10);
  const d = new Date(`${s}T12:00:00.000Z`);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(d.getTime()) ? d : null;
};

/**
 * Prorrogação (regra do dono): o encargo, o líquido do cliente e o spread originais ficam congelados.
 * Cobra só a extensão, com a taxa nova, do D+2 do vencimento anterior até o D+2 da nova data.
 */
export async function prorrogarTitulo(id: string, body: any): Promise<Resposta> {
  try {
    const { novaData, taxaCliente, taxaFornecedor: taxaFornecedorProrr = 0 } = body ?? {};
    const taxaClienteNum = parseFloat(String(taxaCliente ?? '').replace(',', '.'));
    if (!novaData || !Number.isFinite(taxaClienteNum) || taxaClienteNum <= 0) {
      return resp({ error: 'Nova data e taxa são obrigatórias.' }, { status: 400 });
    }

    const titulo = await prisma.titulo.findUnique({ where: { id: id } });
    if (!titulo) return resp({ error: 'Título não encontrado.' }, { status: 404 });
    if (titulo.status === 'LIQUIDADO' || titulo.status === 'CANCELADO') {
      return resp({ error: 'Título liquidado ou cancelado não pode ser prorrogado.' }, { status: 400 });
    }

    const dataVencAnterior = parseDia(titulo.dataVencimento.toISOString())!;
    const dataVencNova = parseDia(novaData);
    if (!dataVencNova) return resp({ error: 'Nova data inválida.' }, { status: 400 });
    if (differenceInDays(dataVencNova, dataVencAnterior) < 1) {
      return resp({ error: 'Nova data deve ser posterior ao vencimento atual.' }, { status: 400 });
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
          tituloId: id,
          dataVencAnterior,
          dataVencNova,
          taxaCliente: taxaClienteNum,
          encargoProrrogacao: ext.encargo,
          custoProrrogacao: ext.custo,
        },
      });
      // Só a data muda; valores contratados ficam como estavam
      await tx.titulo.update({
        where: { id: id },
        data: {
          dataVencimento: dataVencNova,
          prazo: differenceInDays(dataVencNova, titulo.dataEmissao),
          ...(titulo.status === 'VENCIDO' ? { status: 'PENDENTE' as const } : {}),
        },
      });
      return p;
    });

    // Boleto no Asaas acompanha o novo vencimento
    const avisoAsaas = await sincronizarCobranca(titulo, { vencimento: dataVencNova });

    return resp({
      avisoAsaas,
      encargoProrrogacao: ext.encargo,
      custoProrrogacao: ext.custo,
      spreadProrrogacao: ext.spread,
      diasCobrados: ext.diasCliente,
      prorrogacaoId: prorrogacao.id,
    });
  } catch (err) {
    console.error('[prorrogarTitulo]', err);
    return resp({ error: 'Erro ao prorrogar título.' }, { status: 500 });
  }
}

/** Pagamento parcial: registra o valor e reduz só o saldo a receber */
export async function registrarPagamentoParcial(id: string, body: any): Promise<Resposta> {
  try {
    const pgtoNum = Math.round(parseFloat(String(body?.valorPagamento ?? '').replace(',', '.')) * 100) / 100;
    if (!Number.isFinite(pgtoNum) || pgtoNum <= 0) {
      return resp({ error: 'Valor de pagamento inválido.' }, { status: 400 });
    }

    const titulo = await prisma.titulo.findUnique({
      where: { id: id },
      include: { pagamentos: { select: { valor: true } } },
    });
    if (!titulo) return resp({ error: 'Título não encontrado.' }, { status: 404 });
    if (titulo.status === 'LIQUIDADO' || titulo.status === 'CANCELADO') {
      return resp({ error: 'Título liquidado ou cancelado não aceita pagamento parcial.' }, { status: 400 });
    }

    const pago = titulo.pagamentos.reduce((s, p) => s + Number(p.valor), 0);
    const saldo = Math.round((Number(titulo.valor) - pago) * 100) / 100;
    if (pgtoNum >= saldo) {
      return resp({
        error: 'O pagamento parcial precisa ser menor que o saldo. Para quitar, use Liquidar.',
      }, { status: 400 });
    }

    const pagamento = await prisma.pagamentoTitulo.create({
      data: { tituloId: id, valor: pgtoNum },
    });

    // Boleto no Asaas passa a cobrar só o saldo
    const avisoAsaas = await sincronizarCobranca(titulo, { valor: Math.round((saldo - pgtoNum) * 100) / 100 });

    return resp({
      avisoAsaas,
      pagamentoId: pagamento.id,
      valorPago: pgtoNum,
      saldo: Math.round((saldo - pgtoNum) * 100) / 100,
    });
  } catch (err) {
    console.error('[registrarPagamentoParcial]', err);
    return resp({ error: 'Erro ao registrar pagamento parcial.' }, { status: 500 });
  }
}

/** Baixa (liquidação): o título foi recebido. Mesmo efeito do botão de status LIQUIDADO na tela. */
export async function darBaixaTitulo(id: string): Promise<Resposta> {
  const titulo = await prisma.titulo.findUnique({ where: { id }, select: { id: true, status: true, boletoId: true, boletoProvedor: true } });
  if (!titulo) return resp({ error: 'Título não encontrado.' }, { status: 404 });
  if (titulo.status === 'LIQUIDADO') return resp({ error: 'O título já está liquidado.' }, { status: 400 });
  if (titulo.status === 'CANCELADO') return resp({ error: 'Título cancelado não pode receber baixa.' }, { status: 400 });
  await prisma.titulo.update({ where: { id }, data: { status: 'LIQUIDADO' } });
  // Recebido por fora: a cobrança aberta no Asaas é cancelada para não ser paga duas vezes
  const avisoAsaas = await cancelarCobrancaDoTitulo(titulo);
  return resp({ ok: true, status: 'LIQUIDADO', avisoAsaas });
}
