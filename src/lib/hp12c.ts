/**
 * Calculadora financeira no estilo HP 12C — usada pela Menina (a IA nunca calcula de cabeça).
 *
 * Convenções (iguais às da HP 12C):
 *  - Taxas em % (ex.: 2 = 2%) no mesmo período de n.
 *  - Fluxo de caixa com sinal: dinheiro que sai é negativo, que entra é positivo.
 *    Ex.: PV = -1000 (aplico), FV = +1268,24 (resgato).
 *  - Pagamentos postecipados (END) por padrão; antecipados (BEGIN) com inicio = true.
 *
 * Cada função devolve { resultado, passos } — o caminho do cálculo para a Menina mostrar.
 */

export interface Resultado {
  resultado: number;
  passos: string[];
  extra?: Record<string, number>;
}

const r2 = (v: number) => Math.round(v * 100) / 100;
const fmt = (v: number, casas = 2) =>
  v.toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas });

function exigirFinito(nome: string, v: number) {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new Error(`Parâmetro inválido: ${nome}.`);
}

// ─── Juros simples e compostos ───────────────────────────────────────────────

export function jurosSimples(capital: number, taxa: number, n: number): Resultado {
  [['capital', capital], ['taxa', taxa], ['n', n]].forEach(([k, v]) => exigirFinito(k as string, v as number));
  const juros = capital * (taxa / 100) * n;
  return {
    resultado: r2(juros),
    extra: { juros: r2(juros), montante: r2(capital + juros) },
    passos: [
      `J = C × i × n = ${fmt(capital)} × ${fmt(taxa, 4)}% × ${fmt(n, 4)}`,
      `J = ${fmt(juros)}`,
      `Montante = C + J = ${fmt(capital + juros)}`,
    ],
  };
}

export function jurosCompostos(capital: number, taxa: number, n: number): Resultado {
  [['capital', capital], ['taxa', taxa], ['n', n]].forEach(([k, v]) => exigirFinito(k as string, v as number));
  const montante = capital * (1 + taxa / 100) ** n;
  return {
    resultado: r2(montante),
    extra: { montante: r2(montante), juros: r2(montante - capital) },
    passos: [
      `M = C × (1 + i)^n = ${fmt(capital)} × (1 + ${fmt(taxa, 4)}%)^${fmt(n, 4)}`,
      `M = ${fmt(montante)}`,
      `Juros = M − C = ${fmt(montante - capital)}`,
    ],
  };
}

// ─── Descontos ───────────────────────────────────────────────────────────────

/** Desconto comercial (por fora): D = N × d × n */
export function descontoComercial(nominal: number, taxa: number, n: number): Resultado {
  [['nominal', nominal], ['taxa', taxa], ['n', n]].forEach(([k, v]) => exigirFinito(k as string, v as number));
  const d = nominal * (taxa / 100) * n;
  return {
    resultado: r2(d),
    extra: { desconto: r2(d), valorAtual: r2(nominal - d) },
    passos: [
      `D = N × d × n = ${fmt(nominal)} × ${fmt(taxa, 4)}% × ${fmt(n, 4)}`,
      `D = ${fmt(d)}`,
      `Valor atual = N − D = ${fmt(nominal - d)}`,
    ],
  };
}

/** Desconto racional simples (por dentro): A = N / (1 + i × n) */
export function descontoRacional(nominal: number, taxa: number, n: number): Resultado {
  [['nominal', nominal], ['taxa', taxa], ['n', n]].forEach(([k, v]) => exigirFinito(k as string, v as number));
  const atual = nominal / (1 + (taxa / 100) * n);
  return {
    resultado: r2(nominal - atual),
    extra: { desconto: r2(nominal - atual), valorAtual: r2(atual) },
    passos: [
      `A = N ÷ (1 + i × n) = ${fmt(nominal)} ÷ (1 + ${fmt(taxa, 4)}% × ${fmt(n, 4)})`,
      `A = ${fmt(atual)}`,
      `D = N − A = ${fmt(nominal - atual)}`,
    ],
  };
}

