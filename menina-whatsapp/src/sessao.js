// Sessão do WhatsApp (Baileys) guardada no banco do sistema, não no disco do Railway.
// Assim deploys e reinícios não derrubam a conexão. Equivale ao useMultiFileAuthState do Baileys:
// tudo fica num cache em memória, e as gravações vão ao sistema em lote.
import fs from 'node:fs';
import path from 'node:path';
import { BufferJSON, initAuthCreds, proto } from 'baileys';
import { chamarSessao } from './ponte.js';

const PRAZO_LOTE_MS = 800;

/** Lê toda a sessão salva no sistema. Tenta algumas vezes antes de desistir (sistema fora do ar = não pedir QR à toa) */
async function lerTudo() {
  let ultimoErro;
  for (let i = 0; i < 6; i++) {
    try {
      const r = await chamarSessao({ acao: 'ler' });
      return r.valores || {};
    } catch (e) {
      ultimoErro = e;
      await new Promise(ok => setTimeout(ok, 2000 * (i + 1)));
    }
  }
  throw new Error(`não consegui ler a sessão no sistema: ${ultimoErro?.message}`);
}

/** Primeira subida depois da mudança: leva para o banco a sessão que ainda estiver em arquivos (AUTH_DIR) */
function lerPastaAntiga(pasta) {
  try {
    if (!pasta || !fs.existsSync(path.join(pasta, 'creds.json'))) return null;
    const valores = {};
    for (const arq of fs.readdirSync(pasta)) {
      if (!arq.endsWith('.json')) continue;
      const chave = arq === 'creds.json' ? 'creds' : arq.slice(0, -5).replace(/__/g, '/');
      valores[chave] = fs.readFileSync(path.join(pasta, arq), 'utf-8');
    }
    return valores;
  } catch {
    return null;
  }
}

export async function useBancoAuthState(pastaAntiga) {
  let salvos = await lerTudo();
  if (!salvos.creds) {
    const antigos = lerPastaAntiga(pastaAntiga);
    if (antigos?.creds) {
      await chamarSessao({ acao: 'gravar', gravar: antigos, apagar: [] });
      salvos = antigos;
      console.log(`[sessão] ${Object.keys(antigos).length} itens migrados da pasta para o banco`);
    }
  }

  const cache = new Map();
  for (const [k, v] of Object.entries(salvos)) {
    try { cache.set(k, JSON.parse(v, BufferJSON.reviver)); } catch {}
  }
  const creds = cache.get('creds') || initAuthCreds();

  // Gravações em lote
  let pendentesGravar = new Map();
  let pendentesApagar = new Set();
  let timer = null;
  let gravando = Promise.resolve();

  async function enviarLote() {
    timer = null;
    if (!pendentesGravar.size && !pendentesApagar.size) return;
    const gravar = Object.fromEntries(pendentesGravar);
    const apagar = [...pendentesApagar];
    pendentesGravar = new Map();
    pendentesApagar = new Set();
    try {
      await chamarSessao({ acao: 'gravar', gravar, apagar });
    } catch (e) {
      // Devolve para a fila (sem sobrescrever o que chegou depois) e tenta de novo
      for (const [k, v] of Object.entries(gravar)) if (!pendentesGravar.has(k) && !pendentesApagar.has(k)) pendentesGravar.set(k, v);
      for (const k of apagar) if (!pendentesGravar.has(k)) pendentesApagar.add(k);
      console.warn('[sessão] falha ao gravar, tentando de novo:', e.message);
      agendar(5000);
    }
  }
  function agendar(ms = PRAZO_LOTE_MS) {
    if (!timer) timer = setTimeout(() => { gravando = gravando.then(enviarLote); }, ms);
  }
  function gravar(chave, valor) {
    cache.set(chave, valor);
    pendentesApagar.delete(chave);
    pendentesGravar.set(chave, JSON.stringify(valor, BufferJSON.replacer));
    agendar();
  }
  function apagar(chave) {
    cache.delete(chave);
    pendentesGravar.delete(chave);
    pendentesApagar.add(chave);
    agendar();
  }

  return {
    state: {
      creds,
      keys: {
        get: async (type, ids) => {
          const data = {};
          for (const id of ids) {
            let valor = cache.get(`${type}-${id}`) ?? null;
            if (type === 'app-state-sync-key' && valor) valor = proto.Message.AppStateSyncKeyData.fromObject(valor);
            data[id] = valor;
          }
          return data;
        },
        set: async (data) => {
          for (const categoria in data) {
            for (const id in data[categoria]) {
              const valor = data[categoria][id];
              if (valor) gravar(`${categoria}-${id}`, valor); else apagar(`${categoria}-${id}`);
            }
          }
        },
      },
    },
    saveCreds: async () => gravar('creds', creds),
    /** Grava agora o que estiver na fila (antes de desligar) */
    descarregar: async () => {
      if (timer) { clearTimeout(timer); timer = null; }
      gravando = gravando.then(enviarLote);
      await gravando;
    },
  };
}

/** Apaga a sessão no banco (desconectar / QR novo) */
export async function limparSessao() {
  await chamarSessao({ acao: 'limpar' });
}
