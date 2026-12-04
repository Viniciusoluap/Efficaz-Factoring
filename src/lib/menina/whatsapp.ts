/**
 * Mensagens que chegam do WhatsApp (pela ponte do Railway).
 * - Admin e operadores cadastrados: conversam com a Menina (mesmo cérebro do chat do sistema).
 * - Contatos externos: só a apresentação da empresa, sem IA e sem nenhum dado do sistema.
 * - Grupos acompanhados: a Menina lê tudo (contexto), mas só responde quando chamada por admin/operador.
 */
import { prisma } from '@/lib/prisma';
import { hojeBR } from '@/lib/datas';
import { lerConfig, variantesTelefone, TEXTO_EXTERNO_PADRAO } from './config';
import { responder, MeninaIndisponivel } from './cerebro';
import { transcritor } from './transcricao';

export interface MensagemWhatsApp {
  mensagemId: string;
  chatJid: string;
  grupo: boolean;
  grupoNome?: string | null;
  remetente?: string | null;      // +55…
  remetenteJid?: string | null;
  remetenteNome?: string | null;  // nome do perfil no WhatsApp
  tipo: 'texto' | 'imagem' | 'audio' | 'documento' | 'figurinha' | 'video';
  texto?: string;
  mencionouMenina?: boolean;
  respondeuMenina?: boolean;
  midia?: { mimetype?: string; base64?: string; erro?: string } | null;
}