/** Desconto racional composto: A = N / (1 + i)^n */
export function descontoRacionalComposto(nominal: number, taxa: number, n: number): Resultado {
  [['nominal', nominal], ['taxa', taxa], ['n', n]].forEach(([k, v]) => exigirFinito(k as string, v as number));
  const atual = nominal / (1 + taxa / 100) ** n;
  return {
    resultado: r2(nominal - atual),
    extra: { desconto: r2(nominal - atual), valorAtual: r2(atual) },
    passos: [
      `A = N ÷ (1 + i)^n = ${fmt(nominal)} ÷ (1 + ${fmt(taxa, 4)}%)^${fmt(n, 4)}`,
      `A = ${fmt(atual)}`,
      `D = N − A = ${fmt(nominal - atual)}`,
    ],
  };
}

// ─── TVM (n, i, PV, PMT, FV) ────────────────────────────────────────────────

/**
 * Equação da HP 12C: PV × (1+i)^n + PMT × (1 + i×inicio) × ((1+i)^n − 1)/i + FV = 0
 */
function tvm(n: number, i: number, pv: number, pmt: number, fv: number, inicio: boolean): number {
  if (i === 0) return pv + pmt * n + fv;
  const f = (1 + i) ** n;
  return pv * f + pmt * (1 + i * (inicio ? 1 : 0)) * ((f - 1) / i) + fv;
}

export interface EntradaTVM {
  n?: number;
  i?: number;   // % por período
  pv?: number;
  pmt?: number;
  fv?: number;
  inicio?: boolean;
}

/** Resolve a variável que falta (a única ausente entre n, i, pv, pmt, fv) */
export function resolverTVM(e: EntradaTVM): Resultado {
  const chaves = ['n', 'i', 'pv', 'pmt', 'fv'] as const;
  const faltando = chaves.filter(k => e[k] === undefined || e[k] === null);
  if (faltando.length !== 1) {
    throw new Error('Informe exatamente 4 dos 5 valores (n, i, PV, PMT, FV); o que faltar será calculado.');
  }
  const alvo = faltando[0];
  const inicio = !!e.inicio;
  const n = Number(e.n ?? 0), i = Number(e.i ?? 0) / 100, pv = Number(e.pv ?? 0), pmt = Number(e.pmt ?? 0), fv = Number(e.fv ?? 0);
  chaves.filter(k => k !== alvo).forEach(k => exigirFinito(k, Number(e[k])));
  const modo = inicio ? 'BEGIN (antecipado)' : 'END (postecipado)';
  const passos = [
    `Modo ${modo}. Convenção de sinais: saída negativa, entrada positiva.`,
    `Equação: PV·(1+i)^n + PMT·${inicio ? '(1+i)·' : ''}[(1+i)^n − 1]/i + FV = 0`,
  ];
  let resultado: number;

  if (alvo === 'fv') {
    resultado = -(tvm(n, i, pv, pmt, 0, inicio));
  } else if (alvo === 'pv') {
    if (i === 0) resultado = -(pmt * n + fv);
    else {
      const f = (1 + i) ** n;
      resultado = -(pmt * (1 + i * (inicio ? 1 : 0)) * ((f - 1) / i) + fv) / f;
    }
  } else if (alvo === 'pmt') {
    if (i === 0) resultado = -(pv + fv) / n;
    else {
      const f = (1 + i) ** n;
      resultado = -(pv * f + fv) / ((1 + i * (inicio ? 1 : 0)) * ((f - 1) / i));
    }
  } else if (alvo === 'n') {
    // Resolve n por fórmula fechada; a HP 12C arredonda n para cima
    if (i === 0) {
      if (pmt === 0) throw new Error('Sem taxa e sem PMT não há como calcular n.');
      resultado = -(pv + fv) / pmt;
    } else {
      const a = pmt * (1 + i * (inicio ? 1 : 0)) / i;
      const num = a - fv;
      const den = pv + a;
      if (num / den <= 0) throw new Error('Valores incompatíveis: não existe prazo que satisfaça a equação (confira os sinais).');
      resultado = Math.log(num / den) / Math.log(1 + i);
    }
    const nExato = resultado;
    resultado = Math.ceil(nExato - 1e-9);
    passos.push(`n exato = ${fmt(nExato, 4)} → a HP 12C arredonda para cima: n = ${resultado}`);
    return { resultado, extra: { nExato: Math.round(nExato * 10000) / 10000 }, passos };
  } else {
    // i: Newton-Raphson com bissecção de segurança
    resultado = taxaPorIteracao(x => tvm(n, x, pv, pmt, fv, inicio)) * 100;
    passos.push(`i encontrado por iteração (como a HP 12C): ${fmt(resultado, 6)}% por período`);
    return { resultado: Math.round(resultado * 1e6) / 1e6, passos };
  }

  passos.push(`${alvo.toUpperCase()} = ${fmt(resultado)}`);
  return { resultado: r2(resultado), passos };
}

