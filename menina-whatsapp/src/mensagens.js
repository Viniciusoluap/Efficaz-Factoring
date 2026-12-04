// Extrai o que interessa de uma mensagem do Baileys: texto, tipo, se chamou a Menina etc.
import { isJidGroup, isPnUser, jidNormalizedUser } from 'baileys';

/** Desembrulha mensagens efêmeras / de visualização única */
export function conteudo(msg) {
  let m = msg.message || {};
  for (let i = 0; i < 4; i++) {
    const dentro = m.ephemeralMessage?.message || m.viewOnceMessage?.message || m.viewOnceMessageV2?.message
      || m.documentWithCaptionMessage?.message || m.editedMessage?.message;
    if (!dentro) break;
    m = dentro;
  }
  return m;
}

export function tipoDe(m) {
  if (m.conversation || m.extendedTextMessage) return 'texto';
  if (m.imageMessage) return 'imagem';
  if (m.audioMessage) return 'audio';
  if (m.documentMessage) return 'documento';
  if (m.stickerMessage) return 'figurinha';
  if (m.videoMessage) return 'video';
  return null;
}

export function textoDe(m) {
  return (
    m.conversation ||
    m.extendedTextMessage?.text ||
    m.imageMessage?.caption ||
    m.documentMessage?.caption ||
    m.videoMessage?.caption ||
    ''
  ).trim();
}

function contextInfo(m) {
  return (
    m.extendedTextMessage?.contextInfo || m.imageMessage?.contextInfo || m.audioMessage?.contextInfo ||
    m.documentMessage?.contextInfo || m.videoMessage?.contextInfo || null
  );
}

/** Ids (PN e LID) do número da Menina, sem o sufixo de dispositivo */
export function meusIds(sock) {
  const ids = new Set();
  if (sock.user?.id) ids.add(jidNormalizedUser(sock.user.id));
  if (sock.user?.lid) ids.add(jidNormalizedUser(sock.user.lid));
  return ids;
}

/** A mensagem menciona (@) a Menina ou responde a uma mensagem dela? */
export function chamouAMenina(m, ids) {
  const ctx = contextInfo(m);
  if (!ctx) return { mencionou: false, respondeu: false };
  const mencionou = (ctx.mentionedJid || []).some(j => ids.has(jidNormalizedUser(j)));
  const respondeu = !!ctx.participant && ids.has(jidNormalizedUser(ctx.participant));
  return { mencionou, respondeu };
}

/** Telefone (+55…) de quem mandou, resolvendo LID quando possível */
export async function telefoneDoRemetente(sock, msg) {
  const k = msg.key;
  const grupo = isJidGroup(k.remoteJid);
  const candidatos = grupo
    ? [k.participant, k.participantAlt, k.participantPn]
    : [k.remoteJid, k.remoteJidAlt, k.senderPn];
  for (const c of candidatos) {
    if (c && isPnUser(c)) return `+${jidNormalizedUser(c).split('@')[0]}`;
  }
  const lid = grupo ? k.participant : k.remoteJid;
  if (lid) {
    try {
      const pn = await sock.signalRepository?.lidMapping?.getPNForLID(lid);
      if (pn) return `+${jidNormalizedUser(pn).split('@')[0].split(':')[0]}`;
    } catch {}
  }
  return null;
}
