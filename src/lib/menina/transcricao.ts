/**
 * Transcrição de áudio (o Claude lê texto e imagem, mas não áudio).
 * Provedor plugável: hoje só o Groq (Whisper large v3, camada gratuita). Para trocar, implemente
 * outro Transcritor e registre em PROVEDORES.
 */

export interface Transcritor {
  nome: string;
  transcrever(audio: Buffer, mimetype: string, apiKey: string): Promise<string>;
  testar(apiKey: string): Promise<void>;
}

const EXTENSAO: Record<string, string> = {
  'audio/ogg': 'ogg', 'audio/opus': 'ogg', 'audio/mpeg': 'mp3', 'audio/mp4': 'm4a', 'audio/aac': 'm4a',
  'audio/wav': 'wav', 'audio/webm': 'webm', 'audio/x-m4a': 'm4a',
};

const groq: Transcritor = {
  nome: 'Groq (Whisper large v3 — gratuito)',
  async transcrever(audio, mimetype, apiKey) {
    const tipo = mimetype.split(';')[0].trim() || 'audio/ogg';
    const form = new FormData();
    form.append('file', new Blob([new Uint8Array(audio)], { type: tipo }), `audio.${EXTENSAO[tipo] ?? 'ogg'}`);
    form.append('model', 'whisper-large-v3');
    form.append('language', 'pt');
    form.append('response_format', 'json');
    form.append('temperature', '0');
    const r = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}` },
      body: form,
      signal: AbortSignal.timeout(30_000),
    });
    const d: any = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(r.status === 401 ? 'Chave do Groq recusada.' : r.status === 429 ? 'Limite gratuito do Groq atingido; tente mais tarde.' : `Groq respondeu ${r.status}.`);
    return String(d?.text ?? '').trim();
  },
  async testar(apiKey) {
    const r = await fetch('https://api.groq.com/openai/v1/models', {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(15_000),
    });
    if (!r.ok) throw new Error(r.status === 401 ? 'Chave do Groq recusada.' : `Groq respondeu ${r.status}.`);
  },
};

export const PROVEDORES: Record<string, Transcritor> = { groq };

export function transcritor(provedor: string | null | undefined): Transcritor {
  return PROVEDORES[provedor ?? 'groq'] ?? groq;
}