/** Encontra a raiz de f(i) para i em (-0,99 ; 10) — usado para taxa e TIR */
function taxaPorIteracao(f: (i: number) => number): number {
  // Procura um intervalo com troca de sinal
  const pontos = [-0.99, -0.5, -0.2, 0, 0.0001, 0.005, 0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10];
  let a = NaN, b = NaN;
  for (let k = 0; k < pontos.length - 1; k++) {
    const fa = f(pontos[k]), fb = f(pontos[k + 1]);
    if (Number.isFinite(fa) && Number.isFinite(fb) && fa * fb <= 0) { a = pontos[k]; b = pontos[k + 1]; break; }
  }
  if (Number.isNaN(a)) throw new Error('Não foi possível encontrar a taxa (confira os sinais: entradas positivas e saídas negativas).');
  let fa = f(a);
  for (let it = 0; it < 300; it++) {
    const m = (a + b) / 2;
    const fm = f(m);
    if (Math.abs(fm) < 1e-10 || (b - a) / 2 < 1e-13) return m;
    if (fa * fm < 0) b = m; else { a = m; fa = fm; }
  }
  return (a + b) / 2;
}

// ─── Taxas ───────────────────────────────────────────────────────────────────

/** Taxa equivalente composta: de um período (diasOrigem) para outro (diasDestino). Ex.: mês (30) → ano (360) */
export function taxaEquivalente(taxa: number, diasOrigem: number, diasDestino: number): Resultado {
  [['taxa', taxa], ['diasOrigem', diasOrigem], ['diasDestino', diasDestino]].forEach(([k, v]) => exigirFinito(k as string, v as number));
  if (diasOrigem <= 0 || diasDestino <= 0) throw new Error('Os períodos precisam ser maiores que zero.');
  const eq = ((1 + taxa / 100) ** (diasDestino / diasOrigem) - 1) * 100;
  return {
    resultado: Math.round(eq * 10000) / 10000,
    passos: [
      `i_eq = (1 + i)^(${fmt(diasDestino, 0)}/${fmt(diasOrigem, 0)}) − 1`,
      `i_eq = (1 + ${fmt(taxa, 4)}%)^${fmt(diasDestino / diasOrigem, 6)} − 1 = ${fmt(eq, 4)}%`,
    ],
  };
}

/** Taxa nominal (capitalizada k vezes no período) → efetiva no mesmo período */
export function nominalParaEfetiva(taxaNominal: number, capitalizacoes: number): Resultado {
  exigirFinito('taxaNominal', taxaNominal); exigirFinito('capitalizacoes', capitalizacoes);
  if (capitalizacoes <= 0) throw new Error('Número de capitalizações precisa ser maior que zero.');
  const ef = ((1 + taxaNominal / 100 / capitalizacoes) ** capitalizacoes - 1) * 100;
  return {
    resultado: Math.round(ef * 10000) / 10000,
    passos: [
      `i_ef = (1 + i_nom/k)^k − 1 = (1 + ${fmt(taxaNominal, 4)}%/${capitalizacoes})^${capitalizacoes} − 1`,
      `i_ef = ${fmt(ef, 4)}%`,
    ],
  };
}

/** Taxa efetiva → nominal com k capitalizações no período */
export function efetivaParaNominal(taxaEfetiva: number, capitalizacoes: number): Resultado {
  exigirFinito('taxaEfetiva', taxaEfetiva); exigirFinito('capitalizacoes', capitalizacoes);
  if (capitalizacoes <= 0) throw new Error('Número de capitalizações precisa ser maior que zero.');
  const nom = ((1 + taxaEfetiva / 100) ** (1 / capitalizacoes) - 1) * capitalizacoes * 100;
  return {
    resultado: Math.round(nom * 10000) / 10000,
    passos: [
      `i_nom = k × [(1 + i_ef)^(1/k) − 1] = ${capitalizacoes} × [(1 + ${fmt(taxaEfetiva, 4)}%)^(1/${capitalizacoes}) − 1]`,
      `i_nom = ${fmt(nom, 4)}%`,
    ],
  };
}

