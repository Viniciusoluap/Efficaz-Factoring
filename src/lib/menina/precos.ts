// Motores (modelos do Claude) disponíveis para a Menina e preço por milhão de tokens (US$).
// Os preços são editáveis no painel; estes são os valores de tabela.

export interface PrecoModelo {
  entrada: number;
  saida: number;
  cacheLeitura: number;
  cacheEscrita: number; // cache de 5 minutos
}

export interface Motor {
  id: string;
  nome: string;
  descricao: string;
  preco: PrecoModelo;
}

export const MOTORES: Motor[] = [
  {
    id: 'claude-opus-5-5',
    nome: 'Claude Opus 5.5',
    descricao: 'Padrão. Muito capaz e com bom custo — recomendado para o dia a dia.',
    preco: { entrada: 4, saida: 20, cacheLeitura: 0.2, cacheEscrita: 5 },
  },
  {
    id: 'claude-sonnet-5-5',
    nome: 'Claude Sonnet 5.5',
    descricao: 'Mais barato que o Opus, bom para perguntas e consultas do dia a dia.',
    preco: { entrada: 2, saida: 10, cacheLeitura: 0.1, cacheEscrita: 2.5 },
  },
  {
    id: 'claude-haiku-5-5',
    nome: 'Claude Haiku 5.5',
    descricao: 'O mais barato e rápido. Bom para respostas simples; menos cuidadoso em casos difíceis.',
    preco: { entrada: 0.1, saida: 0.5, cacheLeitura: 0.01, cacheEscrita: 0.125 },
  },
  {
    id: 'claude-fable-5-2',
    nome: 'Claude Fable 5.2',
    descricao: 'O mais capaz e o mais caro. Para análises difíceis.',
    preco: { entrada: 8, saida: 40, cacheLeitura: 0.2, cacheEscrita: 10 },
  },
];

export const MODELO_PADRAO = 'claude-opus-5-5';
export const ESFORCOS = ['low', 'medium', 'high'] as const;
export type Esforco = typeof ESFORCOS[number];

export function motorValido(id: string): boolean {
  return MOTORES.some(m => m.id === id);
}

/** Tabela de preços efetiva: padrão + o que foi editado no painel */
export function tabelaPrecos(editados?: unknown): Record<string, PrecoModelo> {
  const tabela: Record<string, PrecoModelo> = {};
  const ed = (editados && typeof editados === 'object' ? editados : {}) as Record<string, Partial<PrecoModelo>>;
  for (const m of MOTORES) {
    const e = ed[m.id] ?? {};
    const num = (v: unknown, padrao: number) => {
      const n = Number(v);
      return Number.isFinite(n) && n >= 0 ? n : padrao;
    };
    tabela[m.id] = {
      entrada: num(e.entrada, m.preco.entrada),
      saida: num(e.saida, m.preco.saida),
      cacheLeitura: num(e.cacheLeitura, m.preco.cacheLeitura),
      cacheEscrita: num(e.cacheEscrita, m.preco.cacheEscrita),
    };
  }
  return tabela;
}

export interface Uso {
  entrada: number;
  saida: number;
  cacheLeitura: number;
  cacheEscrita: number;
}

/** Custo em US$ de um uso de tokens com o preço do modelo */
export function custoUsd(uso: Uso, preco: PrecoModelo): number {
  const v =
    (uso.entrada * preco.entrada +
      uso.saida * preco.saida +
      uso.cacheLeitura * preco.cacheLeitura +
      uso.cacheEscrita * preco.cacheEscrita) / 1_000_000;
  return Math.round(v * 1_000_000) / 1_000_000;
}
