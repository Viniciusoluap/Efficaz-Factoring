/**
 * Cliente da API do Asaas (v3) — boletos, saldo e extrato.
 * Documentação: https://docs.asaas.com (autenticação pelo header access_token; User-Agent obrigatório).
 * A chave fica só no banco (configuracoes.asaasApiKey) e nunca vai para o navegador.
 */
import { randomBytes } from 'crypto';
import { prisma } from '@/lib/prisma';

export interface AsaasConfig {
  apiKey: string;
  sandbox: boolean;
}

export class ErroAsaas extends Error {
  constructor(message: string, public status?: number) {
    super(message);
  }
}

const URL_PRODUCAO = 'https://api.asaas.com/v3';
const URL_SANDBOX = 'https://api-sandbox.asaas.com/v3';
const USER_AGENT = 'efficaz-factoring';

function baseUrl(cfg: AsaasConfig) {
  // ASAAS_BASE_URL só existe nos testes (servidor simulado)
  return process.env.ASAAS_BASE_URL || (cfg.sandbox ? URL_SANDBOX : URL_PRODUCAO);
}

/** Lê a configuração do Asaas; null se a chave não foi cadastrada */
export async function lerConfigAsaas(): Promise<(AsaasConfig & { webhookToken: string | null; webhookId: string | null; emailSistema: string | null }) | null> {
  const rows = await prisma.$queryRaw<any[]>`
    SELECT "asaasApiKey", "asaasSandbox", "asaasWebhookToken", "asaasWebhookId", "emailSistema"
    FROM configuracoes WHERE id = 'default'`;
  const c = rows[0];
  if (!c?.asaasApiKey) return null;
  return {
    apiKey: String(c.asaasApiKey),
    sandbox: Boolean(c.asaasSandbox),
    webhookToken: c.asaasWebhookToken ?? null,
    webhookId: c.asaasWebhookId ?? null,
    emailSistema: c.emailSistema ?? null,
  };
}

function mensagemErro(status: number, corpo: any): string {
  const desc = Array.isArray(corpo?.errors) ? corpo.errors.map((e: any) => e?.description).filter(Boolean).join(' ') : '';
  if (status === 401) return 'Chave do Asaas inválida ou de outro ambiente (produção × sandbox).';
  if (status === 403) return desc || 'O Asaas recusou a operação (conta ainda não aprovada ou sem permissão).';
  if (status === 404) return desc || 'Registro não encontrado no Asaas.';
  if (status === 429) return 'Muitas requisições ao Asaas; tente de novo em instantes.';
  if (status >= 500) return 'O Asaas está instável agora; tente de novo em instantes.';
  return desc || `O Asaas recusou a requisição (${status}).`;
}

async function chamar<T = any>(cfg: AsaasConfig, metodo: string, caminho: string, corpo?: unknown): Promise<T> {
  let r: Response;
  try {
    r = await fetch(`${baseUrl(cfg)}${caminho}`, {
      method: metodo,
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': USER_AGENT,
        access_token: cfg.apiKey,
      },
      body: corpo === undefined ? undefined : JSON.stringify(corpo),
      signal: AbortSignal.timeout(20_000),
      cache: 'no-store',
    });
  } catch {
    throw new ErroAsaas('Não foi possível falar com o Asaas agora.');
  }
  const dados = await r.json().catch(() => ({}));
  if (!r.ok) throw new ErroAsaas(mensagemErro(r.status, dados), r.status);
  return dados as T;
}

// ─── Clientes (sacados) ──────────────────────────────────────────────────────

/** Acha o cliente no Asaas pelo CPF/CNPJ ou cria — sempre com as notificações do Asaas desligadas */
export async function clientePorDocumento(cfg: AsaasConfig, nome: string, cpfCnpj: string): Promise<string> {
  const doc = cpfCnpj.replace(/\D/g, '');
  if (doc.length !== 11 && doc.length !== 14) throw new ErroAsaas(`CPF/CNPJ do pagador inválido (${cpfCnpj || 'vazio'}).`);
  const lista = await chamar<{ data: { id: string; deleted?: boolean }[] }>(cfg, 'GET', `/customers?cpfCnpj=${doc}&limit=10`);
  const existente = (lista.data ?? []).find(c => !c.deleted);
  if (existente) return existente.id;
  const novo = await chamar<{ id: string }>(cfg, 'POST', '/customers', {
    name: nome.slice(0, 100),
    cpfCnpj: doc,
    notificationDisabled: true,
  });
  return novo.id;
}

// ─── Cobranças (boletos) ─────────────────────────────────────────────────────

export interface BoletoEmitido {
  id: string;
  linhaDigitavel: string;
  codigoBarra: string;
  boletoUrl: string | null;
  pix: string | null;
}