// ─── Prazo médio, VPL e TIR ─────────────────────────────────────────────────

/** Prazo médio ponderado pelo valor: Σ(valor × dias) / Σ valor */
export function prazoMedio(itens: { valor: number; dias: number }[]): Resultado {
  if (!itens?.length) throw new Error('Informe ao menos um item (valor e dias).');
  itens.forEach((it, k) => { exigirFinito(`valor ${k + 1}`, it.valor); exigirFinito(`dias ${k + 1}`, it.dias); });
  const soma = itens.reduce((s, it) => s + it.valor, 0);
  if (soma === 0) throw new Error('A soma dos valores é zero.');
  const pond = itens.reduce((s, it) => s + it.valor * it.dias, 0);
  const pm = pond / soma;
  return {
    resultado: r2(pm),
    extra: { somaValores: r2(soma) },
    passos: [
      `Prazo médio = Σ(valor × dias) ÷ Σ valor`,
      `= ${fmt(pond)} ÷ ${fmt(soma)} = ${fmt(pm)} dias`,
    ],
  };
}

/** VPL (NPV): fluxos[0] na data zero (CF0), depois um por período */
export function vpl(taxa: number, fluxos: number[]): Resultado {
  exigirFinito('taxa', taxa);
  if (!fluxos?.length) throw new Error('Informe os fluxos de caixa (CF0, CF1, …).');
  fluxos.forEach((v, k) => exigirFinito(`CF${k}`, v));
  const i = taxa / 100;
  const v = fluxos.reduce((s, cf, t) => s + cf / (1 + i) ** t, 0);
  return {
    resultado: r2(v),
    passos: [
      `VPL = Σ CFt ÷ (1 + i)^t, com i = ${fmt(taxa, 4)}%`,
      `VPL = ${fmt(v)}`,
    ],
  };
}

/** TIR (IRR) por período dos fluxos */
export function tir(fluxos: number[]): Resultado {
  if (!fluxos?.length || fluxos.length < 2) throw new Error('Informe ao menos dois fluxos (CF0 e CF1…).');
  fluxos.forEach((v, k) => exigirFinito(`CF${k}`, v));
  const f = (i: number) => fluxos.reduce((s, cf, t) => s + cf / (1 + i) ** t, 0);
  const taxa = taxaPorIteracao(f) * 100;
  return {
    resultado: Math.round(taxa * 1e6) / 1e6,
    passos: [
      `TIR = taxa que zera Σ CFt ÷ (1 + i)^t (encontrada por iteração, como a HP 12C)`,
      `TIR = ${fmt(taxa, 4)}% por período`,
    ],
  };
}

// ─── Datas ───────────────────────────────────────────────────────────────────

/** Dias corridos entre duas datas AAAA-MM-DD (como ΔDYS da HP 12C) */
export function diasCorridos(inicio: string, fim: string): Resultado {
  const re = /^\d{4}-\d{2}-\d{2}$/;
  if (!re.test(inicio) || !re.test(fim)) throw new Error('Datas no formato AAAA-MM-DD.');
  const a = Date.UTC(+inicio.slice(0, 4), +inicio.slice(5, 7) - 1, +inicio.slice(8, 10));
  const b = Date.UTC(+fim.slice(0, 4), +fim.slice(5, 7) - 1, +fim.slice(8, 10));
  const dias = Math.round((b - a) / 86400000);
  return { resultado: dias, passos: [`De ${inicio} a ${fim}: ${dias} dias corridos`] };
}

/** Soma (ou subtrai) dias corridos a uma data AAAA-MM-DD (como DATE da HP 12C) */
export function somarDiasData(data: string, dias: number): Resultado & { data: string } {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) throw new Error('Data no formato AAAA-MM-DD.');
  exigirFinito('dias', dias);
  const d = new Date(Date.UTC(+data.slice(0, 4), +data.slice(5, 7) - 1, +data.slice(8, 10)) + Math.round(dias) * 86400000);
  const iso = d.toISOString().slice(0, 10);
  const semana = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'][d.getUTCDay()];
  return { resultado: Math.round(dias), data: iso, passos: [`${data} + ${Math.round(dias)} dias = ${iso} (${semana})`] };
}

