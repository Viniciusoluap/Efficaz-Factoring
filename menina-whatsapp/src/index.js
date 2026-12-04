// Serviço "menina-whatsapp": mantém a sessão do WhatsApp Web (Baileys) ligada e repassa as mensagens
// para a Menina no sistema Efficaz. Roda no Railway (precisa ficar ligado o tempo todo).
import http from 'node:http';
import fs from 'node:fs';
import makeWASocket, { DisconnectReason, fetchLatestBaileysVersion, isJidGroup, Browsers, downloadMediaMessage } from 'baileys';
import pino from 'pino';
import QRCode from 'qrcode';
import { enviarStatus, enviarMensagem, pedirLembretes, baixarDocumento } from './ponte.js';
import { useBancoAuthState, limparSessao } from './sessao.js';
import { conteudo, tipoDe, textoDe, meusIds, chamouAMenina, telefoneDoRemetente } from './mensagens.js';

const AUTH_DIR = process.env.AUTH_DIR || './auth';
const PORT = Number(process.env.PORT || 8080);
const log = pino({ level: process.env.LOG_LEVEL || 'warn' });

let sock = null;
let estado = { status: 'iniciando', numero: null, qr: null, codigo: null, erroCodigo: null };
let geracao = 0; // cada conexão nova invalida os eventos da anterior
let authAtual = null;
let grupos = [];
let encerrando = false;

// ─── Status e comandos (a cada 20 s e a cada mudança) ───────────────────────
async function reportar() {
  try {
    const r = await enviarStatus({ ...estado, grupos });
    for (const c of r?.comandos ?? []) await executarComando(c);
  } catch (e) {
    console.warn('[status]', e.message);
  }
}
setInterval(reportar, 20_000);
// Enquanto não conecta, conversa com o sistema mais rápido (QR novo e pedidos do painel chegam em segundos)
setInterval(() => { if (estado.status !== 'conectado') reportar(); }, 4_000);

// Lembretes: a cada 5 min o sistema diz se há algo a avisar (horários configurados no painel)
async function lembretes() {
  if (estado.status !== 'conectado') return;
  try {
    const r = await pedirLembretes();
    for (const e of r?.enviar ?? []) {
      await executarComando({ tipo: 'enviar', dados: e });
      await new Promise(ok => setTimeout(ok, 1500)); // sem rajadas
    }
  } catch (e) {
    console.warn('[lembretes]', e.message);
  }
}
setInterval(lembretes, 5 * 60_000);

async function executarComando(c) {
  try {
    if (c.tipo === 'desconectar') {
      console.log('[comando] desconectar');
      await sock?.logout().catch(() => {});
      await reiniciar(true);
    } else if (c.tipo === 'novo_qr') {
      if (estado.status === 'conectado') return;
      console.log('[comando] novo QR');
      await reiniciar(true);
    } else if (c.tipo === 'codigo_pareamento') {
      if (estado.status === 'conectado') return;
      const numero = String(c.dados?.numero ?? '').replace(/\D/g, '');
      if (numero.length < 12) { estado = { ...estado, codigo: null, erroCodigo: 'Número inválido (use DDI + DDD + número).' }; reportar(); return; }
      if (!sock || sock.authState?.creds?.registered) await reiniciar(true);
      // Espera o socket ficar pronto para parear (o mesmo momento em que o QR aparece)
      for (let i = 0; i < 30 && estado.status !== 'qr'; i++) await new Promise(ok => setTimeout(ok, 500));
      try {
        const cod = await sock.requestPairingCode(numero);
        const formatado = String(cod).replace(/(.{4})(?=.)/, '$1-');
        console.log('[comando] código de pareamento gerado');
        estado = { ...estado, codigo: formatado, erroCodigo: null };
      } catch (e) {
        estado = { ...estado, codigo: null, erroCodigo: `Não consegui gerar o código (${e.message}). Gere um novo QR e tente de novo.` };
      }
      reportar();
    } else if (c.tipo === 'enviar' && estado.status === 'conectado') {
      const para = String(c.dados?.para ?? '');
      const jid = para.includes('@') ? para : `${para.replace(/\D/g, '')}@s.whatsapp.net`;
      await sock.sendMessage(jid, { text: String(c.dados?.texto ?? '') });
    } else if (c.tipo === 'atualizar_grupos') {
      await atualizarGrupos();
    }
  } catch (e) {
    console.warn('[comando]', c.tipo, e.message);
  }
}

