/**
 * Memória da Menina: fatos duradouros (por pessoa, cliente, fornecedor ou gerais) e resumo de conversas longas.
 * Os fatos entram na mensagem de cada chamada (não no prompt de sistema, para não quebrar o cache).
 */
import type Anthropic from '@anthropic-ai/sdk';
import { prisma } from '@/lib/prisma';
import { formatarDataBR } from '@/lib/datas';
import type { Contexto } from './ferramentas';

const ESCOPOS = ['GERAL', 'PESSOA', 'CLIENTE', 'FORNECEDOR'];
const MAX_NA_MENSAGEM = 60;

const obj = (properties: Record<string, unknown>, required: string[] = []) => ({ type: 'object' as const, properties, required, additionalProperties: false });

export const FERRAMENTAS_MEMORIA: Anthropic.Tool[] = [
  {
    name: 'lembrar',
    description:
      'Guarda um fato duradouro para lembrar nas próximas conversas (ex.: "o cliente X costuma operar a 4%", "o João prefere resumo curto"). Use quando pedirem para lembrar algo ou quando for claramente útil. Não guarde valores que mudam (saldos, status) — esses vêm sempre das ferramentas.',
    input_schema: obj({
      fato: { type: 'string', description: 'O fato, em uma frase curta.' },
      escopo: { type: 'string', enum: ESCOPOS, description: 'PESSOA = sobre quem está falando; CLIENTE/FORNECEDOR = sobre um cadastro; GERAL = da empresa.' },
      sobre: { type: 'string', description: 'Nome do cliente/fornecedor (para CLIENTE/FORNECEDOR).' },
    }, ['fato', 'escopo']),
    strict: true,
  },
  {
    name: 'esquecer',
    description: 'Apaga um fato guardado na memória, pelo número (#) mostrado na lista de memória da mensagem.',
    input_schema: obj({ numero: { type: 'integer', description: 'Número do item na lista de memória.' } }, ['numero']),
    strict: true,
  },
];
export const NOMES_MEMORIA = new Set(FERRAMENTAS_MEMORIA.map(f => f.name));

/** Fatos relevantes para quem está falando: gerais, desta pessoa e de clientes/fornecedores */
export async function memoriasRelevantes(autor: string) {
  const lista = await prisma.meninaMemoria.findMany({
    where: { OR: [{ escopo: { in: ['GERAL', 'CLIENTE', 'FORNECEDOR'] } }, { escopo: 'PESSOA', chave: autor }] },
    orderBy: { criadoEm: 'desc' },
    take: MAX_NA_MENSAGEM,
  });
  return lista.reverse();
}

/** Bloco de memória para a mensagem. A numeração (#) é a que a ferramenta "esquecer" usa. */
export function blocoMemoria(lista: { id: string; escopo: string; chave: string | null; fato: string }[]) {
  if (!lista.length) return '';
  const linhas = lista.map((m, i) => {
    const sobre = m.escopo === 'PESSOA' ? 'sobre você' : m.escopo === 'GERAL' ? 'geral' : `${m.escopo.toLowerCase()} ${m.chave ?? ''}`.trim();
    return `#${i + 1} (${sobre}) ${m.fato}`;
  });
  return `[Memória — fatos guardados antes; use se forem úteis:\n${linhas.join('\n')}]`;
}

