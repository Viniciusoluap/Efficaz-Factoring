/**
 * Motor de Cálculo Financeiro — Efficaz Factoring
 *
 * Fórmulas:
 * Encargo = ((Valor × TaxaCliente) ÷ 30) × PrazoEfetivo (D+2 — benefício da empresa)
 * Se Encargo < 50, usar 50
 * ValorLiquidoCliente = Valor - Encargo
 * CustoCedente = ((Valor × TaxaFornecedor) ÷ 30) × Prazo (dias corridos — sem D+2)
 * SpreadBruto = Encargo - CustoCedente
 *
 * Regra D+2 (compensação bancária):
 * Após o vencimento, o recurso leva 2 "dias úteis bancários" para
 * ficar disponível. Sábado é válido como D+2 (destino final) mas não
 * como D+1 (passo intermediário). Domingo e feriado nunca contam.
 * Ex.: quinta → D+1=sex, D+2=sáb  |  sexta → D+1=seg, D+2=ter
 *
 * REGRA DE NEGÓCIO:
 * O benefício D+2 é exclusivo da empresa (Efficaz). O fornecedor paga
 * sobre o prazo corrido (emissão → vencimento), sem acréscimo do D+2.
 */

import { differenceInDays, addDays } from 'date-fns';
import { ehFeriado } from './datas';

// Padrões fiscais únicos do sistema (usados quando a configuração não tem valor)
export const TAXA_MINIMA_PADRAO = 0.5;
export const ALIQUOTA_PADRAO = 38.63;

export interface EntradaCalculo {
  valor: number;
  taxaCliente: number;       // % ao mês (ex: 3.5)
  taxaFornecedor: number;    // % ao mês (ex: 1.8)
  dataEmissao: Date;
  dataVencimento: Date;
}

export interface ResultadoCalculo {
  prazo: number;          // dias originais: emissão → vencimento (face do título)
  prazoEfetivo: number;   // dias usados no cálculo: emissão → D+2
  dataD2: Date;           // data de liberação D+2
  encargo: number;
  valorLiquidoCliente: number;
  custoCedente: number;
  spreadBruto: number;
  taxaClienteAoAno: number;
  taxaFornecedorAoAno: number;
  spreadPercentual: number;
}

export interface ResultadoFiscal {
  taxaEspelho: number;
  baseEspelho: number;
  lucroEspelho: number;
  impostoProvisao: number;
  spreadLiquido: number;
  aliquotaEfetiva: number;
}

/**
 * Calcula a data de liberação D+2 a partir de uma data de vencimento.
 *
 * Regra:
 *  - D+1 (passo intermediário) precisa ser dia útil: não conta sábado, domingo nem feriado.
 *  - D+2 (destino final) pode cair no sábado, mas nunca em domingo ou feriado.
 *  - Feriados: nacionais bancários (fixos + Carnaval, Sexta-feira Santa e Corpus Christi).
 *
 * Exemplos:
 *  - Quinta  → D+1=sex, D+2=sáb  → libera sábado
 *  - Sexta   → D+1=seg, D+2=ter  → libera terça (pula sáb e dom)
 *  - Sábado  → D+1=seg, D+2=ter  → libera terça
 *  - Domingo → D+1=seg, D+2=ter  → libera terça
 *  - Quinta 24/12 → 25 feriado, sáb/dom não contam → D+1=seg 28, D+2=ter 29
 */
export function calcularDataD2(dataVencimento: Date): Date {
  let count = 0;
  let current = new Date(dataVencimento);

  while (count < 2) {
    current = addDays(current, 1);
    const dow = current.getDay(); // 0=Dom, 1=Seg … 5=Sex, 6=Sáb
    // Mesmo referencial do getDay(): o dia do calendário local da data
    const dia = `${current.getFullYear()}-${String(current.getMonth() + 1).padStart(2, '0')}-${String(current.getDate()).padStart(2, '0')}`;

    if (dow === 0) continue;             // domingo: sempre pula
    if (ehFeriado(dia)) continue;        // feriado bancário: sempre pula
    if (dow === 6 && count === 0) continue;   // sábado como D+1: pula

    count++;
  }

  return current;
}