async function atualizarGrupos() {
  try {
    const todos = await sock.groupFetchAllParticipating();
    grupos = Object.values(todos).map(g => ({ jid: g.id, nome: g.subject || g.id })).sort((a, b) => a.nome.localeCompare(b.nome));
  } catch (e) {
    console.warn('[grupos]', e.message);
  }
}

// Fotos e áudios vão para o sistema (o áudio é transcrito lá, com a chave guardada no banco)
const MAX_MIDIA = 3 * 1024 * 1024; // a Vercel aceita até ~4,5 MB por pedido (base64 cresce 33%)
async function baixarMidia(msg, m, tipo) {
  const info = tipo === 'imagem' ? m.imageMessage : tipo === 'audio' ? m.audioMessage : null;
  if (!info) return null;
  if (Number(info.fileLength || 0) > MAX_MIDIA) return { erro: 'grande' };
  try {
    const buf = await downloadMediaMessage(msg, 'buffer', {}, { logger: log, reuploadRequest: sock.updateMediaMessage });
    if (buf.length > MAX_MIDIA) return { erro: 'grande' };
    return { mimetype: (info.mimetype || '').split(';')[0] || (tipo === 'imagem' ? 'image/jpeg' : 'audio/ogg'), base64: buf.toString('base64') };
  } catch (e) {
    console.warn('[mídia]', e.message);
    return { erro: 'download' };
  }
}

async function enviarDocumentos(jid, documentos) {
  for (const d of documentos ?? []) {
    try {
      const pdf = await baixarDocumento(d.caminho);
      await sock.sendMessage(jid, { document: pdf, mimetype: 'application/pdf', fileName: d.nomeArquivo, caption: d.legenda });
    } catch (e) {
      console.warn('[documento]', d.nomeArquivo, e.message);
      await sock.sendMessage(jid, { text: `⚠️ Não consegui enviar ${d.nomeArquivo} (${e.message}). Baixe pela tela da operação.` }).catch(() => {});
    }
  }
}

// ─── Mensagens: uma fila por conversa, para responder na ordem ──────────────
const filas = new Map();
function enfileirar(chave, tarefa) {
  const anterior = filas.get(chave) ?? Promise.resolve();
  const proxima = anterior.then(tarefa).catch(e => console.warn('[mensagem]', e.message));
  filas.set(chave, proxima);
  proxima.finally(() => { if (filas.get(chave) === proxima) filas.delete(chave); });
}

async function tratar(msg) {
  const jid = msg.key.remoteJid;
  if (!jid || msg.key.fromMe || jid === 'status@broadcast' || jid.endsWith('@newsletter') || jid.endsWith('@broadcast')) return;
  // Não responde ao acumulado de quando estava desligada (mais de 5 min atrás)
  const quando = Number(msg.messageTimestamp || 0) * 1000;
  if (quando && Date.now() - quando > 5 * 60_000) return;

  const m = conteudo(msg);
  const tipo = tipoDe(m);
  if (!tipo) return; // reação, aviso do sistema etc.

  const grupo = !!isJidGroup(jid);
  const { mencionou, respondeu } = chamouAMenina(m, meusIds(sock));
  const corpo = {
    mensagemId: msg.key.id,
    chatJid: jid,
    grupo,
    grupoNome: grupo ? grupos.find(g => g.jid === jid)?.nome ?? null : null,
    remetente: await telefoneDoRemetente(sock, msg),
    remetenteJid: grupo ? msg.key.participant : jid,
    remetenteNome: msg.pushName || null,
    tipo,
    texto: textoDe(m),
    mencionouMenina: mencionou,
    respondeuMenina: respondeu,
    midia: tipo === 'imagem' || tipo === 'audio' ? await baixarMidia(msg, m, tipo) : null,
  };

  enfileirar(jid, async () => {
    let digitando = false;
    const timer = setTimeout(() => { digitando = true; sock.sendPresenceUpdate('composing', jid).catch(() => {}); }, 1500);
    try {
      const r = await enviarMensagem(corpo);
      if (r?.responder && r.texto) {
        await sock.sendMessage(jid, { text: r.texto }, grupo ? { quoted: msg } : undefined);
      }
      // PDFs (contratos, promissórias…) logo depois do texto, na mesma conversa
      await enviarDocumentos(jid, r?.documentos);
      for (const extra of r?.enviar ?? []) await executarComando({ tipo: 'enviar', dados: extra });
    } finally {
      clearTimeout(timer);
      if (digitando) sock.sendPresenceUpdate('paused', jid).catch(() => {});
    }
  });
}

