/**
 * Cérebro da Menina: Messages API do Claude com laço de ferramentas no nosso servidor.
 * - Prompt de sistema e ferramentas estáveis, com cache de prompt.
 * - Pensamento adaptativo; esforço configurável no painel.
 * - Grava conversa, mensagens e consumo (tokens e custo).
 */
import Anthropic from '@anthropic-ai/sdk';
import { prisma } from '@/lib/prisma';
import { formatarDataExtensoBR } from '@/lib/datas';
import { lerConfig } from './config';
import { FERRAMENTAS_LEITURA, executarFerramenta, prepararAnexosOperacao, type Contexto, type Anexo } from './ferramentas';
import { FERRAMENTAS_ESCRITA, pendenciaAtual, ehSim, ehNao, executarPendencia, cancelarPendencia } from './acoes';
import { PROMPT_SISTEMA_INTERNO } from './prompt';
import { FERRAMENTAS_MEMORIA, memoriasRelevantes, blocoMemoria, atualizarResumo } from './memoria';
import { custoUsd, tabelaPrecos, motorValido, MODELO_PADRAO, ESFORCOS, type Uso } from './precos';

const HISTORICO_MENSAGENS = 20;
const MAX_RODADAS = 8;
const ORCAMENTO_MS = 50_000; // a função da Vercel tem 60 s

export class MeninaIndisponivel extends Error {}