export function calcularOperacao(entrada: EntradaCalculo): ResultadoCalculo {
  const { valor, taxaCliente, taxaFornecedor, dataEmissao, dataVencimento } = entrada;

  const prazo = differenceInDays(dataVencimento, dataEmissao);
  if (prazo <= 0) throw new Error('Data de vencimento deve ser posterior à data de emissão.');

  // Data e prazo efetivos considerando D+2
  const dataD2 = calcularDataD2(dataVencimento);
  const prazoEfetivo = differenceInDays(dataD2, dataEmissao);

  // Taxas em decimal
  const tcDecimal = taxaCliente / 100;
  const tfDecimal = taxaFornecedor / 100;

  // Encargo calculado sobre prazoEfetivo (D+2 — benefício da empresa)
  let encargo = ((valor * tcDecimal) / 30) * prazoEfetivo;
  if (encargo < 50) encargo = 50;

  const valorLiquidoCliente = valor - encargo;
  // CustoCedente usa prazo corrido (sem D+2 — o fornecedor não tem esse benefício)
  const custoCedente = ((valor * tfDecimal) / 30) * prazo;
  const spreadBruto = encargo - custoCedente;

  // Taxas ao ano (base 360)
  const taxaClienteAoAno = ((1 + tcDecimal) ** 12 - 1) * 100;
  const taxaFornecedorAoAno = ((1 + tfDecimal) ** 12 - 1) * 100;

  const spreadPercentual = valor > 0 ? (spreadBruto / valor) * 100 : 0;

  return {
    prazo,
    prazoEfetivo,
    dataD2,
    encargo: arredondar(encargo),
    valorLiquidoCliente: arredondar(valorLiquidoCliente),
    custoCedente: arredondar(custoCedente),
    spreadBruto: arredondar(spreadBruto),
    taxaClienteAoAno: arredondar(taxaClienteAoAno),
    taxaFornecedorAoAno: arredondar(taxaFornecedorAoAno),
    spreadPercentual: arredondar(spreadPercentual),
  };
}

/**
 * Motor Fiscal — Lucro Presumido
 * Usa o prazoEfetivo (D+2) para calcular o espelho fiscal.
 */
export function calcularFiscal(
  resultado: ResultadoCalculo,
  valor: number,
  prazoEfetivo: number,
  taxaMinima: number = TAXA_MINIMA_PADRAO,
  aliquotaImposto: number = ALIQUOTA_PADRAO
): ResultadoFiscal {
  const txEspelhoDecimal = taxaMinima / 100;
  const baseEspelho = ((valor * txEspelhoDecimal) / 30) * prazoEfetivo;
  const lucroEspelho = resultado.spreadBruto - baseEspelho;

  const impostoCalc = baseEspelho > 0
    ? arredondar((baseEspelho * aliquotaImposto) / 100)
    : 0;
  // Imposto nunca pode exceder o spread — evita spread líquido negativo
  const impostoProvisao = Math.min(impostoCalc, Math.max(0, resultado.spreadBruto));

  const spreadLiquido = arredondar(resultado.spreadBruto - impostoProvisao);
  const aliquotaEfetiva = resultado.spreadBruto > 0
    ? arredondar((impostoProvisao / resultado.spreadBruto) * 100)
    : 0;

  return {
    taxaEspelho: taxaMinima,
    baseEspelho: arredondar(baseEspelho),
    lucroEspelho: arredondar(lucroEspelho),
    impostoProvisao,
    spreadLiquido,
    aliquotaEfetiva,
  };
}

/**
 * Imposto de um título já gravado, recalculado com a configuração atual
 * (regra do dono: mudança de alíquota vale também para títulos antigos).
 * Mesma fórmula de calcularFiscal: base espelho sobre o prazo com D+2, com teto no spread bruto.
 */
