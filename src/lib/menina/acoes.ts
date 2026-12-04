/**
 * Ações de escrita da Menina — sempre com confirmação.
 * A ferramenta NÃO grava: prepara a ação, calcula o resumo exato e cria uma pendência.
 * Quem pediu responde "SIM" e o próprio código (não a IA) executa, com a mesma lógica das telas.
 */
import type Anthropic from '@anthropic-ai/sdk';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { calcularOperacao, calcularProrrogacao, validarTaxas, arredondar } from '@/lib/calculos';
import { formatarDataBR, inicioDoDiaBR } from '@/lib/datas';
import { criarOperacao } from '@/lib/servicos/operacoes';
import { prorrogarTitulo, registrarPagamentoParcial, darBaixaTitulo } from '@/lib/servicos/titulos';
import type { Contexto } from './ferramentas';

export const VALIDADE_PENDENCIA_MS = 30 * 60 * 1000;
const TIPOS = ['CHEQUE', 'BOLETO', 'PROMISSORIA'];
const TIPO_LABEL: Record<string, string> = { CHEQUE: 'Cheque', BOLETO: 'Boleto', PROMISSORIA: 'Promissória' };
const real = (v: number) => `R$ ${v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const n2 = (v: unknown) => arredondar(Number(v) || 0);

function dia(v: unknown): string | null {
  let s = String(v ?? '').trim();
  const br = s.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (br) s = `${br[3]}-${br[2]}-${br[1]}`;
  s = s.slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(new Date(`${s}T12:00:00Z`).getTime()) ? s : null;
}
const dataBR = (iso: string) => formatarDataBR(new Date(`${iso}T12:00:00Z`));

const obj = (properties: Record<string, unknown>, required: string[] = []) => ({ type: 'object' as const, properties, required, additionalProperties: false });
const str = (description: string) => ({ type: 'string', description });
const num = (description: string) => ({ type: 'number', description });

const AVISO = 'NÃO grava nada: prepara a ação e devolve o resumo. Mostre o resumo à pessoa e peça para responder SIM (ou NÃO). O sistema executa sozinho quando ela responder SIM.';

export const FERRAMENTAS_ESCRITA: Anthropic.Tool[] = [
  {
    name: 'criar_operacao',
    description: `Prepara uma operação nova com os títulos (mesma regra da tela Nova Operação). ${AVISO} Confirme antes com a pessoa todos os dados dos títulos.`,
    input_schema: obj({
      cliente: str('Nome ou CPF/CNPJ do cliente (cedente) cadastrado.'),
      fornecedor: str('Nome ou CPF/CNPJ do fornecedor (investidor) cadastrado.'),
      taxa_cliente: num('Taxa do cliente em % a.m.'),
      taxa_fornecedor: num('Taxa do fornecedor em % a.m.'),
      observacoes: str('Observações (opcional).'),
      titulos: {
        type: 'array',
        items: obj({
          tipo: { type: 'string', enum: TIPOS },
          numero: str('Número do título.'),
          valor: num('Valor de face.'),
          data_emissao: str('Emissão/compra (AAAA-MM-DD).'),
          data_vencimento: str('Vencimento (AAAA-MM-DD).'),
          emitente_nome: str('Nome do emitente.'),
          emitente_documento: str('CPF/CNPJ do emitente.'),
          sacado_nome: str('Nome do sacado.'),
          sacado_documento: str('CPF/CNPJ do sacado.'),
        }, ['tipo', 'numero', 'valor', 'data_emissao', 'data_vencimento', 'emitente_nome', 'emitente_documento', 'sacado_nome', 'sacado_documento']),
      },
    }, ['cliente', 'taxa_cliente', 'taxa_fornecedor', 'titulos']),
    strict: true,
  },
  {
    name: 'prorrogar_titulo',
    description: `Prepara a prorrogação de um título (mesma regra da tela). ${AVISO}`,
    input_schema: obj({
      titulo: str('Número ou id do título.'),
      novo_vencimento: str('Nova data (AAAA-MM-DD).'),
      taxa_cliente: num('Taxa da prorrogação em % a.m.'),
      taxa_fornecedor: num('Taxa do fornecedor em % a.m. (padrão: a do título).'),
    }, ['titulo', 'novo_vencimento', 'taxa_cliente']),
    strict: true,
  },
  {
    name: 'registrar_pagamento_parcial',
    description: `Prepara o registro de um pagamento parcial (reduz só o saldo; precisa ser menor que o saldo — para quitar use dar_baixa_titulo). ${AVISO}`,
    input_schema: obj({ titulo: str('Número ou id do título.'), valor: num('Valor pago em reais.') }, ['titulo', 'valor']),
    strict: true,
  },
  {
    name: 'dar_baixa_titulo',
    description: `Prepara a baixa (status LIQUIDADO) de um ou mais títulos que já foram recebidos. ${AVISO}`,
    input_schema: obj({ titulos: { type: 'array', items: str('Número ou id do título.') } }, ['titulos']),
    strict: true,
  },
  {
    name: 'agendar_lembrete',
    description: `Prepara um lembrete pontual enviado pelo WhatsApp na data e hora pedidas (horário de Brasília). ${AVISO}`,
    input_schema: obj({
      data: str('Data (AAAA-MM-DD).'),
      hora: str('Hora (HH:MM), horário de Brasília.'),
      texto: str('O que lembrar.'),
      para: { type: 'string', enum: ['quem_pediu', 'administrador', 'equipe'], description: 'Quem recebe.' },
    }, ['data', 'hora', 'texto', 'para']),
    strict: true,
  },
];

export const NOMES_ESCRITA = new Set(FERRAMENTAS_ESCRITA.map(f => f.name));

// ─── Helpers de busca ────────────────────────────────────────────────────────

async function tituloPorRef(ref: string) {
  const r = String(ref ?? '').trim();
  if (!r) return { erro: 'Informe o título.' };
  const porId = await prisma.titulo.findUnique({ where: { id: r }, include: { pagamentos: { select: { valor: true } }, cliente: { select: { nome: true } } } });
  if (porId) return { titulo: porId };
  const lista = await prisma.titulo.findMany({
    where: { numero: { equals: r, mode: 'insensitive' } },
    include: { pagamentos: { select: { valor: true } }, cliente: { select: { nome: true } } },
    take: 6,
  });
  if (!lista.length) return { erro: `Título "${r}" não encontrado.` };
  if (lista.length > 1) {
    return { erro: `Há ${lista.length} títulos com o número ${r}. Use o id de um deles.`, opcoes: lista.map(t => ({ id: t.id, emitente: t.emitenteNome, valor: n2(t.valor), vencimento: formatarDataBR(t.dataVencimento), status: t.status })) };
  }
  return { titulo: lista[0] };
}

async function pessoaPorRef(tipo: 'cliente' | 'fornecedor', ref: string) {
  const t = String(ref ?? '').trim();
  const digitos = t.replace(/\D/g, '');
  const OR: any[] = [{ nome: { contains: t, mode: 'insensitive' } }];
  if (digitos.length >= 5) {
    const like = `%${digitos}%`;
    const rows = tipo === 'cliente'
      ? await prisma.$queryRaw<{ id: string }[]>`SELECT id FROM clientes WHERE regexp_replace("cpfCnpj", '[^0-9]', '', 'g') LIKE ${like} LIMIT 10`
      : await prisma.$queryRaw<{ id: string }[]>`SELECT id FROM fornecedores WHERE regexp_replace("cpfCnpj", '[^0-9]', '', 'g') LIKE ${like} LIMIT 10`;
    if (rows.length) OR.push({ id: { in: rows.map(x => x.id) } });
  }
  const sel = { id: true, nome: true };
  const lista = tipo === 'cliente'
    ? await prisma.cliente.findMany({ where: { OR, ativo: true }, select: sel, take: 6 })
    : await prisma.fornecedor.findMany({ where: { OR, ativo: true }, select: sel, take: 6 });
  const exato = lista.filter(x => x.nome.toLowerCase() === t.toLowerCase());
  const final = exato.length === 1 ? exato : lista;
  if (!final.length) return { erro: `${tipo === 'cliente' ? 'Cliente' : 'Fornecedor'} "${t}" não encontrado (ou inativo).` };
  if (final.length > 1) return { erro: `Mais de um ${tipo} parecido com "${t}": ${final.map(x => x.nome).join(', ')}. Qual?` };
  return { pessoa: final[0] };
}

const saldoDe = (t: { valor: unknown; pagamentos: { valor: unknown }[] }) =>
  n2(Number(t.valor) - t.pagamentos.reduce((s, p) => s + Number(p.valor), 0));

// ─── Preparação (cria a pendência) ──────────────────────────────────────────

async function criarPendencia(ctx: Contexto, acao: string, parametros: unknown, resumo: string) {
  // Uma pendência por conversa: a nova substitui a anterior
  await prisma.meninaPendencia.updateMany({
    where: { conversaChave: ctx.conversaChave, status: 'AGUARDANDO' },
    data: { status: 'CANCELADA' },
  });
  await prisma.meninaPendencia.create({
    data: {
      conversaChave: ctx.conversaChave,
      solicitante: ctx.solicitante,
      acao,
      parametros: parametros as Prisma.InputJsonValue,
      resumo,
      expiraEm: new Date(Date.now() + VALIDADE_PENDENCIA_MS),
    },
  });
  return { aguardando_confirmacao: true, resumo, instrucao: 'Mostre este resumo exatamente e peça para responder SIM para confirmar ou NÃO para cancelar. Vale por 30 minutos. Não diga que já foi feito.' };
}

type Preparador = (e: any, ctx: Contexto) => Promise<unknown>;

const preparadores: Record<string, Preparador> = {
  async criar_operacao(e, ctx) {
    const tc = Number(e.taxa_cliente), tf = Number(e.taxa_fornecedor);
    const erroTaxa = validarTaxas(tc, tf);
    if (erroTaxa) return { erro: erroTaxa };
    const cli = await pessoaPorRef('cliente', e.cliente);
    if ('erro' in cli) return { erro: cli.erro };
    let forn: { id: string; nome: string } | null = null;
    if (e.fornecedor) {
      const f = await pessoaPorRef('fornecedor', e.fornecedor);
      if ('erro' in f) return { erro: f.erro };
      forn = f.pessoa;
    }
    const lista = Array.isArray(e.titulos) ? e.titulos : [];
    if (!lista.length) return { erro: 'Informe ao menos um título.' };
    if (lista.length > 50) return { erro: 'No máximo 50 títulos por operação pela Menina.' };
    const titulos: any[] = [];
    const linhas: string[] = [];
    let tv = 0, te = 0, tl = 0;
    for (let i = 0; i < lista.length; i++) {
      const t = lista[i];
      const em = dia(t.data_emissao), ve = dia(t.data_vencimento);
      const valor = n2(t.valor);
      if (!TIPOS.includes(t.tipo)) return { erro: `Título ${i + 1}: tipo inválido.` };
      if (!em || !ve || !(valor > 0)) return { erro: `Título ${i + 1}: valor ou datas inválidos.` };
      for (const campo of ['numero', 'emitente_nome', 'emitente_documento', 'sacado_nome', 'sacado_documento']) {
        if (!String(t[campo] ?? '').trim()) return { erro: `Título ${i + 1}: falta ${campo.replace('_', ' ')}.` };
      }
      let r;
      try { r = calcularOperacao({ valor, taxaCliente: tc, taxaFornecedor: tf, dataEmissao: new Date(`${em}T12:00:00Z`), dataVencimento: new Date(`${ve}T12:00:00Z`) }); }
      catch { return { erro: `Título ${i + 1}: o vencimento precisa ser depois da emissão.` }; }
      if (r.valorLiquidoCliente <= 0) return { erro: `Título ${i + 1}: o valor é menor que o encargo (mínimo R$ 50,00).` };
      tv += valor; te += r.encargo; tl += r.valorLiquidoCliente;
      titulos.push({
        tipo: t.tipo, numero: String(t.numero).trim(), valor: String(valor), dataEmissao: em, dataVencimento: ve,
        emitenteNome: String(t.emitente_nome).trim(), emitenteCpfCnpj: String(t.emitente_documento).trim(),
        sacadoNome: String(t.sacado_nome).trim(), sacadoCpfCnpj: String(t.sacado_documento).trim(),
      });
      linhas.push(`${i + 1}. ${TIPO_LABEL[t.tipo]} nº ${t.numero} — ${t.emitente_nome} — ${real(valor)} — vence ${dataBR(ve)} — encargo ${real(r.encargo)} — líquido ${real(r.valorLiquidoCliente)}`);
    }
    const resumo = [
      `Criar operação para *${cli.pessoa.nome}*${forn ? ` com o fornecedor *${forn.nome}*` : ' (sem fornecedor)'}`,
      `Taxas: cliente ${tc}% a.m. · fornecedor ${tf}% a.m.`,
      ...linhas,
      `Total: ${real(n2(tv))} · encargo ${real(n2(te))} · líquido ao cliente ${real(n2(tl))}`,
      e.observacoes ? `Obs.: ${e.observacoes}` : '',
    ].filter(Boolean).join('\n');
    return criarPendencia(ctx, 'criar_operacao', {
      taxaCliente: String(tc), taxaFornecedor: String(tf), clienteId: cli.pessoa.id, fornecedorId: forn?.id ?? null,
      observacoes: e.observacoes || null, titulos,
    }, resumo);
  },

  async prorrogar_titulo(e, ctx) {
    const r = await tituloPorRef(e.titulo);
    if ('erro' in r) return r;
    const t = r.titulo;
    if (t.status === 'LIQUIDADO' || t.status === 'CANCELADO') return { erro: 'Título liquidado ou cancelado não pode ser prorrogado.' };
    const nova = dia(e.novo_vencimento);
    const tc = Number(e.taxa_cliente);
    if (!nova) return { erro: 'Nova data inválida.' };
    if (!(tc > 0)) return { erro: 'Informe a taxa da prorrogação.' };
    const anterior = new Date(`${t.dataVencimento.toISOString().slice(0, 10)}T12:00:00Z`);
    const novaD = new Date(`${nova}T12:00:00Z`);
    if (novaD.getTime() - anterior.getTime() < 86400000) return { erro: 'A nova data precisa ser depois do vencimento atual.' };
    const tf = Number(e.taxa_fornecedor) > 0 ? Number(e.taxa_fornecedor) : Number(t.taxaFornecedor);
    const ext = calcularProrrogacao({ valor: Number(t.valor), taxaCliente: tc, taxaFornecedor: tf, vencimentoAnterior: anterior, novoVencimento: novaD });
    const resumo = `Prorrogar ${TIPO_LABEL[t.tipo]} nº ${t.numero} (${t.emitenteNome}, ${real(n2(t.valor))}) de ${formatarDataBR(anterior)} para ${dataBR(nova)}, a ${tc}% a.m.\nEncargo da prorrogação: ${real(ext.encargo)} (${ext.diasCliente} dias cobrados) · custo do fornecedor ${real(ext.custo)}`;
    return criarPendencia(ctx, 'prorrogar_titulo', { tituloId: t.id, novaData: nova, taxaCliente: String(tc), taxaFornecedor: String(tf) }, resumo);
  },

  async registrar_pagamento_parcial(e, ctx) {
    const r = await tituloPorRef(e.titulo);
    if ('erro' in r) return r;
    const t = r.titulo;
    if (t.status === 'LIQUIDADO' || t.status === 'CANCELADO') return { erro: 'Título liquidado ou cancelado não aceita pagamento parcial.' };
    const valor = n2(e.valor);
    const saldo = saldoDe(t);
    if (!(valor > 0)) return { erro: 'Valor inválido.' };
    if (valor >= saldo) return { erro: `O pagamento parcial precisa ser menor que o saldo (${real(saldo)}). Para quitar, use a baixa.` };
    const resumo = `Registrar pagamento parcial de ${real(valor)} no ${TIPO_LABEL[t.tipo]} nº ${t.numero} (${t.emitenteNome}).\nSaldo: ${real(saldo)} → ${real(n2(saldo - valor))}`;
    return criarPendencia(ctx, 'registrar_pagamento_parcial', { tituloId: t.id, valorPagamento: String(valor) }, resumo);
  },

  async dar_baixa_titulo(e, ctx) {
    const refs: string[] = Array.isArray(e.titulos) ? e.titulos : [];
    if (!refs.length) return { erro: 'Informe o título.' };
    const ids: string[] = [];
    const linhas: string[] = [];
    for (const ref of refs.slice(0, 30)) {
      const r = await tituloPorRef(ref);
      if ('erro' in r) return r;
      const t = r.titulo;
      if (t.status === 'LIQUIDADO') return { erro: `O título ${t.numero} já está liquidado.` };
      if (t.status === 'CANCELADO') return { erro: `O título ${t.numero} está cancelado.` };
      ids.push(t.id);
      linhas.push(`• ${TIPO_LABEL[t.tipo]} nº ${t.numero} — ${t.emitenteNome} — ${real(n2(t.valor))} — venc. ${formatarDataBR(t.dataVencimento)}`);
    }
    const resumo = `Dar baixa (LIQUIDADO) por recebimento em:\n${linhas.join('\n')}`;
    return criarPendencia(ctx, 'dar_baixa_titulo', { tituloIds: ids }, resumo);
  },

  async agendar_lembrete(e, ctx) {
    const d = dia(e.data);
    const h = String(e.hora ?? '').trim();
    if (!d || !/^([01]\d|2[0-3]):[0-5]\d$/.test(h)) return { erro: 'Data (AAAA-MM-DD) ou hora (HH:MM) inválida.' };
    const quando = new Date(inicioDoDiaBR(d).getTime() + (+h.slice(0, 2) * 60 + +h.slice(3)) * 60000);
    if (quando.getTime() < Date.now()) return { erro: 'Essa data/hora já passou.' };
    const texto = String(e.texto ?? '').trim().slice(0, 500);
    if (!texto) return { erro: 'Diga o que devo lembrar.' };
    const contatos = await prisma.meninaContato.findMany({ where: { ativo: true } });
    let destinos: string[] = [];
    if (e.para === 'administrador') destinos = contatos.filter(c => c.papel === 'ADMIN').map(c => c.telefone);
    else if (e.para === 'equipe') destinos = contatos.map(c => c.telefone);
    else {
      // Pelo nome; se não bater (nome do login ≠ nome no painel), pelo papel quando só há um número com ele
      const mesmoNome = contatos.filter(c => c.nome.toLowerCase() === ctx.solicitante.toLowerCase());
      const mesmoPapel = contatos.filter(c => c.papel === ctx.papel);
      const eu = mesmoNome.length === 1 ? mesmoNome[0] : mesmoPapel.length === 1 ? mesmoPapel[0] : null;
      if (eu) destinos = [eu.telefone];
    }
    if (!destinos.length) return { erro: 'Não encontrei o WhatsApp de quem deve receber. Cadastre o número em Configurações › Menina.' };
    const para = e.para === 'administrador' ? 'o administrador' : e.para === 'equipe' ? 'a equipe' : 'você';
    const resumo = `Lembrete em ${dataBR(d)} às ${h} para ${para} no WhatsApp:\n"${texto}"`;
    return criarPendencia(ctx, 'agendar_lembrete', { quando: quando.toISOString(), texto, destinos }, resumo);
  },
};

export async function prepararAcao(nome: string, entrada: any, ctx: Contexto): Promise<unknown> {
  const fn = preparadores[nome];
  if (!fn) return { erro: `Ação desconhecida: ${nome}` };
  return fn(entrada ?? {}, ctx);
}

// ─── Confirmação (SIM / NÃO) e execução ─────────────────────────────────────

const RE_SIM = /^\s*(sim|s|ss|sim+|confirmo|confirmado|confirma|pode|pode sim|pode fazer|ok|beleza|isso|positivo)\s*[.!👍✅]*\s*$/i;
const RE_NAO = /^\s*(n|n[ãa]o|nao|cancela|cancelar|cancele|negativo)\b/i;

export function ehSim(texto: string) { return RE_SIM.test(texto); }
export function ehNao(texto: string) { return RE_NAO.test(texto); }

/** Pendência válida desta conversa e desta pessoa (expira as vencidas) */
export async function pendenciaAtual(conversaChave: string, solicitante: string) {
  const p = await prisma.meninaPendencia.findFirst({
    where: { conversaChave, status: 'AGUARDANDO' },
    orderBy: { criadoEm: 'desc' },
  });
  if (!p) return null;
  if (p.expiraEm.getTime() < Date.now()) {
    await prisma.meninaPendencia.update({ where: { id: p.id }, data: { status: 'EXPIRADA' } });
    return null;
  }
  return p.solicitante === solicitante ? p : null;
}

/** Executa a pendência confirmada com a mesma lógica das telas e registra em MeninaAcao */
export async function executarPendencia(
  p: { id: string; acao: string; parametros: Prisma.JsonValue; solicitante: string },
  canal: string,
  saida: { operacaoId?: string } = {},
): Promise<string> {
  // Marca antes de executar: um SIM repetido não executa duas vezes
  const marcada = await prisma.meninaPendencia.updateMany({ where: { id: p.id, status: 'AGUARDANDO' }, data: { status: 'EXECUTADA' } });
  if (!marcada.count) return 'Essa ação já foi tratada.';
  const par = (p.parametros ?? {}) as any;
  let texto = '';
  let resultado: unknown = null;
  let sucesso = true;
  try {
    if (p.acao === 'criar_operacao') {
      const r = await criarOperacao(par);
      resultado = r.body; sucesso = r.status < 300;
      texto = sucesso ? `✅ Operação *${r.body.numero}* criada com ${par.titulos.length} título(s).` : `❌ Não consegui criar a operação: ${r.body.error}`;
      if (sucesso) saida.operacaoId = r.body.id;
    } else if (p.acao === 'prorrogar_titulo') {
      const r = await prorrogarTitulo(par.tituloId, { novaData: par.novaData, taxaCliente: par.taxaCliente, taxaFornecedor: par.taxaFornecedor });
      resultado = r.body; sucesso = r.status < 300;
      texto = sucesso ? `✅ Prorrogado para ${dataBR(par.novaData)}. Encargo da prorrogação: ${real(n2(r.body.encargoProrrogacao))}.` : `❌ Não consegui prorrogar: ${r.body.error}`;
      if (r.body?.avisoAsaas) texto += `\n⚠️ ${r.body.avisoAsaas}`;
    } else if (p.acao === 'registrar_pagamento_parcial') {
      const r = await registrarPagamentoParcial(par.tituloId, { valorPagamento: par.valorPagamento });
      resultado = r.body; sucesso = r.status < 300;
      texto = sucesso ? `✅ Pagamento de ${real(n2(r.body.valorPago))} registrado. Saldo agora: ${real(n2(r.body.saldo))}.` : `❌ Não consegui registrar: ${r.body.error}`;
      if (r.body?.avisoAsaas) texto += `\n⚠️ ${r.body.avisoAsaas}`;
    } else if (p.acao === 'dar_baixa_titulo') {
      const ok: string[] = [], jaEstavam: string[] = [], falhas: string[] = [];
      for (const id of par.tituloIds ?? []) {
        const t = await prisma.titulo.findUnique({ where: { id }, select: { numero: true, status: true } });
        if (t?.status === 'LIQUIDADO') { jaEstavam.push(t.numero); continue; }
        const r = await darBaixaTitulo(id);
        if (r.status < 300) ok.push(t?.numero ?? id);
        if (r.body?.avisoAsaas) falhas.push(`${t?.numero ?? id}: ${r.body.avisoAsaas}`);
        else falhas.push(`${t?.numero ?? id} (${r.body.error})`);
      }
      resultado = { baixados: ok, jaLiquidados: jaEstavam, falhas }; sucesso = falhas.length === 0;
      texto = [
        ok.length ? `✅ Baixa feita: ${ok.join(', ')}.` : '',
        jaEstavam.length ? `ℹ️ Já estavam liquidados: ${jaEstavam.join(', ')}.` : '',
        falhas.length ? `⚠️ Sem baixa: ${falhas.join('; ')}.` : '',
      ].filter(Boolean).join('\n');
    } else if (p.acao === 'agendar_lembrete') {
      const l = await prisma.meninaLembrete.create({
        data: { quando: new Date(par.quando), texto: par.texto, destinos: (par.destinos ?? []).join(','), criadoPor: p.solicitante },
      });
      resultado = { lembreteId: l.id };
      texto = `✅ Lembrete agendado para ${formatarDataBR(l.quando)} às ${new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' }).format(l.quando)}.`;
    } else {
      sucesso = false; texto = 'Ação desconhecida.';
    }
  } catch (e) {
    console.error('[menina/executar]', e);
    sucesso = false;
    texto = '❌ Deu erro ao executar. Nada foi alterado; confira na tela.';
    resultado = { erro: e instanceof Error ? e.message : String(e) };
  }
  await prisma.meninaAcao.create({
    data: {
      ferramenta: `executou:${p.acao}`,
      solicitante: p.solicitante,
      canal,
      parametros: par as Prisma.InputJsonValue,
      resultado: (resultado ?? null) as Prisma.InputJsonValue,
      sucesso,
    },
  }).catch(err => console.error('[menina] falha ao registrar execução', err));
  if (!sucesso) {
    await prisma.meninaPendencia.update({ where: { id: p.id }, data: { status: 'FALHOU' } }).catch(() => {});
  }
  return texto;
}

export async function cancelarPendencia(id: string) {
  await prisma.meninaPendencia.update({ where: { id }, data: { status: 'CANCELADA' } });
}