export interface EntradaMenina {
  conversaChave: string;
  canal: 'SISTEMA' | 'WHATSAPP';
  autor: string;
  papel: 'ADMIN' | 'OPERADOR';
  texto: string;
  imagens?: { mediaType: 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif'; base64: string }[];
  tipo?: 'texto' | 'imagem' | 'audio';
  /** Só para testes (botão Testar e autoteste): outro motor/chave e funcionar mesmo com a Menina desligada */
  teste?: { modelo?: string; apiKey?: string };
}

const fmtHora = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit', hour12: false });
const fmtData = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric' });

function cabecalho(e: EntradaMenina) {
  const agora = new Date();
  const semana = formatarDataExtensoBR(agora).split(',')[0];
  const canal = e.canal === 'SISTEMA' ? 'chat do sistema' : 'WhatsApp';
  const papel = e.papel === 'ADMIN' ? 'administrador' : 'operador';
  return `[Hoje: ${semana}, ${fmtData.format(agora)}, ${fmtHora.format(agora)} (Brasília) · Quem fala: ${e.autor} (${papel}) · Canal: ${canal}]`;
}

/** Histórico em texto, alternando user/assistant e começando por user */
function montarHistorico(msgs: { papel: string; autor: string | null; texto: string; tipo: string }[]): Anthropic.MessageParam[] {
  const saida: Anthropic.MessageParam[] = [];
  for (const m of msgs) {
    const role = m.papel === 'assistant' ? 'assistant' : 'user';
    let texto = m.texto;
    if (role === 'user' && m.tipo === 'audio') texto = `(áudio transcrito) ${texto}`;
    if (role === 'user' && m.tipo === 'imagem') texto = `(enviou uma imagem) ${texto}`;
    if (role === 'user' && m.autor) texto = `${m.autor}: ${texto}`;
    const ultimo = saida[saida.length - 1];
    if (ultimo && ultimo.role === role) ultimo.content = `${ultimo.content as string}\n\n${texto}`;
    else saida.push({ role, content: texto });
  }
  while (saida.length && saida[0].role !== 'user') saida.shift();
  return saida;
}

export function clienteAnthropic(apiKey: string) {
  return new Anthropic({ apiKey, timeout: 45_000, maxRetries: 1 });
}

// Ferramentas sem o modo estrito (strict): a API limita o modo estrito (20 ferramentas e 24 parâmetros opcionais)
// e as ferramentas já conferem os dados no servidor. A ordem é estável (cache de prompt).
export function montarFerramentas(): Anthropic.Tool[] {
  const todas = [...FERRAMENTAS_LEITURA, ...FERRAMENTAS_ESCRITA, ...FERRAMENTAS_MEMORIA];
  return todas.map((f, i) => {
    const { strict: _s, ...t } = f;
    return i === todas.length - 1 ? { ...t, cache_control: { type: 'ephemeral' as const } } : t;
  });
}

/** Guarda o erro exato (painel mostra) e avisa o admin no WhatsApp, no máximo 1 vez por hora */
async function registrarErroClaude(modelo: string, status: number | undefined, detalhe: string, e: EntradaMenina) {
  try {
    await prisma.meninaAcao.create({
      data: {
        ferramenta: 'erro_claude', solicitante: e.teste ? 'Teste' : e.autor, canal: e.canal,
        parametros: { modelo, status: status ?? null }, resultado: { erro: detalhe.slice(0, 1000) }, sucesso: false,
      },
    });
    if (e.teste || status === 429) return;
    const hora = new Date().toISOString().slice(0, 13);
    const novo = await prisma.meninaAviso.createMany({ data: [{ chave: `erro_claude:${hora}` }], skipDuplicates: true });
    const admin = novo.count ? await prisma.meninaContato.findFirst({ where: { papel: 'ADMIN', ativo: true } }) : null;
    if (admin) {
      await prisma.meninaComando.create({
        data: { tipo: 'enviar', dados: { para: admin.telefone, texto: `⚠️ A Menina não conseguiu responder (erro ${status ?? '?'} da API do Claude). Veja em Configurações › Menina › Registro de ações e use o botão Testar.` } },
      });
    }
  } catch (x) {
    console.error('[menina] falha ao registrar erro', x);
  }
}

export async function responder(e: EntradaMenina): Promise<{ resposta: string; custoUsd: number; ferramentas: string[]; anexos: Anexo[] }> {
  const config = await lerConfig();
  const apiKey = e.teste?.apiKey || config.anthropicApiKey;
  if (!config.ativa && !e.teste) throw new MeninaIndisponivel('A Menina está desligada. O administrador pode ligá-la em Configurações › Menina.');
  if (!apiKey) throw new MeninaIndisponivel('A chave da API do Claude ainda não foi cadastrada em Configurações › Menina.');

  const modeloPedido = e.teste?.modelo || config.modelo;
  const modelo = motorValido(modeloPedido) ? modeloPedido : MODELO_PADRAO;
  const esforco = (ESFORCOS as readonly string[]).includes(config.esforco) ? config.esforco : 'medium';
  const preco = tabelaPrecos(config.precos)[modelo];

  const conversa = await prisma.meninaConversa.upsert({
    where: { chave: e.conversaChave },
    update: {},
    create: { chave: e.conversaChave, canal: e.canal, titulo: e.autor },
  });
  // Confirmação de ação pendente: decidida pelo código, sem passar pela IA
  const pendencia = await pendenciaAtual(e.conversaChave, e.autor);
  if (pendencia && e.texto && !e.imagens?.length && (ehSim(e.texto) || ehNao(e.texto))) {
    await prisma.meninaMensagem.create({ data: { conversaId: conversa.id, papel: 'user', autor: e.autor, tipo: e.tipo ?? 'texto', texto: e.texto } });
    let resposta: string;
    let anexos: Anexo[] = [];
    if (ehSim(e.texto)) {
      const saida: { operacaoId?: string } = {};
      resposta = await executarPendencia(pendencia, e.canal, saida);
      // Custódia criada: já envia os contratos e os documentos dos títulos para assinatura
      if (saida.operacaoId) {
        const docs = await prepararAnexosOperacao(saida.operacaoId).catch(() => null);
        if (docs?.anexos.length) {
          anexos = docs.anexos;
          resposta += e.canal === 'WHATSAPP'
            ? `\n📄 Enviando os documentos para assinatura: ${docs.anexos.map(a => a.legenda.split(' — ')[0]).join(', ')}.`
            : `\n📄 Documentos para assinatura nos links abaixo.`;
          if (docs.falhas.length) resposta += `\n⚠️ Não gerado: ${docs.falhas.join('; ')}`;
        }
      }
    } else {
      await cancelarPendencia(pendencia.id);
      resposta = pendencia.acao === 'dar_baixa_titulo'
        ? 'Certo, não dei baixa. Quer que eu simule uma prorrogação? Me diga a nova data e a taxa.'
        : 'Cancelado. Nada foi alterado.';
    }
    await prisma.meninaMensagem.create({ data: { conversaId: conversa.id, papel: 'assistant', autor: 'Menina', texto: resposta } });
    await prisma.meninaConversa.update({ where: { id: conversa.id }, data: { atualizadoEm: new Date() } });
    return { resposta, custoUsd: 0, ferramentas: [], anexos };
  }

  const anteriores = await prisma.meninaMensagem.findMany({
    where: { conversaId: conversa.id },
    orderBy: { criadoEm: 'desc' },
    take: HISTORICO_MENSAGENS,
  });
  const historico = montarHistorico(anteriores.reverse());
  // Resumo das mensagens antigas (fora da janela) entra no começo do histórico
  if (conversa.resumo) {
    const notaResumo = `[Resumo da conversa anterior:\n${conversa.resumo}]`;
    if (historico[0]?.role === 'user') historico[0] = { role: 'user', content: `${notaResumo}\n\n${historico[0].content as string}` };
    else historico.unshift({ role: 'user', content: notaResumo }, { role: 'assistant', content: 'Certo.' });
  }
  const memorias = await memoriasRelevantes(e.autor);
  const notaMemoria = blocoMemoria(memorias);

  const textoUsuario = e.texto || (e.imagens?.length ? '(imagem sem legenda)' : '(sem texto)');
  await prisma.meninaMensagem.create({
    data: { conversaId: conversa.id, papel: 'user', autor: e.autor, tipo: e.tipo ?? (e.imagens?.length ? 'imagem' : 'texto'), texto: textoUsuario },
  });

  const conteudoAtual: Anthropic.ContentBlockParam[] = [
    ...(e.imagens ?? []).map(img => ({
      type: 'image' as const,
      source: { type: 'base64' as const, media_type: img.mediaType, data: img.base64 },
    })),
    {
      type: 'text',
      text: `${cabecalho(e)}${notaMemoria ? `\n${notaMemoria}` : ''}${pendencia ? `\n[Aguardando SIM/NÃO de ${e.autor} para: ${pendencia.resumo.split('\n')[0]}]` : ''}\n${e.tipo === 'audio' ? '(áudio transcrito) ' : ''}${textoUsuario}`,
    },
  ];
  // Mantém alternância: se o histórico terminar em user (resposta anterior falhou), junta
  const mensagens: Anthropic.MessageParam[] = [...historico];
  const ultimo = mensagens[mensagens.length - 1];
  if (ultimo?.role === 'user') {
    mensagens[mensagens.length - 1] = { role: 'user', content: [{ type: 'text', text: ultimo.content as string }, ...conteudoAtual] };
  } else {
    mensagens.push({ role: 'user', content: conteudoAtual });
  }

  const ctx: Contexto = { solicitante: e.autor, papel: e.papel, canal: e.canal, conversaChave: e.conversaChave, memorias, anexos: [] };
  const ferramentas = montarFerramentas();
  const client = clienteAnthropic(apiKey);
  const uso: Uso = { entrada: 0, saida: 0, cacheLeitura: 0, cacheEscrita: 0 };
  const usadas: string[] = [];
  const inicio = Date.now();
  let resposta = '';

  try {
    for (let rodada = 0; rodada < MAX_RODADAS; rodada++) {
      const ultimaRodada = rodada === MAX_RODADAS - 1 || Date.now() - inicio > ORCAMENTO_MS;
      const r = await client.messages.create({
        model: modelo as Anthropic.Model,
        max_tokens: 4096,
        system: [{ type: 'text', text: PROMPT_SISTEMA_INTERNO, cache_control: { type: 'ephemeral' } }],
        tools: ferramentas,
        // Na última rodada a Menina responde com o que já tem
        tool_choice: ultimaRodada ? { type: 'none' } : { type: 'auto' },
        thinking: { type: 'adaptive' },
        output_config: { effort: esforco as 'low' | 'medium' | 'high' },
        messages: mensagens,
      });
      uso.entrada += r.usage.input_tokens ?? 0;
      uso.saida += r.usage.output_tokens ?? 0;
      uso.cacheLeitura += r.usage.cache_read_input_tokens ?? 0;
      uso.cacheEscrita += r.usage.cache_creation_input_tokens ?? 0;

      const texto = r.content.filter((b): b is Anthropic.TextBlock => b.type === 'text').map(b => b.text).join('\n').trim();

      if (r.stop_reason === 'refusal') {
        resposta = 'Desculpe, não posso ajudar com isso.';
        break;
      }
      if (r.stop_reason !== 'tool_use') {
        resposta = texto || 'Não consegui montar a resposta. Pode repetir a pergunta?';
        break;
      }

      // Devolve o conteúdo do assistente inteiro (inclui os blocos de pensamento) e os resultados
      mensagens.push({ role: 'assistant', content: r.content });
      const resultados: Anthropic.ToolResultBlockParam[] = [];
      for (const bloco of r.content) {
        if (bloco.type !== 'tool_use') continue;
        usadas.push(bloco.name);
        const { texto: saida, erro } = await executarFerramenta(bloco.name, bloco.input, ctx);
        resultados.push({ type: 'tool_result', tool_use_id: bloco.id, content: saida, ...(erro ? { is_error: true } : {}) });
      }
      mensagens.push({ role: 'user', content: resultados });
    }
  } catch (err) {
    const status = err instanceof Anthropic.APIError ? err.status : undefined;
    const detalhe = err instanceof Error ? err.message : String(err);
    console.error('[menina] erro na API do Claude', status, detalhe);
    await registrarErroClaude(modelo, status, detalhe, e);
    if (e.teste) throw new MeninaIndisponivel(`Erro da API do Claude (${status ?? 'sem status'}): ${detalhe.slice(0, 300)}`);
    if (status === 401) throw new MeninaIndisponivel('A chave da API do Claude foi recusada. Confira em Configurações › Menina.');
    if (status === 429) throw new MeninaIndisponivel('Muitas mensagens em pouco tempo (limite da API). Tente de novo em um minuto.');
    if (status === 400 && /credit|billing|balance/i.test(String((err as Error).message))) {
      throw new MeninaIndisponivel('A conta da API do Claude está sem crédito. Adicione crédito no console da Anthropic.');
    }
    if (status === 400) throw new MeninaIndisponivel('A Menina está com um problema de configuração. O administrador foi avisado.');
    throw new MeninaIndisponivel('Não consegui falar com o Claude agora. Tente de novo em instantes.');
  } finally {
    const custo = custoUsd(uso, preco);
    if (uso.entrada + uso.saida + uso.cacheLeitura + uso.cacheEscrita > 0) {
      await prisma.meninaConsumo.create({
        data: { modelo, entrada: uso.entrada, saida: uso.saida, cacheLeitura: uso.cacheLeitura, cacheEscrita: uso.cacheEscrita, custoUsd: custo, conversaChave: e.conversaChave },
      }).catch(err => console.error('[menina] falha ao registrar consumo', err));
    }
  }

  if (!resposta) resposta = 'Não consegui concluir agora. Pode repetir a pergunta?';
  await prisma.meninaMensagem.create({ data: { conversaId: conversa.id, papel: 'assistant', autor: 'Menina', texto: resposta } });
  await prisma.meninaConversa.update({ where: { id: conversa.id }, data: { atualizadoEm: new Date() } });

  // Conversa longa: atualiza o resumo das mensagens antigas (motor barato), se ainda houver tempo
  if (Date.now() - inicio < 35_000) {
    try {
      const u = await atualizarResumo(client, conversa.id);
      if (u) {
        const precoResumo = tabelaPrecos(config.precos)['claude-haiku-5-5'];
        await prisma.meninaConsumo.create({
          data: { modelo: 'claude-haiku-5-5', entrada: u.entrada, saida: u.saida, custoUsd: custoUsd({ ...u, cacheLeitura: 0, cacheEscrita: 0 }, precoResumo), conversaChave: e.conversaChave },
        });
      }
    } catch (err) {
      console.warn('[menina] resumo não atualizado', err instanceof Error ? err.message : err);
    }
  }
  return { resposta, custoUsd: custoUsd(uso, preco), ferramentas: usadas, anexos: ctx.anexos ?? [] };
}

/**
 * Teste completo (botão Testar): o mesmo pedido de uma conversa real — prompt, todas as ferramentas, pensamento,
 * esforço — com uma pergunta que exige a calculadora. Não deixa rastro de conversa.
 */
export async function testarChave(apiKey: string, modelo: string) {
  const chave = `teste:${Date.now()}`;
  try {
    const r = await responder({
      conversaChave: chave, canal: 'SISTEMA', autor: 'Teste do painel', papel: 'ADMIN',
      texto: 'Teste técnico: use a calculadora e me diga a taxa anual equivalente a 4% ao mês.',
      teste: { modelo, apiKey },
    });
    if (!r.ferramentas.includes('calculadora')) {
      return { ok: false, texto: `O Claude respondeu, mas não usou a calculadora: "${r.resposta.slice(0, 120)}"` };
    }
    return { ok: true, texto: r.resposta.slice(0, 200), custoUsd: r.custoUsd };
  } finally {
    await prisma.meninaConversa.deleteMany({ where: { chave } }).catch(() => {});
  }
}