export async function executarMemoria(nome: string, e: any, ctx: Contexto, lista: { id: string }[]): Promise<unknown> {
  if (nome === 'lembrar') {
    const fato = String(e.fato ?? '').trim().slice(0, 500);
    const escopo = ESCOPOS.includes(e.escopo) ? e.escopo : 'GERAL';
    if (!fato) return { erro: 'Fato vazio.' };
    const chave = escopo === 'PESSOA' ? ctx.solicitante : escopo === 'GERAL' ? null : String(e.sobre ?? '').trim() || null;
    const total = await prisma.meninaMemoria.count();
    if (total >= 500) return { erro: 'A memória está cheia (500 itens). Peça ao administrador para apagar itens antigos no painel.' };
    const m = await prisma.meninaMemoria.create({ data: { escopo, chave, fato, origem: `${ctx.solicitante} · ${ctx.canal === 'SISTEMA' ? 'sistema' : 'WhatsApp'}` } });
    return { ok: true, guardado: fato, id: m.id };
  }
  if (nome === 'esquecer') {
    const n = Number(e.numero);
    const alvo = Number.isInteger(n) && n >= 1 ? lista[n - 1] : undefined;
    if (!alvo) return { erro: 'Número fora da lista de memória.' };
    await prisma.meninaMemoria.delete({ where: { id: alvo.id } }).catch(() => {});
    return { ok: true, apagado: n };
  }
  return { erro: 'Ferramenta de memória desconhecida.' };
}

// ─── Resumo de conversas longas ─────────────────────────────────────────────

const JANELA = 20;          // mensagens recentes que vão inteiras
const RESUMIR_A_PARTIR = 30; // mensagens fora do resumo e fora da janela que disparam um novo resumo
const MODELO_RESUMO = 'claude-haiku-5-5';

/**
 * Se a conversa cresceu, resume as mensagens antigas (fora das últimas 20) num texto curto.
 * Roda depois da resposta; falha silenciosamente (o resumo é só um apoio de contexto).
 */
export async function atualizarResumo(client: Anthropic, conversaId: string): Promise<{ entrada: number; saida: number } | null> {
  const conversa = await prisma.meninaConversa.findUnique({ where: { id: conversaId }, select: { resumo: true, resumoAte: true } });
  if (!conversa) return null;
  const recentes = await prisma.meninaMensagem.findMany({
    where: { conversaId },
    orderBy: { criadoEm: 'desc' },
    take: JANELA,
    select: { criadoEm: true },
  });
  if (recentes.length < JANELA) return null;
  const limite = recentes[recentes.length - 1].criadoEm; // início da janela
  const antigas = await prisma.meninaMensagem.findMany({
    where: { conversaId, criadoEm: { lt: limite, ...(conversa.resumoAte ? { gt: conversa.resumoAte } : {}) } },
    orderBy: { criadoEm: 'asc' },
    take: 200,
  });
  if (antigas.length < RESUMIR_A_PARTIR) return null;

  const transcricao = antigas
    .map(m => `${formatarDataBR(m.criadoEm)} ${m.papel === 'assistant' ? 'Menina' : m.autor ?? 'Usuário'}: ${m.texto.slice(0, 800)}`)
    .join('\n');
  const r = await client.messages.create({
    model: MODELO_RESUMO,
    max_tokens: 1200,
    output_config: { effort: 'low' },
    messages: [{
      role: 'user',
      content:
        `Atualize o resumo de uma conversa interna da Efficaz Factoring com a assistente Menina. ` +
        `Guarde só o que ajuda a continuar a conversa: pedidos em aberto, decisões, combinados, preferências e nomes/títulos citados. ` +
        `Não guarde saldos ou status como fatos atuais (mudam). Máximo de 15 linhas, em português.\n\n` +
        `Resumo anterior:\n${conversa.resumo || '(nenhum)'}\n\nMensagens novas:\n${transcricao}`,
    }],
  });
  const texto = r.content.filter((b): b is Anthropic.TextBlock => b.type === 'text').map(b => b.text).join('\n').trim();
  if (texto) {
    await prisma.meninaConversa.update({
      where: { id: conversaId },
      data: { resumo: texto.slice(0, 4000), resumoAte: antigas[antigas.length - 1].criadoEm },
    });
  }
  return {
    entrada: (r.usage.input_tokens ?? 0) + (r.usage.cache_creation_input_tokens ?? 0) + (r.usage.cache_read_input_tokens ?? 0),
    saida: r.usage.output_tokens ?? 0,
  };
}