export async function emitirBoleto(
  cfg: AsaasConfig,
  titulo: { id: string; numero: string; pagadorNome: string; pagadorDocumento: string; valor: number; dataVencimento: Date },
): Promise<BoletoEmitido> {
  const customer = await clientePorDocumento(cfg, titulo.pagadorNome, titulo.pagadorDocumento);
  const cobranca = await chamar<{ id: string; bankSlipUrl?: string; invoiceUrl?: string }>(cfg, 'POST', '/payments', {
    customer,
    billingType: 'BOLETO',
    value: Math.round(titulo.valor * 100) / 100,
    dueDate: titulo.dataVencimento.toISOString().slice(0, 10),
    description: `Título nº ${titulo.numero} — Efficaz Factoring`.slice(0, 500),
    externalReference: titulo.id,
    // Mesmas instruções usadas antes: multa de 2% e juros de 1% ao mês após o vencimento
    fine: { value: 2, type: 'PERCENTAGE' },
    interest: { value: 1 },
  });
  let linhaDigitavel = '', codigoBarra = '';
  try {
    const ident = await chamar<{ identificationField?: string; barCode?: string }>(cfg, 'GET', `/payments/${cobranca.id}/identificationField`);
    linhaDigitavel = ident.identificationField ?? '';
    codigoBarra = ident.barCode ?? '';
  } catch (e) {
    console.warn('[asaas] linha digitável indisponível', e instanceof Error ? e.message : e);
  }
  let pix: string | null = null;
  try {
    const qr = await chamar<{ payload?: string }>(cfg, 'GET', `/payments/${cobranca.id}/pixQrCode`);
    pix = qr.payload ?? null;
  } catch {
    // Conta sem chave Pix: o boleto continua valendo sem o Pix
  }
  return { id: cobranca.id, linhaDigitavel, codigoBarra, boletoUrl: cobranca.bankSlipUrl ?? cobranca.invoiceUrl ?? null, pix };
}

export interface Cobranca {
  id: string;
  status: string;
  value: number;
  netValue?: number;
  dueDate: string;
  paymentDate?: string | null;
  clientPaymentDate?: string | null;
  creditDate?: string | null;
  externalReference?: string | null;
  deleted?: boolean;
  bankSlipUrl?: string | null;
  invoiceUrl?: string | null;
}

export const STATUS_PAGO = ['RECEIVED', 'CONFIRMED', 'RECEIVED_IN_CASH'];

export function consultarCobranca(cfg: AsaasConfig, id: string) {
  return chamar<Cobranca>(cfg, 'GET', `/payments/${encodeURIComponent(id)}`);
}

/** Atualiza vencimento e/ou valor da cobrança (só cobranças ainda não pagas) */
export function atualizarCobranca(cfg: AsaasConfig, id: string, m: { vencimento?: Date; valor?: number }) {
  const corpo: Record<string, unknown> = { billingType: 'BOLETO' };
  if (m.vencimento) corpo.dueDate = m.vencimento.toISOString().slice(0, 10);
  if (m.valor !== undefined) corpo.value = Math.round(m.valor * 100) / 100;
  return chamar<Cobranca>(cfg, 'PUT', `/payments/${encodeURIComponent(id)}`, corpo);
}

export function cancelarCobranca(cfg: AsaasConfig, id: string) {
  return chamar<{ deleted: boolean }>(cfg, 'DELETE', `/payments/${encodeURIComponent(id)}`);
}

// ─── Saldo e extrato ─────────────────────────────────────────────────────────

export async function saldo(cfg: AsaasConfig): Promise<number> {
  const r = await chamar<{ balance: number }>(cfg, 'GET', '/finance/balance');
  return Number(r.balance ?? 0);
}

export interface Lancamento {
  id: string;
  value: number;
  balance: number;
  type: string;
  date: string;
  description: string;
  paymentId?: string | null;
}

export async function extrato(cfg: AsaasConfig, p: { de: string; ate: string; offset?: number; limit?: number }) {
  const q = new URLSearchParams({
    startDate: p.de,
    finishDate: p.ate,
    offset: String(Math.max(0, p.offset ?? 0)),
    limit: String(Math.min(100, Math.max(1, p.limit ?? 50))),
    order: 'desc',
  });
  return chamar<{ hasMore: boolean; totalCount: number; offset: number; limit: number; data: Lancamento[] }>(cfg, 'GET', `/financialTransactions?${q}`);
}

/** Tipos do extrato em português (os mais comuns) */
export const TIPO_LANCAMENTO: Record<string, string> = {
  PAYMENT_RECEIVED: 'Cobrança recebida',
  PAYMENT_FEE: 'Tarifa de cobrança',
  PAYMENT_FEE_REVERSAL: 'Estorno de tarifa',
  PAYMENT_REVERSAL: 'Estorno de cobrança',
  TRANSFER: 'Transferência',
  TRANSFER_FEE: 'Tarifa de transferência',
  TRANSFER_REVERSAL: 'Estorno de transferência',
  REVERSAL: 'Estorno',
  DEBIT: 'Débito',
  BILL_PAYMENT: 'Pagamento de conta',
  PIX_TRANSACTION_DEBIT: 'Pix enviado',
  PIX_TRANSACTION_CREDIT: 'Pix recebido',
};

// ─── Webhook (aviso de pagamento) ────────────────────────────────────────────

export const EVENTOS_WEBHOOK = ['PAYMENT_RECEIVED', 'PAYMENT_CONFIRMED'];

/** Cria (ou recria) o webhook de pagamentos no Asaas apontando para o sistema */
export async function configurarWebhook(cfg: AsaasConfig, url: string, email: string, idAnterior: string | null) {
  // Token próprio: 32–255 caracteres, sem espaços (exigência do Asaas); só o hash não serve, pois é comparado no recebimento
  const token = `efz_${randomBytes(36).toString('base64url')}`;
  if (idAnterior) {
    await chamar(cfg, 'DELETE', `/webhooks/${encodeURIComponent(idAnterior)}`).catch(() => {});
  }
  const r = await chamar<{ id: string }>(cfg, 'POST', '/webhooks', {
    name: 'Efficaz — boletos pagos',
    url,
    email,
    enabled: true,
    interrupted: false,
    apiVersion: 3,
    authToken: token,
    sendType: 'SEQUENTIALLY',
    events: EVENTOS_WEBHOOK,
  });
  return { id: r.id, token };
}
