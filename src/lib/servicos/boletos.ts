/**
 * Boletos no Asaas, mantidos iguais ao sistema.
 * Usado pelas telas (rotas de títulos/operações), pela Menina e pelo aviso de pagamento do Asaas.
 */
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { formatarDataBR } from '@/lib/datas';
import {
  lerConfigAsaas, emitirBoleto, consultarCobranca, atualizarCobranca, cancelarCobranca, STATUS_PAGO, ErroAsaas,
} from '@/lib/asaas';

const real = (v: number) => `R$ ${v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const msg = (e: unknown) => (e instanceof ErroAsaas ? e.message : e instanceof Error ? e.message : 'erro desconhecido');

export async function boletoConfigurado(): Promise<boolean> {
  return !!(await lerConfigAsaas());
}

/** Emite no Asaas os boletos dos títulos (tipo BOLETO) que ainda não têm; reaproveita os já emitidos */
export async function emitirBoletosLote(tituloIds: string[]) {
  const cfg = await lerConfigAsaas();
  if (!cfg) return { configurado: false, titulos: [] as { id: string; linhaDigitavel: string; erro?: string }[] };
  const titulos = await prisma.titulo.findMany({
    where: { id: { in: tituloIds }, tipo: 'BOLETO' },
    select: { id: true, numero: true, sacadoNome: true, sacadoCpfCnpj: true, valor: true, dataVencimento: true, status: true, boletoId: true, linhaDigitavel: true, boletoProvedor: true },
  });
  const resultados: { id: string; linhaDigitavel: string; erro?: string }[] = [];
  for (const t of titulos) {
    if (t.boletoId && t.boletoProvedor === 'ASAAS' && t.linhaDigitavel) {
      resultados.push({ id: t.id, linhaDigitavel: t.linhaDigitavel });
      continue;
    }
    if (t.status === 'LIQUIDADO' || t.status === 'CANCELADO') {
      resultados.push({ id: t.id, linhaDigitavel: '', erro: 'Título liquidado ou cancelado.' });
      continue;
    }
    try {
      const b = await emitirBoleto(cfg, {
        id: t.id, numero: t.numero, sacadoNome: t.sacadoNome, sacadoCpfCnpj: t.sacadoCpfCnpj,
        valor: Number(t.valor), dataVencimento: t.dataVencimento,
      });
      await prisma.titulo.update({
        where: { id: t.id },
        data: {
          boletoId: b.id, boletoProvedor: 'ASAAS', linhaDigitavel: b.linhaDigitavel || null, codigoBarra: b.codigoBarra || null,
          boletoUrl: b.boletoUrl, boletoPix: b.pix, boletoEmitidoEm: new Date(),
        },
      });
      resultados.push({ id: t.id, linhaDigitavel: b.linhaDigitavel });
    } catch (e) {
      console.error(`[asaas] erro ao emitir o boleto do título ${t.id}:`, msg(e));
      resultados.push({ id: t.id, linhaDigitavel: '', erro: msg(e) });
    }
  }
  return { configurado: true, titulos: resultados };
}

type TituloBoleto = { id: string; boletoId: string | null; boletoProvedor: string | null };
const temBoletoAsaas = (t: TituloBoleto) => !!t.boletoId && t.boletoProvedor === 'ASAAS';

/**
 * Prorrogação/edição: leva o novo vencimento (e valor) para a cobrança do Asaas.
 * Devolve um aviso para mostrar ao usuário se o Asaas não aceitar — a ação no sistema não é desfeita.
 */
export async function sincronizarCobranca(t: TituloBoleto, m: { vencimento?: Date; valor?: number }): Promise<string | null> {
  if (!temBoletoAsaas(t)) return null;
  const cfg = await lerConfigAsaas();
  if (!cfg) return 'O título tem boleto no Asaas, mas a chave do Asaas não está mais cadastrada: acerte o boleto no Asaas.';
  try {
    await atualizarCobranca(cfg, t.boletoId!, m);
    return null;
  } catch (e) {
    console.error('[asaas] falha ao atualizar a cobrança', t.boletoId, msg(e));
    return `O sistema foi atualizado, mas o boleto no Asaas não (${msg(e)}). Acerte o boleto no Asaas.`;
  }
}

/** Baixa manual ou cancelamento: remove a cobrança em aberto no Asaas, para não ser paga duas vezes */
export async function cancelarCobrancaDoTitulo(t: TituloBoleto): Promise<string | null> {
  if (!temBoletoAsaas(t)) return null;
  const cfg = await lerConfigAsaas();
  if (!cfg) return 'O título tem boleto no Asaas, mas a chave do Asaas não está cadastrada: cancele o boleto no Asaas.';
  try {
    const c = await consultarCobranca(cfg, t.boletoId!);
    if (c.deleted || STATUS_PAGO.includes(c.status)) return null; // já pago ou já removido no Asaas
    await cancelarCobranca(cfg, t.boletoId!);
    return null;
  } catch (e) {
    console.error('[asaas] falha ao cancelar a cobrança', t.boletoId, msg(e));
    return `O título foi atualizado, mas o boleto no Asaas continua aberto (${msg(e)}). Cancele no Asaas.`;
  }
}

/**
 * Aviso de pagamento do Asaas: confere a cobrança no próprio Asaas e dá baixa no título.
 * Idempotente: título já liquidado não muda. Avisa a equipe pelo WhatsApp da Menina.
 */
export async function registrarPagamentoAsaas(paymentId: string): Promise<{ baixado: boolean; motivo?: string }> {
  const cfg = await lerConfigAsaas();
  if (!cfg) return { baixado: false, motivo: 'Asaas não configurado.' };
  const c = await consultarCobranca(cfg, paymentId);
  if (!STATUS_PAGO.includes(c.status)) return { baixado: false, motivo: `Cobrança com status ${c.status}.` };
  const titulo = await prisma.titulo.findFirst({
    where: { boletoId: paymentId, boletoProvedor: 'ASAAS', ...(c.externalReference ? { id: c.externalReference } : {}) },
    include: { cliente: { select: { nome: true } } },
  });
  if (!titulo) return { baixado: false, motivo: 'Nenhum título com esta cobrança.' };
  if (titulo.status === 'LIQUIDADO') return { baixado: false, motivo: 'Já estava liquidado.' };
  if (titulo.status === 'CANCELADO') return { baixado: false, motivo: 'Título cancelado no sistema.' };

  const r = await prisma.titulo.updateMany({ where: { id: titulo.id, status: { notIn: ['LIQUIDADO', 'CANCELADO'] } }, data: { status: 'LIQUIDADO' } });
  if (!r.count) return { baixado: false, motivo: 'Já estava liquidado.' };

  const pagoEm = c.clientPaymentDate || c.paymentDate;
  const texto =
    `💰 Boleto pago e baixado no sistema:\n` +
    `Título nº ${titulo.numero} de ${titulo.sacadoNome}${titulo.cliente?.nome ? ` (cliente ${titulo.cliente.nome})` : ''}\n` +
    `Valor pago: ${real(Number(c.value))}${pagoEm ? ` em ${formatarDataBR(new Date(`${pagoEm}T12:00:00Z`))}` : ''}` +
    `${c.creditDate ? ` · crédito no Asaas em ${formatarDataBR(new Date(`${c.creditDate}T12:00:00Z`))}` : ''}`;
  try {
    const equipe = await prisma.meninaContato.findMany({ where: { ativo: true } });
    if (equipe.length) {
      await prisma.meninaComando.createMany({ data: equipe.map(p => ({ tipo: 'enviar', dados: { para: p.telefone, texto } })) });
    }
    await prisma.meninaAcao.create({
      data: {
        ferramenta: 'asaas:boleto_pago', solicitante: 'Asaas (aviso automático)', canal: 'ASAAS',
        parametros: { paymentId, tituloId: titulo.id } as Prisma.InputJsonValue,
        resultado: { status: c.status, valor: c.value, pagoEm } as Prisma.InputJsonValue, sucesso: true,
      },
    });
  } catch (e) {
    console.error('[asaas] baixa feita, mas falhou o aviso à equipe', e);
  }
  return { baixado: true };
}