// ─── Aritmética simples (para a Menina não somar de cabeça) ─────────────────

export function somar(valores: number[]): Resultado {
  if (!valores?.length) throw new Error('Informe os valores.');
  valores.forEach((v, k) => exigirFinito(`valor ${k + 1}`, v));
  const s = valores.reduce((a, b) => a + b, 0);
  return { resultado: r2(s), extra: { media: r2(s / valores.length), quantidade: valores.length }, passos: [`Soma de ${valores.length} valores = ${fmt(s)}`] };
}

export function percentual(valor: number, taxa: number): Resultado {
  exigirFinito('valor', valor); exigirFinito('taxa', taxa);
  const p = valor * taxa / 100;
  return { resultado: r2(p), passos: [`${fmt(taxa, 4)}% de ${fmt(valor)} = ${fmt(p)}`] };
}

export function variacaoPercentual(de: number, para: number): Resultado {
  exigirFinito('de', de); exigirFinito('para', para);
  if (de === 0) throw new Error('O valor inicial não pode ser zero.');
  const v = ((para - de) / de) * 100;
  return { resultado: Math.round(v * 10000) / 10000, passos: [`Δ% = (${fmt(para)} − ${fmt(de)}) ÷ ${fmt(de)} = ${fmt(v, 4)}%`] };
}

// ─── Despacho por nome (ferramenta "calculadora" da Menina) ─────────────────

export const OPERACOES_CALCULADORA = [
  'juros_simples', 'juros_compostos', 'desconto_comercial', 'desconto_racional', 'desconto_racional_composto',
  'tvm', 'taxa_equivalente', 'nominal_para_efetiva', 'efetiva_para_nominal', 'prazo_medio', 'vpl', 'tir',
  'dias_corridos', 'somar_dias', 'somar', 'percentual', 'variacao_percentual',
] as const;
export type OperacaoCalculadora = typeof OPERACOES_CALCULADORA[number];

export function calcular(operacao: OperacaoCalculadora, p: Record<string, any>): Resultado & { data?: string } {
  const num = (k: string) => {
    const v = p[k];
    if (v === undefined || v === null || v === '') throw new Error(`Falta o parâmetro "${k}".`);
    return Number(v);
  };
  const opt = (k: string) => (p[k] === undefined || p[k] === null || p[k] === '' ? undefined : Number(p[k]));
  switch (operacao) {
    case 'juros_simples': return jurosSimples(num('capital'), num('taxa'), num('n'));
    case 'juros_compostos': return jurosCompostos(num('capital'), num('taxa'), num('n'));
    case 'desconto_comercial': return descontoComercial(num('nominal'), num('taxa'), num('n'));
    case 'desconto_racional': return descontoRacional(num('nominal'), num('taxa'), num('n'));
    case 'desconto_racional_composto': return descontoRacionalComposto(num('nominal'), num('taxa'), num('n'));
    case 'tvm': return resolverTVM({ n: opt('n'), i: opt('taxa'), pv: opt('pv'), pmt: opt('pmt'), fv: opt('fv'), inicio: !!p.inicio });
    case 'taxa_equivalente': return taxaEquivalente(num('taxa'), num('dias_origem'), num('dias_destino'));
    case 'nominal_para_efetiva': return nominalParaEfetiva(num('taxa'), num('capitalizacoes'));
    case 'efetiva_para_nominal': return efetivaParaNominal(num('taxa'), num('capitalizacoes'));
    case 'prazo_medio': return prazoMedio((p.itens ?? []).map((it: any) => ({ valor: Number(it.valor), dias: Number(it.dias) })));
    case 'vpl': return vpl(num('taxa'), (p.fluxos ?? []).map(Number));
    case 'tir': return tir((p.fluxos ?? []).map(Number));
    case 'dias_corridos': return diasCorridos(String(p.data_inicio ?? ''), String(p.data_fim ?? ''));
    case 'somar_dias': return somarDiasData(String(p.data_inicio ?? ''), num('dias'));
    case 'somar': return somar((p.valores ?? []).map(Number));
    case 'percentual': return percentual(num('valor'), num('taxa'));
    case 'variacao_percentual': return variacaoPercentual(num('de'), num('para'));
    default: throw new Error(`Operação desconhecida: ${operacao}`);
  }
}