type Imagem = { mediaType: 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif'; base64: string };
const TIPOS_IMAGEM = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

export interface RespostaPonte {
  responder: boolean;
  texto?: string;
  enviar?: { para: string; texto: string }[];
  /** PDFs para a ponte baixar (com o token) e enviar nesta conversa logo depois do texto */
  documentos?: { caminho: string; nomeArquivo: string; legenda: string }[];
}

const NADA: RespostaPonte = { responder: false };
export const chaveContato = (telefone: string) => `wa:${telefone}`;
const JANELA_EXTERNO_MS = 12 * 60 * 60 * 1000;
export const TEXTO_ATENDENTE = 'Obrigada pela mensagem! Um atendente da nossa equipe vai entrar em contato com você em breve. 😊';

/** O WhatsApp usa *negrito*; o Claude às vezes manda **negrito** e títulos com # */
export function paraWhatsApp(texto: string): string {
  return texto
    .replace(/\*\*([^*\n]+)\*\*/g, '*$1*')
    .replace(/^#{1,6}\s+(.+)$/gm, '*$1*')
    .trim();
}

/** Registra a mensagem uma única vez (a ponte pode reenviar em caso de falha de rede) */
async function primeiraVez(mensagemId: string): Promise<boolean> {
  const r = await prisma.meninaAviso.createMany({ data: [{ chave: `msg:${mensagemId}` }], skipDuplicates: true });
  return r.count === 1;
}

async function acharContato(telefone: string | null | undefined) {
  if (!telefone) return null;
  return prisma.meninaContato.findFirst({ where: { telefone: { in: variantesTelefone(telefone) }, ativo: true } });
}

async function conversaDe(chave: string, titulo: string) {
  return prisma.meninaConversa.upsert({
    where: { chave },
    update: {},
    create: { chave, canal: 'WHATSAPP', titulo },
  });
}

function descreverMidia(m: MensagemWhatsApp): string {
  const legenda = (m.texto ?? '').trim();
  const rotulo: Record<string, string> = {
    imagem: '(enviou uma foto)', audio: '(enviou um áudio)', documento: '(enviou um documento)',
    figurinha: '(enviou uma figurinha)', video: '(enviou um vídeo)',
  };
  return m.tipo === 'texto' ? legenda : `${rotulo[m.tipo] ?? ''} ${legenda}`.trim();
}

export async function receberMensagem(m: MensagemWhatsApp): Promise<RespostaPonte> {
  if (!m?.mensagemId || !m.chatJid) return NADA;
  const config = await lerConfig();
  if (!config.ativa) return NADA;
  if (!(await primeiraVez(m.mensagemId))) return NADA;

  const contato = await acharContato(m.remetente);
  const nome = contato?.nome ?? m.remetenteNome ?? m.remetente ?? 'Contato';

  // Áudio da equipe: transcreve (o Claude não ouve áudio). Contato externo não é transcrito.
  let transcricao: string | null = null;
  let avisoAudio: string | null = null;
  if (m.tipo === 'audio' && contato) {
    if (m.midia?.erro === 'grande') avisoAudio = 'O áudio é grande demais para eu ouvir (máx. 3 MB). Pode mandar um mais curto ou escrever?';
    else if (!m.midia?.base64) avisoAudio = 'Não consegui baixar o áudio. Pode mandar de novo?';
    else if (!config.transcricaoApiKey) avisoAudio = 'Ainda não consigo ouvir áudios: falta cadastrar a chave de transcrição em Configurações › Menina.';
    else {
      try {
        transcricao = await transcritor(config.transcricaoProvedor).transcrever(
          Buffer.from(m.midia.base64, 'base64'), m.midia.mimetype || 'audio/ogg', config.transcricaoApiKey,
        );
      } catch (e) {
        console.error('[menina/transcricao]', e);
        avisoAudio = `Não consegui transcrever o áudio (${e instanceof Error ? e.message : 'erro'}). Pode escrever?`;
      }
    }
  }
  const imagem: Imagem | null =
    m.tipo === 'imagem' && m.midia?.base64 && TIPOS_IMAGEM.includes(String(m.midia.mimetype))
      ? { mediaType: m.midia.mimetype as Imagem['mediaType'], base64: m.midia.base64 }
      : null;
  const legenda = transcricao ?? m.texto ?? '';
  const texto = transcricao !== null ? transcricao : descreverMidia(m);

  // ─── Grupo ───
  if (m.grupo) {
    const grupo = await prisma.meninaGrupo.findUnique({ where: { jid: m.chatJid } });
    if (!grupo?.ativo) return NADA;
    const chamada = m.mencionouMenina || m.respondeuMenina || /\bmenina\b/i.test(legenda);
    if (contato && chamada) {
      if (avisoAudio) return { responder: true, texto: avisoAudio };
      return atenderInterno(m, contato, `wa:${m.chatJid}`, texto, imagem);
    }
    // Só registra para contexto
    if (texto) {
      const conversa = await conversaDe(`wa:${m.chatJid}`, grupo.nome);
      await prisma.meninaMensagem.create({
        data: { conversaId: conversa.id, papel: 'user', autor: contato ? nome : `${nome} (externo)`, tipo: tipoMensagem(m), texto },
      });
    }
    return NADA;
  }

  // ─── Conversa individual com admin/operador ───
  if (contato) {
    if (avisoAudio) return { responder: true, texto: avisoAudio };
    // Conversa individual da equipe é chaveada pelo telefone (o WhatsApp pode trocar o id do chat por LID)
    return atenderInterno(m, contato, chaveContato(contato.telefone), texto, imagem);
  }

  // ─── Contato externo: apresentação da empresa, sem IA e sem dados do sistema ───
  return atenderExterno(m, nome, texto, config.textoExterno ?? TEXTO_EXTERNO_PADRAO);
}

function tipoMensagem(m: MensagemWhatsApp) {
  return m.tipo === 'imagem' ? 'imagem' : m.tipo === 'audio' ? 'audio' : 'texto';
}

async function atenderInterno(
  m: MensagemWhatsApp,
  contato: { nome: string; papel: string; telefone: string },
  chave: string,
  textoRecebido: string,
  imagem: Imagem | null,
): Promise<RespostaPonte> {
  if (m.tipo === 'imagem' && !imagem) {
    return { responder: true, texto: m.midia?.erro === 'grande' ? 'A foto é grande demais (máx. 3 MB). Pode mandar de novo com menos resolução?' : 'Não consegui abrir a foto. Pode mandar de novo?' };
  }
  if (!['texto', 'imagem', 'audio'].includes(m.tipo) && !(m.texto ?? '').trim()) {
    return { responder: true, texto: 'Por enquanto eu leio texto, fotos e áudios. Pode mandar o conteúdo de outro jeito?' };
  }
  let texto = textoRecebido;
  try {
    if (imagem) texto = (m.texto ?? '').trim();
    const r = await responder({
      conversaChave: chave,
      canal: 'WHATSAPP',
      autor: contato.nome,
      papel: contato.papel === 'ADMIN' ? 'ADMIN' : 'OPERADOR',
      texto,
      tipo: tipoMensagem(m),
      imagens: imagem ? [imagem] : [],
    });
    const documentos = r.anexos.map(a => ({
      caminho: `/api/menina/ponte/documento?operacao=${encodeURIComponent(a.operacaoId)}&tipo=${a.tipo}`,
      nomeArquivo: a.nomeArquivo,
      legenda: a.legenda,
    }));
    return { responder: true, texto: paraWhatsApp(r.resposta), ...(documentos.length ? { documentos } : {}) };
  } catch (e) {
    if (e instanceof MeninaIndisponivel) return { responder: true, texto: e.message };
    console.error('[menina/whatsapp]', e);
    return { responder: true, texto: 'Tive um problema para responder agora. Tente de novo em instantes.' };
  }
}

async function atenderExterno(m: MensagemWhatsApp, nome: string, texto: string, apresentacao: string): Promise<RespostaPonte> {
  const conversa = await conversaDe(`wa:${m.chatJid}`, `${nome} (externo)`);
  const desde = new Date(Date.now() - JANELA_EXTERNO_MS);
  const enviadasRecentes = await prisma.meninaMensagem.findMany({
    where: { conversaId: conversa.id, papel: 'assistant', criadoEm: { gte: desde } },
    select: { texto: true },
  });
  await prisma.meninaMensagem.create({
    data: { conversaId: conversa.id, papel: 'user', autor: nome, tipo: tipoMensagem(m), texto: texto || '(mensagem vazia)' },
  });

  let resposta: string | null = null;
  const enviar: RespostaPonte['enviar'] = [];
  if (!enviadasRecentes.length) {
    resposta = apresentacao;
  } else if (!enviadasRecentes.some(x => x.texto === TEXTO_ATENDENTE)) {
    // Insistiu: avisa que um atendente vai falar e avisa o admin (uma vez por dia por contato)
    resposta = TEXTO_ATENDENTE;
    const chaveAviso = `externo:${m.chatJid}:${hojeBR()}`;
    const admin = await prisma.meninaContato.findFirst({ where: { papel: 'ADMIN', ativo: true } });
    if (admin) {
      const nova = await prisma.meninaAviso.createMany({ data: [{ chave: chaveAviso }], skipDuplicates: true });
      if (nova.count) {
        const fone = m.remetente ?? m.remetenteJid ?? m.chatJid;
        enviar.push({
          para: admin.telefone,
          texto: `📩 Contato externo pedindo atendimento no WhatsApp da Menina:\n*${nome}* (${fone})\n"${(texto || '').slice(0, 300)}"`,
        });
      }
    }
  }
  if (!resposta) return NADA; // já respondeu as duas vezes na janela: não insiste

  await prisma.meninaMensagem.create({ data: { conversaId: conversa.id, papel: 'assistant', autor: 'Menina', texto: resposta } });
  await prisma.meninaConversa.update({ where: { id: conversa.id }, data: { atualizadoEm: new Date() } });
  return { responder: true, texto: resposta, enviar };
}
