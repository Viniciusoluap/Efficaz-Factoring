/**
 * Ferramentas da Menina (fase 1: leitura e simulação).
 * Toda conta sai daqui — de calculos.ts, datas.ts e hp12c.ts. A IA só interpreta e explica.
 */
import type Anthropic from '@anthropic-ai/sdk';
import { Prisma, TituloStatus } from '@prisma/client';
import { differenceInDays } from 'date-fns';
import { prisma } from '@/lib/prisma';
import {
  calcularOperacao, calcularFiscal, calcularDataD2, calcularProrrogacao, impostoDoTitulo, validarTaxas, arredondar,
} from '@/lib/calculos';
import { hojeBR, diaBR, diasEntre, somarDias, inicioDoDiaBR, limitesMesBR, limitesAnoBR, formatarDataBR, ehFeriado } from '@/lib/datas';
import { calcular, OPERACOES_CALCULADORA, type OperacaoCalculadora } from '@/lib/hp12c';
import { NOMES_ESCRITA, prepararAcao } from './acoes';
import { gerarDocumentoOperacao, TIPOS_DOCUMENTO, NOME_DOCUMENTO, type TipoDocumento } from '@/lib/servicos/documentos';
import { lerConfigAsaas, saldo as saldoAsaas, extrato as extratoAsaas, consultarCobranca, TIPO_LANCAMENTO } from '@/lib/asaas';
import { NOMES_MEMORIA, executarMemoria } from './memoria';

export interface Contexto {
  solicitante: string;           // nome (e telefone, no WhatsApp) de quem pediu
  papel: 'ADMIN' | 'OPERADOR';
  canal: 'SISTEMA' | 'WHATSAPP';
  conversaChave: string;
  memorias?: { id: string }[]; // lista mostrada na mensagem (para "esquecer #n")
  anexos?: Anexo[];             // PDFs a enviar junto com a resposta (WhatsApp) ou links (chat)
}

export interface Anexo { operacaoId: string; tipo: TipoDocumento; nomeArquivo: string; legenda: string; link: string }

type Ferramenta = Anthropic.Tool;

const STATUS = ['PENDENTE', 'APROVADO', 'VENCIDO', 'LIQUIDADO', 'PROTESTADO', 'CANCELADO'];
const ABERTOS: TituloStatus[] = [TituloStatus.PENDENTE, TituloStatus.APROVADO, TituloStatus.VENCIDO];
const TIPO: Record<string, string> = { CHEQUE: 'Cheque', BOLETO: 'Boleto', PROMISSORIA: 'Promissória' };
const SEMANA = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];