export function impostoDoTitulo(
  t: { valor: unknown; spreadBruto: unknown; dataEmissao: Date | string; dataVencimento: Date | string },
  config?: { taxaMinimaFiscal?: unknown; aliquotaImposto?: unknown } | null,
): { baseEspelho: number; imposto: number; spreadLiquido: number } {
  const taxaMinima = Number(config?.taxaMinimaFiscal ?? TAXA_MINIMA_PADRAO);
  const aliquota = Number(config?.aliquotaImposto ?? ALIQUOTA_PADRAO);
  const valor = Number(t.valor) || 0;
  const spreadBruto = Number(t.spreadBruto) || 0;
  let prazoEfetivo = 0;
  try {
    const d2 = calcularDataD2(new Date(t.dataVencimento));
    prazoEfetivo = Math.max(0, differenceInDays(d2, new Date(t.dataEmissao)));
  } catch {}
  const baseEspelho = ((valor * (taxaMinima / 100)) / 30) * prazoEfetivo;
  const imposto = Math.min(arredondar((baseEspelho * aliquota) / 100), Math.max(0, spreadBruto));
  return {
    baseEspelho: arredondar(baseEspelho),
    imposto: arredondar(imposto),
    spreadLiquido: arredondar(spreadBruto - imposto),
  };
}

/**
 * Prorrogação: o encargo e o líquido originais ficam congelados. Cobra-se só a extensão,
 * com a taxa nova, do D+2 do vencimento anterior até o D+2 da nova data (mínimo R$ 50).
 * O custo do fornecedor da extensão usa dias corridos (venc. anterior → nova data), sem D+2.
 */
export function calcularProrrogacao(entrada: {
  valor: number;
  taxaCliente: number;
  taxaFornecedor: number;
  vencimentoAnterior: Date;
  novoVencimento: Date;
}) {
  const { valor, taxaCliente, taxaFornecedor, vencimentoAnterior, novoVencimento } = entrada;
  const d2Anterior = calcularDataD2(vencimentoAnterior);
  const d2Novo = calcularDataD2(novoVencimento);
  const diasCliente = Math.max(0, differenceInDays(d2Novo, d2Anterior));
  const diasFornecedor = Math.max(0, differenceInDays(novoVencimento, vencimentoAnterior));
  let encargo = ((valor * (taxaCliente / 100)) / 30) * diasCliente;
  if (encargo < 50) encargo = 50;
  const custo = ((valor * (taxaFornecedor / 100)) / 30) * diasFornecedor;
  return {
    diasCliente,
    diasFornecedor,
    dataD2Nova: d2Novo,
    encargo: arredondar(encargo),
    custo: arredondar(custo),
    spread: arredondar(encargo - custo),
  };
}

// Limites de sanidade para as taxas (% ao mês), contra erro de digitação (ex.: 40 em vez de 4,0)
export const TAXA_MAXIMA_MES = 30;

/** Valida as taxas da operação; devolve a mensagem de erro ou null */
export function validarTaxas(taxaCliente: number, taxaFornecedor: number): string | null {
  if (!Number.isFinite(taxaCliente) || taxaCliente <= 0 || taxaCliente > TAXA_MAXIMA_MES) {
    return `A taxa do cliente precisa estar entre 0 e ${TAXA_MAXIMA_MES}% ao mês.`;
  }
  if (!Number.isFinite(taxaFornecedor) || taxaFornecedor < 0 || taxaFornecedor > TAXA_MAXIMA_MES) {
    return `A taxa do fornecedor precisa estar entre 0 e ${TAXA_MAXIMA_MES}% ao mês.`;
  }
  return null;
}

export function arredondar(valor: number, casas = 2): number {
  return Math.round(valor * 10 ** casas) / 10 ** casas;
}

export function formatarMoeda(valor: number): string {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  }).format(valor);
}

export function formatarPorcentagem(valor: number, casas = 2): string {
  return `${valor.toFixed(casas)}%`;
}


export function formatarCpfCnpj(value: string): string {
  const d = value.replace(/\D/g, '');
  if (d.length === 14) return d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
  if (d.length === 11) return d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4');
  return value;
}
