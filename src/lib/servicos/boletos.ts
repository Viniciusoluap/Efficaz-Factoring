/**
 * Boletos no Asaas, mantidos iguais ao sistema.
 * Usado pelas telas (rotas de títulos/operações), pela Menina e pelo aviso de pagamento do Asaas.
 */
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { formatarDataBR, hojeBR } from '@/lib/datas';
import {
  lerConfigAsaas, emitirBoleto, consultarCobranca, atualizarCobranca, cancelarCobranca, STATUS_PAGO, ErroAsaas,
} from '@/lib/asaas';

const real = (v: number) => `R$ ${v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const msg = (e: unknown) => (e instanceof ErroAsaas ? e.message : e instanceof Error ? e.message : 'erro desconhecido');

export async function boletoConfigurado(): Promise<boolean> {
  return !!(await lerConfigAsaas());
}

/** Quem paga o boleto: na promissória o emitente (quem prometeu pagar); no boleto/duplicata o sacado */
export function pagadorDoTitulo(t: { tipo: string; emitenteNome: string; emitenteCpfCnpj: string; sacadoNome: string; sacadoCpfCnpj: string }) {
  return t.tipo === 'PROMISSORIA'
    ? { nome: t.emitenteNome, documento: t.emitenteCpfCnpj }
    : { nome: t.sacadoNome, documento: t.sacadoCpfCnpj };
}

export const TIPOS_COM_BOLETO = ['BOLETO', 'PROMISSORIA'] as const;

export interface ResultadoBoleto {
  id: string;
  numero: string;
  tipo: string;
  pagador: string;
  valor: number;
  vencimento: string;
  linhaDigitavel: string;
  boletoUrl: string | null;
  pix: string | null;
  emitido: boolean;
  jaExistia?: boolean;
  erro?: string;
}

async function cnpjEmpresa(): Promise<string | null> {
  try {
    const rows = await prisma.$queryRaw<{ cnpj: string | null }[]>`SELECT cnpj FROM configuracoes WHERE id = 'default'`;
    const d = (rows[0]?.cnpj ?? '').replace(/\D/g, '');
    return d || null;
  } catch { return null; }
}

/** Emite no Asaas os boletos dos títulos (boleto e promissória) que ainda não têm; reaproveita os já emitidos */
export async function emitirBoletosLote(tituloIds: string[]) {
  const cfg = await lerConfigAsaas();
  if (!cfg) return { configurado: false, titulos: [] as ResultadoBoleto[] };
  const titulos = await prisma.titulo.findMany({
    where: { id: { in: tituloIds }, tipo: { in: [...TIPOS_COM_BOLETO] } },
    orderBy: [{ dataVencimento: 'asc' }, { numero: 'asc' }],
    select: {
      id: true, numero: true, tipo: true, emitenteNome: true, emitenteCpfCnpj: true, sacadoNome: true, sacadoCpfCnpj: true,
      valor: true, dataVencimento: true, status: true, boletoId: true, linhaDigitavel: true, boletoProvedor: true, boletoUrl: true, boletoPix: true,
    },
  });
  const empresa = await cnpjEmpresa();
  const hoje = hojeBR();
  const resultados: ResultadoBoleto[] = [];
  for (const t of titulos) {
    const pag = pagadorDoTitulo(t);
    const base = {
      id: t.id, numero: t.numero, tipo: t.tipo, pagador: pag.nome, valor: Number(t.valor),
      vencimento: formatarDataBR(t.dataVencimento), linhaDigitavel: '', boletoUrl: null as string | null, pix: null as string | null,
    };
    if (t.boletoId && t.boletoProvedor === 'ASAAS') {
      resultados.push({ ...base, linhaDigitavel: t.linhaDigitavel ?? '', boletoUrl: t.boletoUrl, pix: t.boletoPix, emitido: true, jaExistia: true });
      continue;
    }
    if (t.status === 'LIQUIDADO' || t.status === 'CANCELADO') {
      resultados.push({ ...base, emitido: false, erro: 'Título liquidado ou cancelado.' });
      continue;
    }
    const doc = pag.documento.replace(/\D/g, '');
    if (empresa && doc === empresa) {
      resultados.push({ ...base, emitido: false, erro: `O pagador (${t.tipo === 'PROMISSORIA' ? 'emitente' : 'sacado'}) é a própria Efficaz. Corrija o título antes de emitir.` });
      continue;
    }
    if (t.dataVencimento.toISOString().slice(0, 10) < hoje) {
      resultados.push({ ...base, emitido: false, erro: 'Vencimento no passado: o Asaas não emite boleto vencido. Prorrogue o título antes.' });
      continue;
    }
    try {
      const b = await emitirBoleto(cfg, {
        id: t.id, numero: t.numero, pagadorNome: pag.nome, pagadorDocumento: pag.documento,
        valor: Number(t.valor), dataVencimento: t.dataVencimento,
      });
      await prisma.titulo.update({
        where: { id: t.id },
        data: {
          boletoId: b.id, boletoProvedor: 'ASAAS', linhaDigitavel: b.linhaDigitavel || null, codigoBarra: b.codigoBarra || null,
          boletoUrl: b.boletoUrl, boletoPix: b.pix, boletoEmitidoEm: new Date(),
        },
      });
      resultados.push({ ...base, linhaDigitavel: b.linhaDigitavel, boletoUrl: b.boletoUrl, pix: b.pix, emitido: true });
    } catch (e) {
      console.error(`[asaas] erro ao emitir o boleto do título ${t.id}:`, msg(e));
      resultados.push({ ...base, emitido: false, erro: msg(e) });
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
