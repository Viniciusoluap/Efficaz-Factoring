// Chamadas ao sistema Efficaz (Vercel). Toda chamada leva o token da ponte em Authorization: Bearer.

const SISTEMA_URL = (process.env.SISTEMA_URL || '').replace(/\/+$/, '');
const PONTE_TOKEN = process.env.PONTE_TOKEN || '';

if (!SISTEMA_URL || !PONTE_TOKEN) {
  console.error('Defina SISTEMA_URL (ex.: https://grupoefficaz.com.br) e PONTE_TOKEN (gerado em Configurações › Menina).');
  process.exit(1);
}

async function chamar(caminho, corpo, timeoutMs = 70_000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await fetch(`${SISTEMA_URL}${caminho}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${PONTE_TOKEN}` },
      body: JSON.stringify(corpo),
      signal: ctrl.signal,
    });
    const dados = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`${caminho} → ${r.status} ${dados?.error ?? ''}`.trim());
    return dados;
  } finally {
    clearTimeout(t);
  }
}

/** Status da conexão + grupos; a resposta traz comandos pendentes (desconectar, enviar mensagem) */
export function enviarStatus(status) {
  return chamar('/api/menina/ponte/status', status, 20_000);
}

/** Mensagem recebida → o sistema decide se responde e com que texto */
export function enviarMensagem(mensagem) {
  return chamar('/api/menina/whatsapp', mensagem);
}

/** Rotina de lembretes (vencimentos, vencidos e lembretes pontuais); devolve o que enviar */
export function pedirLembretes() {
  return chamar('/api/menina/lembretes', {}, 70_000);
}

/** Baixa do sistema um PDF que a Menina mandou enviar (rota protegida pelo token da ponte) */
export async function baixarDocumento(caminho) {
  if (!String(caminho).startsWith('/api/menina/ponte/documento')) throw new Error('caminho de documento inválido');
  const r = await fetch(`${SISTEMA_URL}${caminho}`, {
    headers: { Authorization: `Bearer ${PONTE_TOKEN}` },
    signal: AbortSignal.timeout(60_000),
  });
  if (!r.ok) {
    const d = await r.json().catch(() => ({}));
    throw new Error(d?.error || `documento → ${r.status}`);
  }
  return Buffer.from(await r.arrayBuffer());
}

/** Sessão do WhatsApp no banco do sistema (ler / gravar / limpar) */
export function chamarSessao(corpo) {
  return chamar('/api/menina/ponte/sessao', corpo, 30_000);
}