const dinheiro = (v: number) =>
  `R$ ${v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const n2 = (v: unknown) => arredondar(Number(v) || 0);

// Datas vindas da IA (AAAA-MM-DD ou DD/MM/AAAA) → meio-dia UTC, igual à criação de títulos
function parseDia(v: unknown): Date | null {
  let s = String(v ?? '').trim();
  const br = s.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (br) s = `${br[3]}-${br[2]}-${br[1]}`;
  s = s.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const d = new Date(`${s}T12:00:00.000Z`);
  return isNaN(d.getTime()) ? null : d;
}
function exigirDia(v: unknown, nome: string): Date {
  const d = parseDia(v);
  if (!d) throw new Error(`Data inválida em "${nome}" (use AAAA-MM-DD).`);
  return d;
}
const diaISO = (d: Date) => d.toISOString().slice(0, 10);
const comSemana = (d: Date) => `${formatarDataBR(d)} (${SEMANA[new Date(`${diaISO(d)}T12:00:00Z`).getUTCDay()]})`;

async function lerConfigFiscal() {
  try {
    const rows = await prisma.$queryRaw<any[]>`SELECT "taxaMinimaFiscal", "aliquotaImposto" FROM configuracoes WHERE id = 'default'`;
    return rows[0] ?? null;
  } catch { return null; }
}

function saldoDe(t: { valor: unknown; pagamentos?: { valor: unknown }[] }) {
  const pago = (t.pagamentos ?? []).reduce((s, p) => s + Number(p.valor), 0);
  return n2(Number(t.valor) - pago);
}

function situacao(t: { status: string; dataVencimento: Date }) {
  if (!ABERTOS.includes(t.status as TituloStatus)) return t.status;
  const d = diasEntre(hojeBR(), diaBR(t.dataVencimento));
  if (d < 0) return `${t.status} — vencido há ${-d} dia(s)`;
  if (d === 0) return `${t.status} — vence hoje`;
  return `${t.status} — vence em ${d} dia(s)`;
}

function resumoTitulo(t: any) {
  return {
    id: t.id,
    numero: t.numero,
    tipo: TIPO[t.tipo] ?? t.tipo,
    status: t.status,
    situacao: situacao(t),
    valor: n2(t.valor),
    saldo: saldoDe(t),
    vencimento: formatarDataBR(t.dataVencimento),
    emitente: t.emitenteNome,
    sacado: t.sacadoNome,
    cliente: t.cliente?.nome ?? null,
    fornecedor: t.fornecedor?.nome ?? null,
    operacao: t.operacao?.numero ?? null,
  };
}

const incluirResumo = {
  cliente: { select: { nome: true } },
  fornecedor: { select: { nome: true } },
  operacao: { select: { numero: true } },
  pagamentos: { select: { valor: true } },
} satisfies Prisma.TituloInclude;

// Busca de texto que também acha CPF/CNPJ digitado com ou sem pontuação
async function filtroTexto(texto: string): Promise<Prisma.TituloWhereInput> {
  const t = texto.trim();
  const digitos = t.replace(/\D/g, '');
  const ou: Prisma.TituloWhereInput[] = [
    { numero: { contains: t, mode: 'insensitive' } },
    { emitenteNome: { contains: t, mode: 'insensitive' } },
    { sacadoNome: { contains: t, mode: 'insensitive' } },
    { cliente: { nome: { contains: t, mode: 'insensitive' } } },
    { fornecedor: { nome: { contains: t, mode: 'insensitive' } } },
    { operacao: { numero: { contains: t, mode: 'insensitive' } } },
    { emitenteCpfCnpj: { contains: t } },
    { sacadoCpfCnpj: { contains: t } },
  ];
  if (digitos.length >= 5) {
    const like = `%${digitos}%`;
    const rows = await prisma.$queryRaw<{ id: string }[]>`
      SELECT t.id FROM titulos t
      LEFT JOIN clientes c ON c.id = t."clienteId"
      WHERE regexp_replace(t."emitenteCpfCnpj", '[^0-9]', '', 'g') LIKE ${like}
         OR regexp_replace(t."sacadoCpfCnpj", '[^0-9]', '', 'g') LIKE ${like}
         OR regexp_replace(COALESCE(c."cpfCnpj", ''), '[^0-9]', '', 'g') LIKE ${like}
      LIMIT 500`;
    if (rows.length) ou.push({ id: { in: rows.map(r => r.id) } });
  }
  return { OR: ou };
}

async function acharTitulo(ref: string) {
  const r = String(ref ?? '').trim();
  if (!r) throw new Error('Informe o número ou o id do título.');
  const porId = await prisma.titulo.findUnique({ where: { id: r }, select: { id: true } });
  if (porId) return [porId.id];
  const lista = await prisma.titulo.findMany({
    where: { numero: { equals: r, mode: 'insensitive' } },
    select: { id: true },
    take: 6,
    orderBy: { dataVencimento: 'desc' },
  });
  return lista.map(x => x.id);
}

// ─── Definições (ordem estável: faz parte do cache de prompt) ────────────────

const obj = (properties: Record<string, unknown>, required: string[] = []) => ({
  type: 'object' as const,
  properties,
  required,
  additionalProperties: false,
});
const str = (description: string) => ({ type: 'string', description });
const num = (description: string) => ({ type: 'number', description });
const int = (description: string) => ({ type: 'integer', description });

export const FERRAMENTAS_LEITURA: Ferramenta[] = [
  {
    name: 'buscar_titulos',
    description:
      'Busca títulos (cheques, boletos, promissórias) por texto (número, emitente, sacado, cliente, fornecedor, operação ou CPF/CNPJ), status e/ou período de vencimento. Devolve a lista com valor, saldo, vencimento e situação, mais a contagem e as somas calculadas. Use para perguntas como "quais cheques do Fulano estão em aberto?".',
    input_schema: obj({
      texto: str('Texto para procurar (nome, número, CPF/CNPJ). Opcional.'),
      status: { type: 'string', enum: [...STATUS, 'EM_ABERTO'], description: 'EM_ABERTO = PENDENTE, APROVADO ou VENCIDO.' },
      vencimento_de: str('Vencimento a partir de (AAAA-MM-DD).'),
      vencimento_ate: str('Vencimento até (AAAA-MM-DD), inclusive.'),
      limite: int('Máximo de títulos na lista (padrão 20, máximo 50).'),
    }),
    strict: true,
  },
  {
    name: 'ver_titulo',
    description:
      'Mostra todos os detalhes de um título pelo número ou id: valores contratados (encargo, líquido, custo do fornecedor, spread), imposto recalculado com a configuração atual, D+2, prorrogações, pagamentos parciais, saldo e situação.',
    input_schema: obj({ numero_ou_id: str('Número do título (ex.: 000123) ou id.') }, ['numero_ou_id']),
    strict: true,
  },
  {
    name: 'ver_operacao',
    description: 'Mostra uma operação (ex.: OP-00012) com seus títulos e os totais (cancelados ficam fora das somas).',
    input_schema: obj({ numero_ou_id: str('Número da operação (OP-00012 ou só 12) ou id.') }, ['numero_ou_id']),
    strict: true,
  },
  {
    name: 'listar_operacoes',
    description: 'Lista as operações mais recentes, com filtro opcional por cliente/fornecedor e período de cadastro.',
    input_schema: obj({
      texto: str('Nome do cliente ou do fornecedor. Opcional.'),
      de: str('Cadastrada a partir de (AAAA-MM-DD).'),
      ate: str('Cadastrada até (AAAA-MM-DD), inclusive.'),
      limite: int('Máximo de operações (padrão 15, máximo 50).'),
    }),
    strict: true,
  },
  {
    name: 'vencimentos',
    description:
      'Agenda de vencimentos (mesma lógica da tela Vencimentos): títulos em aberto vencidos, que vencem hoje e nos próximos dias, com totais.',
    input_schema: obj({ dias_a_frente: int('Quantos dias à frente listar como "próximos" (padrão 3, máximo 60).') }),
    strict: true,
  },
  {
    name: 'resumo_periodo',
    description:
      'Resumo financeiro (mesma lógica dos Relatórios): volume, encargos, líquido pago, custo do fornecedor, spread bruto, imposto recalculado com a configuração atual, spread líquido e prorrogações. Filtra pelo mês/ano de cadastro (horário de Brasília) e opcionalmente por cliente ou fornecedor. Cancelados ficam fora das somas.',
    input_schema: obj({
      ano: int('Ano (ex.: 2026). Sem ano = todo o período.'),
      mes: int('Mês 1–12 (exige ano).'),
      cliente: str('Nome ou CPF/CNPJ do cliente. Opcional.'),
      fornecedor: str('Nome ou CPF/CNPJ do fornecedor (investidor). Opcional.'),
    }),
    strict: true,
  },
  {
    name: 'ver_cliente',
    description: 'Dados de um cliente (cedente) e a carteira dele: títulos em aberto, vencidos, liquidados e operações.',
    input_schema: obj({ nome_ou_documento: str('Nome ou CPF/CNPJ do cliente.') }, ['nome_ou_documento']),
    strict: true,
  },
  {
    name: 'ver_fornecedor',
    description:
      'Dados de um fornecedor (investidor) exatamente como no portal dele: capital total, alocado, rendimento, disponível e os títulos financiados.',
    input_schema: obj({ nome_ou_documento: str('Nome ou CPF/CNPJ do fornecedor.') }, ['nome_ou_documento']),
    strict: true,
  },
  {
    name: 'simular_operacao',
    description:
      'Simula uma operação com as regras do sistema (mesmo cálculo da tela Nova Operação): encargo sobre o prazo até o D+2 (mínimo R$ 50), líquido do cliente, custo do fornecedor em dias corridos, spread, imposto pelo espelho fiscal e totais. Use sempre que precisar de qualquer valor de operação.',
    input_schema: obj({
      taxa_cliente: num('Taxa do cliente em % ao mês (ex.: 4.5).'),
      taxa_fornecedor: num('Taxa do fornecedor em % ao mês (ex.: 2).'),
      titulos: {
        type: 'array',
        description: 'Títulos da operação.',
        items: obj({
          valor: num('Valor de face em reais.'),
          data_emissao: str('Data de emissão/compra (AAAA-MM-DD). Normalmente hoje.'),
          data_vencimento: str('Vencimento (AAAA-MM-DD).'),
          numero: str('Número do título (opcional).'),
        }, ['valor', 'data_emissao', 'data_vencimento']),
      },
    }, ['taxa_cliente', 'taxa_fornecedor', 'titulos']),
    strict: true,
  },
  {
    name: 'simular_prorrogacao',
    description:
      'Simula a prorrogação de um título (regra do sistema: valores originais congelados; cobra só a extensão com a taxa nova, do D+2 do vencimento anterior ao D+2 da nova data, mínimo R$ 50; custo do fornecedor em dias corridos). Informe o título existente OU valor e vencimento atual.',
    input_schema: obj({
      titulo: str('Número ou id do título existente (opcional).'),
      valor: num('Valor do título, se não informar o título.'),
      vencimento_atual: str('Vencimento atual (AAAA-MM-DD), se não informar o título.'),
      novo_vencimento: str('Nova data de vencimento (AAAA-MM-DD).'),
      taxa_cliente: num('Taxa da prorrogação em % ao mês.'),
      taxa_fornecedor: num('Taxa do fornecedor em % ao mês (padrão: a do título).'),
    }, ['novo_vencimento', 'taxa_cliente']),
    strict: true,
  },
  {
    name: 'calcular_d2',
    description:
      'Calcula a data de liberação D+2 (compensação bancária) de um vencimento, pulando domingos, feriados nacionais bancários e sábado como D+1.',
    input_schema: obj({ data_vencimento: str('Vencimento (AAAA-MM-DD).') }, ['data_vencimento']),
    strict: true,
  },
  {
    name: 'dias_uteis',
    description: 'Conta dias corridos e dias úteis bancários (segunda a sexta, sem feriados nacionais) entre duas datas e lista os feriados no meio.',
    input_schema: obj({
      data_inicio: str('Data inicial (AAAA-MM-DD), não conta.'),
      data_fim: str('Data final (AAAA-MM-DD), conta.'),
    }, ['data_inicio', 'data_fim']),
    strict: true,
  },
  {
    name: 'calculadora',
    description:
      'Calculadora financeira HP 12C. Use para QUALQUER conta (nunca calcule de cabeça). Operações e parâmetros: ' +
      'juros_simples/juros_compostos (capital, taxa, n); desconto_comercial/desconto_racional/desconto_racional_composto (nominal, taxa, n); ' +
      'tvm (4 de: n, taxa, pv, pmt, fv; inicio=true p/ antecipado; sinais: saída negativa, entrada positiva); ' +
      'taxa_equivalente (taxa, dias_origem, dias_destino; mês=30, ano=360, dia=1); nominal_para_efetiva/efetiva_para_nominal (taxa, capitalizacoes); ' +
      'prazo_medio (itens [{valor, dias}]); vpl (taxa, fluxos [CF0, CF1…]); tir (fluxos); dias_corridos (data_inicio, data_fim); ' +
      'somar_dias (data_inicio, dias); somar (valores); percentual (valor, taxa); variacao_percentual (de, para). Taxas em % por período.',
    input_schema: obj({
      operacao: { type: 'string', enum: [...OPERACOES_CALCULADORA] },
      capital: num('Capital.'),
      nominal: num('Valor nominal (de face).'),
      taxa: num('Taxa em % por período.'),
      n: num('Número de períodos.'),
      pv: num('Valor presente.'),
      pmt: num('Parcela.'),
      fv: num('Valor futuro.'),
      inicio: { type: 'boolean', description: 'Pagamento antecipado (BEGIN).' },
      dias_origem: num('Dias do período da taxa informada.'),
      dias_destino: num('Dias do período desejado.'),
      capitalizacoes: num('Capitalizações no período.'),
      itens: { type: 'array', items: obj({ valor: num('Valor.'), dias: num('Dias.') }, ['valor', 'dias']) },
      fluxos: { type: 'array', items: { type: 'number' } },
      valores: { type: 'array', items: { type: 'number' } },
      data_inicio: str('AAAA-MM-DD'),
      data_fim: str('AAAA-MM-DD'),
      dias: num('Dias a somar (negativo subtrai).'),
      valor: num('Valor base.'),
      de: num('Valor inicial.'),
      para: num('Valor final.'),
    }, ['operacao']),
    strict: true,
  },
  {
    name: 'enviar_documentos_operacao',
    description:
      'Gera e envia os PDFs de uma operação (os mesmos dos botões da tela): contrato do cliente (cedente), contrato do fornecedor (investidor) e os documentos dos títulos (notas promissórias, boletos, cheques). No WhatsApp os arquivos chegam na conversa de quem pediu, logo após a sua resposta; no chat do sistema viram links para baixar. Não altera dados (não precisa de SIM). Use sempre que pedirem contrato, promissória, documentos para assinar ou para mandar ao cliente/investidor.',
    input_schema: obj({
      operacao: str('Número (OP-00016 ou 16) ou id da operação.'),
      documentos: {
        type: 'array',
        items: { type: 'string', enum: [...TIPOS_DOCUMENTO] },
        description: 'Quais: contrato_cliente, contrato_fornecedor, titulos. Omitido = os três.',
      },
    }, ['operacao']),
  },
  {
    name: 'saldo_conta',
    description: 'Saldo disponível agora na conta Asaas da empresa (de onde saem os boletos). Use quando perguntarem saldo, quanto tem na conta etc.',
    input_schema: obj({}),
    strict: true,
  },
  {
    name: 'extrato_conta',
    description: 'Extrato da conta Asaas (entradas e saídas: boletos recebidos, tarifas, transferências) num período. Padrão: últimos 7 dias.',
    input_schema: obj({
      de: str('Data inicial (AAAA-MM-DD).'),
      ate: str('Data final (AAAA-MM-DD).'),
    }),
    strict: true,
  },
];

// ─── Execução ────────────────────────────────────────────────────────────────

type Executor = (entrada: any, ctx: Contexto) => Promise<unknown>;

const executores: Record<string, Executor> = {
  async buscar_titulos(e) {
    const where: Prisma.TituloWhereInput = {};
    const and: Prisma.TituloWhereInput[] = [];
    if (e.texto) and.push(await filtroTexto(String(e.texto)));
    if (e.status === 'EM_ABERTO') and.push({ status: { in: ABERTOS } });
    else if (e.status && STATUS.includes(e.status)) and.push({ status: e.status });
    if (e.vencimento_de) and.push({ dataVencimento: { gte: inicioDoDiaBR(diaISO(exigirDia(e.vencimento_de, 'vencimento_de'))) } });
    if (e.vencimento_ate) and.push({ dataVencimento: { lt: inicioDoDiaBR(somarDias(diaISO(exigirDia(e.vencimento_ate, 'vencimento_ate')), 1)) } });
    if (and.length) where.AND = and;
    const limite = Math.min(Math.max(Number(e.limite) || 20, 1), 50);
    const [total, lista, todos] = await Promise.all([
      prisma.titulo.count({ where }),
      prisma.titulo.findMany({ where, include: incluirResumo, orderBy: [{ dataVencimento: 'asc' }, { valor: 'asc' }], take: limite }),
      prisma.titulo.findMany({ where, select: { valor: true, status: true, pagamentos: { select: { valor: true } } } }),
    ]);
    const validos = todos.filter(t => t.status !== 'CANCELADO');
    return {
      encontrados: total,
      mostrando: lista.length,
      soma_valor_sem_cancelados: n2(validos.reduce((s, t) => s + Number(t.valor), 0)),
      soma_saldo_sem_cancelados: n2(validos.reduce((s, t) => s + saldoDe(t), 0)),
      titulos: lista.map(resumoTitulo),
    };
  },

  async ver_titulo(e) {
    const ids = await acharTitulo(e.numero_ou_id);
    if (!ids.length) return { erro: 'Nenhum título encontrado com esse número/id.' };
    const config = await lerConfigFiscal();
    const titulos = await prisma.titulo.findMany({
      where: { id: { in: ids } },
      include: {
        ...incluirResumo,
        cliente: { select: { nome: true, cpfCnpj: true } },
        prorrogacoes: { orderBy: { criadoEm: 'asc' } },
        pagamentos: { orderBy: { data: 'asc' } },
      },
    });
    const detalhes = await Promise.all(titulos.map(async t => {
      const fiscal = impostoDoTitulo(t, config);
      const d2 = calcularDataD2(new Date(t.dataVencimento));
      return {
        ...resumoTitulo(t),
        emitente_documento: t.emitenteCpfCnpj,
        sacado_documento: t.sacadoCpfCnpj,
        emissao: formatarDataBR(t.dataEmissao),
        prazo_dias: t.prazo,
        liberacao_d2: comSemana(d2),
        taxa_cliente_am: Number(t.taxaCliente),
        taxa_fornecedor_am: Number(t.taxaFornecedor),
        encargo: n2(t.encargo),
        liquido_cliente: n2(t.valorLiquidoCliente),
        custo_fornecedor: n2(t.custoCedente),
        spread_bruto: n2(t.spreadBruto),
        imposto_recalculado: fiscal.imposto,
        spread_liquido_recalculado: fiscal.spreadLiquido,
        prorrogacoes: t.prorrogacoes.map(p => ({
          de: formatarDataBR(p.dataVencAnterior),
          para: formatarDataBR(p.dataVencNova),
          taxa_am: Number(p.taxaCliente),
          encargo: n2(p.encargoProrrogacao),
          custo_fornecedor: n2(p.custoProrrogacao),
          em: formatarDataBR(p.criadoEm),
        })),
        pagamentos_parciais: t.pagamentos.map(p => ({ valor: n2(p.valor), data: formatarDataBR(p.data) })),
        boleto_asaas: t.boletoProvedor === 'ASAAS' && t.boletoId
          ? { emitido_em: t.boletoEmitidoEm ? formatarDataBR(t.boletoEmitidoEm) : null, linha_digitavel: t.linhaDigitavel, link: t.boletoUrl, situacao_no_asaas: await situacaoBoleto(t.boletoId) }
          : null,
        observacoes: t.observacoes ?? null,
      };
    }));
    return detalhes.length === 1 ? detalhes[0] : { aviso: 'Mais de um título com esse número.', titulos: detalhes };
  },

  async ver_operacao(e) {
    const r = String(e.numero_ou_id ?? '').trim();
    const so = r.replace(/\D/g, '');
    const numero = /^\d+$/.test(r) ? `OP-${so.padStart(5, '0')}` : r.toUpperCase();
    const op = await prisma.operacao.findFirst({
      where: { OR: [{ id: r }, { numero }] },
      include: {
        cliente: { select: { nome: true } },
        fornecedor: { select: { nome: true } },
        titulos: { include: incluirResumo, orderBy: [{ dataVencimento: 'asc' }] },
      },
    });
    if (!op) return { erro: 'Operação não encontrada.' };
    const config = await lerConfigFiscal();
    const validos = op.titulos.filter(t => t.status !== 'CANCELADO');
    const soma = (f: (t: any) => number) => n2(validos.reduce((s, t) => s + f(t), 0));
    return {
      id: op.id,
      numero: op.numero,
      status: op.status,
      cadastrada_em: formatarDataBR(op.criadoEm),
      cliente: op.cliente?.nome ?? null,
      fornecedor: op.fornecedor?.nome ?? null,
      taxa_cliente_am: Number(op.taxaCliente),
      taxa_fornecedor_am: Number(op.taxaFornecedor),
      observacoes: op.observacoes,
      totais_sem_cancelados: {
        titulos: validos.length,
        valor: soma(t => Number(t.valor)),
        encargo: soma(t => Number(t.encargo)),
        liquido_cliente: soma(t => Number(t.valorLiquidoCliente)),
        custo_fornecedor: soma(t => Number(t.custoCedente)),
        spread_bruto: soma(t => Number(t.spreadBruto)),
        imposto_recalculado: soma(t => impostoDoTitulo(t, config).imposto),
        spread_liquido_recalculado: soma(t => impostoDoTitulo(t, config).spreadLiquido),
        saldo_a_receber: soma(t => (ABERTOS.includes(t.status) ? saldoDe(t) : 0)),
      },
      titulos: op.titulos.map(t => ({ ...resumoTitulo(t), encargo: n2(t.encargo), liquido_cliente: n2(t.valorLiquidoCliente) })),
    };
  },

  async listar_operacoes(e) {
    const where: Prisma.OperacaoWhereInput = {};
    if (e.texto) {
      const t = String(e.texto);
      where.OR = [
        { cliente: { nome: { contains: t, mode: 'insensitive' } } },
        { fornecedor: { nome: { contains: t, mode: 'insensitive' } } },
        { numero: { contains: t, mode: 'insensitive' } },
      ];
    }
    const criado: Prisma.DateTimeFilter = {};
    if (e.de) criado.gte = inicioDoDiaBR(diaISO(exigirDia(e.de, 'de')));
    if (e.ate) criado.lt = inicioDoDiaBR(somarDias(diaISO(exigirDia(e.ate, 'ate')), 1));
    if (e.de || e.ate) where.criadoEm = criado;
    const limite = Math.min(Math.max(Number(e.limite) || 15, 1), 50);
    const ops = await prisma.operacao.findMany({
      where,
      orderBy: { criadoEm: 'desc' },
      take: limite,
      include: {
        cliente: { select: { nome: true } },
        fornecedor: { select: { nome: true } },
        titulos: { select: { valor: true, status: true, valorLiquidoCliente: true } },
      },
    });
    return {
      operacoes: ops.map(o => {
        const v = o.titulos.filter(t => t.status !== 'CANCELADO');
        return {
          numero: o.numero,
          cadastrada_em: formatarDataBR(o.criadoEm),
          cliente: o.cliente?.nome ?? null,
          fornecedor: o.fornecedor?.nome ?? null,
          taxa_cliente_am: Number(o.taxaCliente),
          titulos: v.length,
          valor: n2(v.reduce((s, t) => s + Number(t.valor), 0)),
          liquido_cliente: n2(v.reduce((s, t) => s + Number(t.valorLiquidoCliente), 0)),
          status: o.status,
        };
      }),
    };
  },

  async vencimentos(e) {
    const aFrente = Math.min(Math.max(Number(e.dias_a_frente) || 3, 1), 60);
    const titulos = await prisma.titulo.findMany({
      where: { status: { in: ABERTOS } },
      orderBy: [{ dataVencimento: 'asc' }, { valor: 'asc' }],
      include: incluirResumo,
    });
    const hoje = hojeBR();
    const dias = (t: { dataVencimento: Date }) => diasEntre(hoje, diaBR(t.dataVencimento));
    const grupo = (lista: typeof titulos) => ({
      quantidade: lista.length,
      total_valor: n2(lista.reduce((s, t) => s + Number(t.valor), 0)),
      total_saldo: n2(lista.reduce((s, t) => s + saldoDe(t), 0)),
      titulos: lista.slice(0, 40).map(resumoTitulo),
      ...(lista.length > 40 ? { aviso: `Mostrando 40 de ${lista.length}.` } : {}),
    });
    return {
      hoje: formatarDataBR(inicioDoDiaBR(hoje)),
      vencidos: grupo(titulos.filter(t => dias(t) < 0)),
      vencem_hoje: grupo(titulos.filter(t => dias(t) === 0)),
      proximos: { dias: aFrente, ...grupo(titulos.filter(t => dias(t) >= 1 && dias(t) <= aFrente)) },
    };
  },

  async resumo_periodo(e) {
    const where: Prisma.TituloWhereInput = { status: { not: 'CANCELADO' } };
    let periodo = 'todo o período';
    const ano = Number(e.ano) || null;
    const mes = Number(e.mes) || null;
    if (ano && mes) {
      if (mes < 1 || mes > 12) throw new Error('Mês precisa ser de 1 a 12.');
      const { inicio, fim } = limitesMesBR(ano, mes);
      where.criadoEm = { gte: inicio, lt: fim };
      periodo = `${String(mes).padStart(2, '0')}/${ano}`;
    } else if (ano) {
      const { inicio, fim } = limitesAnoBR(ano);
      where.criadoEm = { gte: inicio, lt: fim };
      periodo = String(ano);
    }
    const filtros: string[] = [];
    if (e.cliente) {
      const c = await acharPessoa('cliente', String(e.cliente));
      if (!c.length) return { erro: 'Cliente não encontrado.' };
      if (c.length > 1) return { erro: 'Mais de um cliente com esse nome; seja mais específico.', opcoes: c.map(x => x.nome) };
      where.clienteId = c[0].id; filtros.push(`cliente ${c[0].nome}`);
    }
    if (e.fornecedor) {
      const f = await acharPessoa('fornecedor', String(e.fornecedor));
      if (!f.length) return { erro: 'Fornecedor não encontrado.' };
      if (f.length > 1) return { erro: 'Mais de um fornecedor com esse nome; seja mais específico.', opcoes: f.map(x => x.nome) };
      where.fornecedorId = f[0].id; filtros.push(`fornecedor ${f[0].nome}`);
    }
    const [titulos, config] = await Promise.all([
      prisma.titulo.findMany({
        where,
        select: {
          id: true, tipo: true, valor: true, encargo: true, valorLiquidoCliente: true, custoCedente: true, spreadBruto: true,
          dataEmissao: true, dataVencimento: true,
        },
      }),
      lerConfigFiscal(),
    ]);
    let prorrogacoes = 0, custoProrrogacoes = 0;
    if (titulos.length) {
      const agg = await prisma.prorrogacao.aggregate({
        where: { tituloId: { in: titulos.map(t => t.id) } },
        _sum: { encargoProrrogacao: true, custoProrrogacao: true },
      });
      prorrogacoes = n2(agg._sum.encargoProrrogacao);
      custoProrrogacoes = n2(agg._sum.custoProrrogacao);
    }
    const soma = (f: (t: (typeof titulos)[number]) => number) => n2(titulos.reduce((s, t) => s + f(t), 0));
    const porTipo: Record<string, { quantidade: number; valor: number }> = {};
    for (const t of titulos) {
      const k = TIPO[t.tipo] ?? t.tipo;
      porTipo[k] = porTipo[k] ?? { quantidade: 0, valor: 0 };
      porTipo[k].quantidade++;
      porTipo[k].valor = n2(porTipo[k].valor + Number(t.valor));
    }
    return {
      periodo: `${periodo} (pela data de cadastro, horário de Brasília)`,
      filtros: filtros.length ? filtros : 'nenhum',
      titulos: titulos.length,
      volume: soma(t => Number(t.valor)),
      encargos: soma(t => Number(t.encargo)),
      liquido_pago_clientes: soma(t => Number(t.valorLiquidoCliente)),
      custo_fornecedores: soma(t => Number(t.custoCedente)),
      spread_bruto: soma(t => Number(t.spreadBruto)),
      imposto_recalculado: soma(t => impostoDoTitulo(t, config).imposto),
      spread_liquido_recalculado: soma(t => impostoDoTitulo(t, config).spreadLiquido),
      encargos_de_prorrogacao: prorrogacoes,
      custo_fornecedor_prorrogacoes: custoProrrogacoes,
      por_tipo: porTipo,
      observacao: 'Cancelados fora das somas. Imposto recalculado com a configuração fiscal atual.',
    };
  },

  async ver_cliente(e) {
    const lista = await acharPessoa('cliente', String(e.nome_ou_documento));
    if (!lista.length) return { erro: 'Cliente não encontrado.' };
    if (lista.length > 1) return { aviso: 'Encontrei mais de um cliente; diga qual.', opcoes: lista.map(c => c.nome) };
    const c = await prisma.cliente.findUnique({
      where: { id: lista[0].id },
      include: {
        titulos: { include: incluirResumo, orderBy: { dataVencimento: 'asc' } },
        _count: { select: { operacoes: true } },
      },
    });
    if (!c) return { erro: 'Cliente não encontrado.' };
    const hoje = hojeBR();
    const abertos = c.titulos.filter(t => ABERTOS.includes(t.status));
    const vencidos = abertos.filter(t => diasEntre(hoje, diaBR(t.dataVencimento)) < 0);
    const liquidados = c.titulos.filter(t => t.status === 'LIQUIDADO');
    type T = (typeof abertos)[number];
    const soma = (l: T[], f: (t: T) => number) => n2(l.reduce((s, t) => s + f(t), 0));
    return {
      nome: c.nome,
      documento: c.cpfCnpj,
      email: c.email,
      telefone: c.telefone,
      ativo: c.ativo,
      cliente_desde: formatarDataBR(c.criadoEm),
      operacoes: c._count.operacoes,
      em_aberto: { quantidade: abertos.length, valor: soma(abertos, t => Number(t.valor)), saldo: soma(abertos, saldoDe) },
      vencidos: { quantidade: vencidos.length, saldo: soma(vencidos, saldoDe) },
      liquidados: { quantidade: liquidados.length, valor: soma(liquidados, t => Number(t.valor)) },
      titulos_em_aberto: abertos.slice(0, 30).map(resumoTitulo),
    };
  },

  async ver_fornecedor(e) {
    const lista = await acharPessoa('fornecedor', String(e.nome_ou_documento));
    if (!lista.length) return { erro: 'Fornecedor não encontrado.' };
    if (lista.length > 1) return { aviso: 'Encontrei mais de um fornecedor; diga qual.', opcoes: lista.map(c => c.nome) };
    const f = await prisma.fornecedor.findUnique({ where: { id: lista[0].id } });
    if (!f) return { erro: 'Fornecedor não encontrado.' };
    // Mesmas contas do portal do fornecedor (/sistema/portal/fornecedor)
    const titulos = await prisma.titulo.findMany({
      where: { fornecedorId: f.id },
      orderBy: [{ dataVencimento: 'asc' }],
      include: incluirResumo,
    });
    const capitalTotal = n2(f.capitalTotal);
    const alocado = n2(titulos.reduce((s, t) => s + Number(t.valor), 0));
    const rendimento = n2(titulos.reduce((s, t) => s + Number(t.custoCedente), 0));
    return {
      nome: f.nome,
      documento: f.cpfCnpj,
      email: f.email,
      telefone: f.telefone,
      ativo: f.ativo,
      capital_total: capitalTotal,
      alocado,
      rendimento,
      disponivel: n2(capitalTotal - alocado),
      observacao: 'Mesmos números do portal do fornecedor: alocado = soma dos valores dos títulos; rendimento = soma do custo do fornecedor (taxa do fornecedor por operação).',
      titulos: titulos.slice(-40).map(t => ({ ...resumoTitulo(t), taxa_fornecedor_am: Number(t.taxaFornecedor), rendimento: n2(t.custoCedente), prazo_dias: t.prazo })),
      ...(titulos.length > 40 ? { aviso: `Mostrando os 40 de vencimento mais recente, de ${titulos.length}.` } : {}),
    };
  },

  async simular_operacao(e) {
    const tc = Number(e.taxa_cliente), tf = Number(e.taxa_fornecedor);
    const erroTaxa = validarTaxas(tc, tf);
    if (erroTaxa) return { erro: erroTaxa };
    const lista = Array.isArray(e.titulos) ? e.titulos : [];
    if (!lista.length) return { erro: 'Informe ao menos um título.' };
    if (lista.length > 100) return { erro: 'No máximo 100 títulos por simulação.' };
    const config = await lerConfigFiscal();
    const taxaMinima = Number(config?.taxaMinimaFiscal ?? 0.5);
    const aliquota = Number(config?.aliquotaImposto ?? 38.63);
    const linhas: any[] = [];
    const tot = { valor: 0, encargo: 0, liquido: 0, custo: 0, spread: 0, imposto: 0, spreadLiquido: 0 };
    for (let i = 0; i < lista.length; i++) {
      const t = lista[i];
      const valor = Number(t.valor);
      const emissao = parseDia(t.data_emissao);
      const venc = parseDia(t.data_vencimento);
      if (!Number.isFinite(valor) || valor <= 0 || !emissao || !venc) {
        linhas.push({ titulo: i + 1, erro: 'Valor ou datas inválidos.' }); continue;
      }
      let r;
      try { r = calcularOperacao({ valor, taxaCliente: tc, taxaFornecedor: tf, dataEmissao: emissao, dataVencimento: venc }); }
      catch { linhas.push({ titulo: i + 1, erro: 'O vencimento precisa ser depois da emissão.' }); continue; }
      if (r.valorLiquidoCliente <= 0) {
        linhas.push({ titulo: i + 1, erro: 'O valor é menor que o encargo (mínimo R$ 50,00); o líquido ficaria zero ou negativo.' }); continue;
      }
      const f = calcularFiscal(r, valor, r.prazoEfetivo, taxaMinima, aliquota);
      tot.valor += valor; tot.encargo += r.encargo; tot.liquido += r.valorLiquidoCliente; tot.custo += r.custoCedente;
      tot.spread += r.spreadBruto; tot.imposto += f.impostoProvisao; tot.spreadLiquido += f.spreadLiquido;
      linhas.push({
        titulo: i + 1,
        numero: t.numero ?? null,
        valor: n2(valor),
        emissao: formatarDataBR(emissao),
        vencimento: comSemana(venc),
        liberacao_d2: comSemana(r.dataD2),
        prazo_corrido_dias: r.prazo,
        prazo_cobrado_dias_ate_d2: r.prazoEfetivo,
        encargo: r.encargo,
        encargo_minimo_aplicado: r.encargo === 50 && ((valor * tc / 100) / 30) * r.prazoEfetivo < 50,
        liquido_cliente: r.valorLiquidoCliente,
        custo_fornecedor: r.custoCedente,
        spread_bruto: r.spreadBruto,
        imposto: f.impostoProvisao,
        spread_liquido: f.spreadLiquido,
      });
    }
    return {
      taxa_cliente_am: tc,
      taxa_fornecedor_am: tf,
      titulos: linhas,
      totais: Object.fromEntries(Object.entries({
        valor: tot.valor, encargo: tot.encargo, liquido_cliente: tot.liquido, custo_fornecedor: tot.custo,
        spread_bruto: tot.spread, imposto: tot.imposto, spread_liquido: tot.spreadLiquido,
      }).map(([k, v]) => [k, n2(v)])),
      regras: 'Encargo = valor × taxa ÷ 30 × dias até o D+2 (mínimo R$ 50). Fornecedor = valor × taxa ÷ 30 × dias corridos. Imposto pelo espelho fiscal da configuração atual.',
    };
  },

  async simular_prorrogacao(e) {
    let valor = Number(e.valor);
    let vencAtual = parseDia(e.vencimento_atual);
    let taxaFornecedor = Number(e.taxa_fornecedor);
    let titulo: any = null;
    if (e.titulo) {
      const ids = await acharTitulo(e.titulo);
      if (!ids.length) return { erro: 'Título não encontrado.' };
      if (ids.length > 1) return { erro: 'Mais de um título com esse número; informe o id.' };
      titulo = await prisma.titulo.findUnique({ where: { id: ids[0] }, include: incluirResumo });
      if (!titulo) return { erro: 'Título não encontrado.' };
      if (titulo.status === 'LIQUIDADO' || titulo.status === 'CANCELADO') return { erro: 'Título liquidado ou cancelado não pode ser prorrogado.' };
      valor = Number(titulo.valor);
      vencAtual = parseDia(titulo.dataVencimento.toISOString());
      if (!(taxaFornecedor > 0)) taxaFornecedor = Number(titulo.taxaFornecedor);
    }
    const novo = parseDia(e.novo_vencimento);
    const tc = Number(e.taxa_cliente);
    if (!Number.isFinite(valor) || valor <= 0 || !vencAtual) return { erro: 'Informe o título ou o valor e o vencimento atual.' };
    if (!novo) return { erro: 'Nova data inválida.' };
    if (!(tc > 0)) return { erro: 'Informe a taxa da prorrogação.' };
    if (differenceInDays(novo, vencAtual) < 1) return { erro: 'A nova data precisa ser depois do vencimento atual.' };
    const r = calcularProrrogacao({
      valor, taxaCliente: tc, taxaFornecedor: Number.isFinite(taxaFornecedor) ? taxaFornecedor : 0,
      vencimentoAnterior: vencAtual, novoVencimento: novo,
    });
    return {
      titulo: titulo ? resumoTitulo(titulo) : null,
      valor: n2(valor),
      vencimento_atual: comSemana(vencAtual),
      novo_vencimento: comSemana(novo),
      d2_anterior: comSemana(calcularDataD2(vencAtual)),
      d2_novo: comSemana(r.dataD2Nova),
      dias_cobrados_cliente: r.diasCliente,
      dias_fornecedor: r.diasFornecedor,
      taxa_cliente_am: tc,
      taxa_fornecedor_am: Number.isFinite(taxaFornecedor) ? taxaFornecedor : 0,
      encargo_prorrogacao: r.encargo,
      custo_fornecedor_prorrogacao: r.custo,
      spread_prorrogacao: r.spread,
      regra: 'Valores originais ficam congelados; cobra-se só a extensão (D+2 anterior → D+2 novo, mínimo R$ 50).',
    };
  },

  async calcular_d2(e) {
    const v = exigirDia(e.data_vencimento, 'data_vencimento');
    const d2 = calcularDataD2(v);
    return { vencimento: comSemana(v), liberacao_d2: comSemana(d2), dias_corridos_ate_d2: differenceInDays(d2, v) };
  },

  async dias_uteis(e) {
    const a = diaISO(exigirDia(e.data_inicio, 'data_inicio'));
    const b = diaISO(exigirDia(e.data_fim, 'data_fim'));
    const corridos = diasEntre(a, b);
    if (Math.abs(corridos) > 3660) return { erro: 'Intervalo grande demais (máximo 10 anos).' };
    const [ini, fim] = corridos >= 0 ? [a, b] : [b, a];
    let uteis = 0;
    const feriados: string[] = [];
    for (let d = somarDias(ini, 1); d <= fim; d = somarDias(d, 1)) {
      const dow = new Date(`${d}T12:00:00Z`).getUTCDay();
      if (ehFeriado(d)) { if (dow !== 0 && dow !== 6) feriados.push(formatarDataBR(inicioDoDiaBR(d))); continue; }
      if (dow !== 0 && dow !== 6) uteis++;
    }
    return { de: formatarDataBR(inicioDoDiaBR(a)), ate: formatarDataBR(inicioDoDiaBR(b)), dias_corridos: corridos, dias_uteis: corridos >= 0 ? uteis : -uteis, feriados_em_dia_de_semana: feriados };
  },

  async enviar_documentos_operacao(e, ctx) {
    const r = String(e.operacao ?? '').trim();
    const so = r.replace(/\D/g, '');
    const numero = /^\d+$/.test(r) ? `OP-${so.padStart(5, '0')}` : r.toUpperCase();
    const op = await prisma.operacao.findFirst({ where: { OR: [{ id: r }, { numero }] }, select: { id: true } });
    if (!op) return { erro: `Operação "${r}" não encontrada.` };
    const pedidos: TipoDocumento[] = Array.isArray(e.documentos) && e.documentos.length
      ? e.documentos.filter((d: string) => (TIPOS_DOCUMENTO as readonly string[]).includes(d))
      : [...TIPOS_DOCUMENTO];
    if (!pedidos.length) return { erro: 'Documento inválido. Use contrato_cliente, contrato_fornecedor ou titulos.' };
    const r2 = await prepararAnexosOperacao(op.id, pedidos);
    if (!r2.anexos.length) return { erro: `Não consegui gerar: ${r2.falhas.join('; ')}` };
    (ctx.anexos ??= []).push(...r2.anexos);
    return {
      operacao: r2.numero,
      gerados: r2.anexos.map(a => `${a.legenda} (${a.nomeArquivo})`),
      ...(r2.falhas.length ? { nao_gerados: r2.falhas } : {}),
      entrega: ctx.canal === 'WHATSAPP'
        ? 'Os PDFs serão enviados nesta conversa do WhatsApp logo depois da sua resposta. Diga que estão sendo enviados (não diga que não consegue).'
        : 'No chat do sistema aparecem como links para baixar logo abaixo da sua resposta.',
    };
  },

  async saldo_conta() {
    const cfg = await lerConfigAsaas();
    if (!cfg) return { erro: 'A conta Asaas ainda não está configurada no sistema.' };
    return { saldo_disponivel: n2(await saldoAsaas(cfg)), ambiente: cfg.sandbox ? 'sandbox (testes)' : 'produção', consultado_em: formatarDataBR(new Date()) };
  },

  async extrato_conta(e) {
    const cfg = await lerConfigAsaas();
    if (!cfg) return { erro: 'A conta Asaas ainda não está configurada no sistema.' };
    const ate = e.ate ? diaISO(exigirDia(e.ate, 'ate')) : hojeBR();
    const de = e.de ? diaISO(exigirDia(e.de, 'de')) : somarDias(ate, -7);
    if (de > ate) return { erro: 'A data inicial é depois da final.' };
    const r = await extratoAsaas(cfg, { de, ate, limit: 100 });
    const lista = r.data ?? [];
    return {
      periodo: `${formatarDataBR(inicioDoDiaBR(de))} a ${formatarDataBR(inicioDoDiaBR(ate))}`,
      lancamentos: lista.map(l => ({
        data: formatarDataBR(new Date(`${l.date.slice(0, 10)}T12:00:00Z`)),
        tipo: TIPO_LANCAMENTO[l.type] ?? l.type,
        descricao: l.description,
        valor: n2(l.value),
        saldo_apos: n2(l.balance),
      })),
      total_entradas: n2(lista.filter(l => l.value > 0).reduce((s, l) => s + l.value, 0)),
      total_saidas: n2(lista.filter(l => l.value < 0).reduce((s, l) => s + l.value, 0)),
      ...(r.hasMore ? { aviso: `Mostrando ${lista.length} de ${r.totalCount}; peça um período menor para ver tudo.` } : {}),
    };
  },

  async calculadora(e) {
    const op = String(e.operacao) as OperacaoCalculadora;
    if (!OPERACOES_CALCULADORA.includes(op)) return { erro: 'Operação desconhecida.' };
    const { operacao, ...p } = e;
    return calcular(op, p);
  },
};

const STATUS_BOLETO: Record<string, string> = {
  PENDING: 'aguardando pagamento', OVERDUE: 'vencido sem pagamento', RECEIVED: 'pago (crédito disponível)',
  CONFIRMED: 'pago (crédito ainda não disponível)', RECEIVED_IN_CASH: 'recebido em dinheiro', REFUNDED: 'estornado',
};
async function situacaoBoleto(id: string) {
  try {
    const cfg = await lerConfigAsaas();
    if (!cfg) return 'Asaas não configurado';
    const c = await consultarCobranca(cfg, id);
    if (c.deleted) return 'cancelado no Asaas';
    return STATUS_BOLETO[c.status] ?? c.status;
  } catch {
    return 'não consegui consultar o Asaas agora';
  }
}

/** Gera (para validar) os PDFs pedidos da operação e devolve os anexos prontos para enviar */
export async function prepararAnexosOperacao(operacaoId: string, tipos: TipoDocumento[] = [...TIPOS_DOCUMENTO]) {
  const op = await prisma.operacao.findUnique({ where: { id: operacaoId }, select: { id: true, numero: true } });
  const anexos: Anexo[] = [], falhas: string[] = [];
  if (!op) return { numero: '', anexos, falhas: ['Operação não encontrada.'] };
  for (const tipo of tipos) {
    try {
      const g = await gerarDocumentoOperacao(op.id, tipo);
      anexos.push({
        operacaoId: op.id, tipo, nomeArquivo: g.nomeArquivo,
        legenda: `${NOME_DOCUMENTO[tipo]} — ${op.numero}`,
        link: `/api/operacoes/${op.id}/documentos/${tipo}`,
      });
    } catch (x) {
      falhas.push(`${NOME_DOCUMENTO[tipo]}: ${x instanceof Error ? x.message : 'erro'}`);
    }
  }
  return { numero: op.numero, anexos, falhas };
}

async function acharPessoa(tipo: 'cliente' | 'fornecedor', texto: string) {
  const t = texto.trim();
  const digitos = t.replace(/\D/g, '');
  const OR: any[] = [{ nome: { contains: t, mode: 'insensitive' } }, { cpfCnpj: { contains: t } }];
  if (digitos.length >= 5) {
    const like = `%${digitos}%`;
    const rows = tipo === 'cliente'
      ? await prisma.$queryRaw<{ id: string }[]>`SELECT id FROM clientes WHERE regexp_replace("cpfCnpj", '[^0-9]', '', 'g') LIKE ${like} LIMIT 10`
      : await prisma.$queryRaw<{ id: string }[]>`SELECT id FROM fornecedores WHERE regexp_replace("cpfCnpj", '[^0-9]', '', 'g') LIKE ${like} LIMIT 10`;
    if (rows.length) OR.push({ id: { in: rows.map(r => r.id) } });
  }
  const sel = { id: true, nome: true };
  const lista = tipo === 'cliente'
    ? await prisma.cliente.findMany({ where: { OR }, select: sel, take: 6, orderBy: { nome: 'asc' } })
    : await prisma.fornecedor.findMany({ where: { OR }, select: sel, take: 6, orderBy: { nome: 'asc' } });
  // Nome exato vence a busca parcial
  const exato = lista.filter(x => x.nome.toLowerCase() === t.toLowerCase());
  return exato.length === 1 ? exato : lista;
}

/** Executa uma ferramenta, registra em MeninaAcao e devolve o texto para o Claude */
export async function executarFerramenta(nome: string, entrada: unknown, ctx: Contexto): Promise<{ texto: string; erro: boolean }> {
  const fn: Executor | undefined =
    NOMES_ESCRITA.has(nome) ? (e, c) => prepararAcao(nome, e, c)
    : NOMES_MEMORIA.has(nome) ? (e, c) => executarMemoria(nome, e, c, c.memorias ?? [])
    : executores[nome];
  let resultado: unknown;
  let sucesso = true;
  if (!fn) {
    resultado = { erro: `Ferramenta desconhecida: ${nome}` };
    sucesso = false;
  } else {
    try {
      resultado = await fn(entrada ?? {}, ctx);
      if (resultado && typeof resultado === 'object' && 'erro' in (resultado as any)) sucesso = false;
    } catch (e) {
      resultado = { erro: e instanceof Error ? e.message : 'Falha ao executar.' };
      sucesso = false;
    }
  }
  try {
    await prisma.meninaAcao.create({
      data: {
        ferramenta: nome,
        solicitante: ctx.solicitante,
        canal: ctx.canal,
        parametros: (entrada ?? {}) as Prisma.InputJsonValue,
        resultado: resumirParaLog(resultado) as Prisma.InputJsonValue,
        sucesso,
      },
    });
  } catch (e) {
    console.error('[menina] falha ao registrar ação', e);
  }
  return { texto: JSON.stringify(resultado), erro: !sucesso };
}

// O log guarda um resumo (listas longas cortadas) para não inchar o banco
function resumirParaLog(v: unknown): unknown {
  const s = JSON.stringify(v ?? null);
  if (s.length <= 4000) return v ?? null;
  return { resumo: s.slice(0, 4000) + '…' };
}

export { dinheiro };