// ─── Conexão ─────────────────────────────────────────────────────────────────
/** Fecha a conexão atual e abre outra (QR novo). limpar=true apaga a sessão (só quando não está conectado) */
async function reiniciar(limpar) {
  geracao++;
  try { sock?.end?.(undefined); } catch {}
  if (limpar) {
    await authAtual?.descarregar().catch(() => {});
    await limparSessao().catch(e => console.warn('[sessão] não consegui limpar:', e.message));
    fs.rmSync(AUTH_DIR, { recursive: true, force: true });
  }
  estado = { status: 'iniciando', numero: null, qr: null, codigo: null, erroCodigo: null };
  reportar();
  await conectar();
}

async function conectar() {
  if (encerrando) return;
  const minha = ++geracao;
  // Sessão no banco do sistema: deploys e reinícios do Railway não derrubam a conexão
  let auth;
  try {
    auth = await useBancoAuthState(AUTH_DIR);
  } catch (e) {
    console.warn('[sessão]', e.message, '— tentando de novo em 15 s');
    setTimeout(() => { if (minha === geracao) conectar(); }, 15_000);
    return;
  }
  authAtual = auth;
  const { state, saveCreds } = auth;
  const { version } = await fetchLatestBaileysVersion().catch(() => ({ version: undefined }));
  sock = makeWASocket({
    auth: state,
    version,
    logger: log,
    browser: Browsers.ubuntu('Menina Efficaz'),
    markOnlineOnConnect: false,
    syncFullHistory: false,
  });
  sock.ev.on('creds.update', saveCreds);

  sock.ev.on('connection.update', async u => {
    if (minha !== geracao) return; // evento de uma conexão antiga
    if (u.qr) {
      // Mantém o código de pareamento (se pedido) enquanto o QR gira
      estado = { ...estado, status: 'qr', numero: null, qr: await QRCode.toDataURL(u.qr, { margin: 2, width: 420, errorCorrectionLevel: 'L' }) };
      console.log('[conexão] QR novo — escaneie no painel Configurações › Menina');
      reportar();
    }
    if (u.connection === 'open') {
      const numero = sock.user?.id ? `+${sock.user.id.split(':')[0].split('@')[0]}` : null;
      estado = { status: 'conectado', numero, qr: null, codigo: null, erroCodigo: null };
      console.log('[conexão] conectado', numero);
      await atualizarGrupos();
      reportar();
    }
    if (u.connection === 'close') {
      const codigo = u.lastDisconnect?.error?.output?.statusCode;
      const saiu = codigo === DisconnectReason.loggedOut;
      console.log('[conexão] fechada', codigo, saiu ? '(sessão encerrada no celular)' : '');
      estado = { status: 'desconectado', numero: null, qr: null, codigo: null, erroCodigo: null };
      reportar();
      if (saiu) {
        // Sessão encerrada no celular: apaga a sessão salva para gerar QR novo
        await limparSessao().catch(() => {});
        fs.rmSync(AUTH_DIR, { recursive: true, force: true });
      }
      setTimeout(() => { if (minha === geracao) conectar(); }, saiu ? 2000 : 5000);
    }
  });

  sock.ev.on('messages.upsert', ({ messages, type }) => {
    if (type !== 'notify') return;
    for (const msg of messages) tratar(msg).catch(e => console.warn('[mensagem]', e.message));
  });

  sock.ev.on('groups.update', () => atualizarGrupos());
}

// Saúde para o Railway
http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ ok: true, status: estado.status }));
}).listen(PORT, () => console.log(`menina-whatsapp ouvindo na porta ${PORT}`));

process.on('SIGTERM', async () => {
  encerrando = true;
  // Grava o que faltar da sessão antes de o Railway desligar o contêiner
  await authAtual?.descarregar().catch(() => {});
  sock?.end?.(undefined);
  process.exit(0);
});
conectar().catch(e => { console.error(e); process.exit(1); });
