'use client';

import { useEffect, useRef, useState } from 'react';
import { useSession } from 'next-auth/react';
import Link from 'next/link';
import { Sparkles, X, Send, ImagePlus, RotateCcw, Loader2 } from 'lucide-react';

interface Msg { id: string; papel: 'user' | 'assistant'; texto: string; tipo?: string; erro?: boolean; imagem?: string; anexos?: { nome: string; link: string }[] }

// Reduz a foto para o tamanho que o Claude aproveita (lado ≤ 1568 px), em JPEG
async function prepararImagem(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((ok, erro) => {
      const i = new Image();
      i.onload = () => ok(i);
      i.onerror = () => erro(new Error('Não foi possível abrir a imagem.'));
      i.src = url;
    });
    const escala = Math.min(1, 1568 / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * escala);
    c.height = Math.round(img.naturalHeight * escala);
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.82);
  } finally {
    URL.revokeObjectURL(url);
  }
}

// Negrito simples (*texto* ou **texto**) sem HTML
function Texto({ texto }: { texto: string }) {
  const partes = texto.split(/(\*\*[^*\n]+\*\*|\*[^*\n]+\*)/g);
  return (
    <>
      {partes.map((p, i) =>
        /^\*\*[^*]+\*\*$/.test(p) ? <strong key={i}>{p.slice(2, -2)}</strong>
        : /^\*[^*]+\*$/.test(p) ? <strong key={i}>{p.slice(1, -1)}</strong>
        : <span key={i}>{p}</span>,
      )}
    </>
  );
}

const SUGESTOES = [
  'O que vence hoje e o que está vencido?',
  'Simule um cheque de R$ 10.000 com vencimento em 30 dias a 4% (fornecedor 2%).',
  'Qual a taxa anual equivalente a 4% ao mês?',
];

export default function MeninaChat() {
  const { data: session } = useSession();
  const perfil = (session?.user as any)?.perfil;
  const [aberto, setAberto] = useState(false);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [estado, setEstado] = useState<{ ativa: boolean; configurada: boolean } | null>(null);
  const [texto, setTexto] = useState('');
  const [imagem, setImagem] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const fimRef = useRef<HTMLDivElement>(null);
  const arquivoRef = useRef<HTMLInputElement>(null);

  const interno = perfil === 'ADMIN' || perfil === 'OPERADOR';

  useEffect(() => {
    if (!aberto || estado) return;
    fetch('/api/menina/chat')
      .then(r => (r.ok ? r.json() : Promise.reject()))
      .then(d => { setEstado({ ativa: d.ativa, configurada: d.configurada }); setMsgs(d.mensagens); })
      .catch(() => setEstado({ ativa: false, configurada: false }));
  }, [aberto, estado]);

  useEffect(() => { fimRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [msgs, enviando, aberto]);

  if (!interno) return null;

  const enviar = async (conteudo?: string) => {
    const t = (conteudo ?? texto).trim();
    if ((!t && !imagem) || enviando) return;
    const img = imagem;
    setMsgs(m => [...m, { id: `u${Date.now()}`, papel: 'user', texto: t || '(imagem)', imagem: img ?? undefined }]);
    setTexto(''); setImagem(null); setEnviando(true);
    try {
      const r = await fetch('/api/menina/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ texto: t, imagens: img ? [img] : [] }),
      });
      const d = await r.json().catch(() => ({}));
      if (r.status === 401) { window.location.href = '/login'; return; }
      if (!r.ok) throw new Error(d?.error || `Erro ${r.status}`);
      setMsgs(m => [...m, { id: `a${Date.now()}`, papel: 'assistant', texto: d.resposta, anexos: d.anexos }]);
    } catch (e) {
      setMsgs(m => [...m, { id: `e${Date.now()}`, papel: 'assistant', texto: e instanceof Error ? e.message : 'Erro de rede.', erro: true }]);
    } finally {
      setEnviando(false);
    }
  };

  const novaConversa = async () => {
    if (!confirm('Começar uma conversa nova? O histórico deste chat será apagado.')) return;
    await fetch('/api/menina/chat', { method: 'DELETE' });
    setMsgs([]);
  };

  const escolherImagem = async (f: File | undefined) => {
    if (!f) return;
    try { setImagem(await prepararImagem(f)); } catch (e) { alert(e instanceof Error ? e.message : 'Imagem inválida.'); }
  };

  const indisponivel = estado && (!estado.ativa || !estado.configurada);

  return (
    <>
      {!aberto && (
        <button
          onClick={() => setAberto(true)}
          className="fixed z-40 right-4 bottom-[calc(1rem+env(safe-area-inset-bottom))] md:right-6 md:bottom-6 flex items-center gap-2 pl-3 pr-4 py-3 rounded-full shadow-lg bg-gradient-to-br from-blue-600 to-indigo-700 text-white text-sm font-semibold hover:shadow-xl active:scale-95 transition-all"
          aria-label="Abrir a Menina"
        >
          <Sparkles className="w-5 h-5" /> Menina
        </button>
      )}

      {aberto && (
        <div className="fixed z-50 inset-0 md:inset-auto md:right-6 md:bottom-6 md:w-[400px] md:h-[600px] md:max-h-[calc(100vh-3rem)] flex flex-col bg-white md:rounded-2xl md:border md:border-gray-200 shadow-2xl">
          <div className="flex items-center justify-between px-4 py-3 border-b border-gray-100 pt-[calc(0.75rem+env(safe-area-inset-top))] md:pt-3">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-full bg-gradient-to-br from-blue-600 to-indigo-700 flex items-center justify-center">
                <Sparkles className="w-4 h-4 text-white" />
              </div>
              <div>
                <p className="text-sm font-semibold text-gray-800 leading-tight">Menina</p>
                <p className="text-[11px] text-gray-400 leading-tight">Assistente da Efficaz · consultas, simulações e ações com SIM</p>
              </div>
            </div>
            <div className="flex items-center gap-1">
              {msgs.length > 0 && (
                <button onClick={novaConversa} className="p-2 rounded-lg text-gray-400 hover:text-gray-600 hover:bg-gray-50" title="Nova conversa">
                  <RotateCcw className="w-4 h-4" />
                </button>
              )}
              <button onClick={() => setAberto(false)} className="p-2 rounded-lg text-gray-400 hover:text-gray-600 hover:bg-gray-50" aria-label="Fechar">
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3 bg-gray-50/60">
            {!estado && <div className="flex justify-center py-10"><Loader2 className="w-5 h-5 text-gray-300 animate-spin" /></div>}

            {indisponivel && (
              <div className="bg-amber-50 border border-amber-200 text-amber-800 text-sm rounded-xl p-3">
                {!estado!.configurada ? 'A chave da API do Claude ainda não foi cadastrada.' : 'A Menina está desligada.'}{' '}
                {perfil === 'ADMIN'
                  ? <Link href="/sistema/configuracoes/menina" onClick={() => setAberto(false)} className="font-semibold underline">Abrir Configurações › Menina</Link>
                  : 'Peça ao administrador para ativá-la.'}
              </div>
            )}

            {estado && !indisponivel && msgs.length === 0 && (
              <div className="space-y-2 pt-2">
                <p className="text-sm text-gray-500">Oi! Posso consultar títulos, vencimentos, clientes, fornecedores e relatórios, e simular operações, prorrogações e contas da HP 12C. Por exemplo:</p>
                {SUGESTOES.map(s => (
                  <button key={s} onClick={() => enviar(s)} className="block w-full text-left text-sm bg-white border border-gray-200 rounded-xl px-3 py-2 text-gray-700 hover:border-blue-300">
                    {s}
                  </button>
                ))}
              </div>
            )}

            {msgs.map(m => (
              <div key={m.id} className={`flex ${m.papel === 'user' ? 'justify-end' : 'justify-start'}`}>
                <div className={`max-w-[85%] rounded-2xl px-3 py-2 text-sm whitespace-pre-wrap break-words ${
                  m.papel === 'user' ? 'bg-blue-600 text-white rounded-br-md'
                  : m.erro ? 'bg-red-50 text-red-700 border border-red-200 rounded-bl-md'
                  : 'bg-white text-gray-800 border border-gray-100 shadow-sm rounded-bl-md'
                }`}>
                  {m.imagem && <img src={m.imagem} alt="" className="rounded-lg mb-1 max-h-48" />}
                  <Texto texto={m.texto} />
                  {m.anexos?.length ? (
                    <div className="mt-2 space-y-1">
                      {m.anexos.map(a => (
                        <a key={a.link} href={a.link} className="flex items-center gap-1.5 text-xs font-medium text-blue-700 bg-blue-50 rounded-lg px-2 py-1.5 hover:bg-blue-100">
                          📄 {a.nome}
                        </a>
                      ))}
                    </div>
                  ) : null}
                </div>
              </div>
            ))}
            {enviando && (
              <div className="flex justify-start">
                <div className="bg-white border border-gray-100 rounded-2xl rounded-bl-md px-3 py-2 text-sm text-gray-400 flex items-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin" /> Consultando…
                </div>
              </div>
            )}
            <div ref={fimRef} />
          </div>

          <div className="border-t border-gray-100 p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] md:pb-3">
            {imagem && (
              <div className="relative inline-block mb-2">
                <img src={imagem} alt="" className="h-16 rounded-lg border border-gray-200" />
                <button onClick={() => setImagem(null)} className="absolute -top-2 -right-2 bg-gray-700 text-white rounded-full p-0.5"><X className="w-3 h-3" /></button>
              </div>
            )}
            <form onSubmit={e => { e.preventDefault(); enviar(); }} className="flex items-end gap-2">
              <input ref={arquivoRef} type="file" accept="image/*" className="hidden" onChange={e => { escolherImagem(e.target.files?.[0]); e.target.value = ''; }} />
              <button type="button" onClick={() => arquivoRef.current?.click()} disabled={!!indisponivel} className="p-2.5 rounded-xl text-gray-400 hover:text-blue-600 hover:bg-blue-50 disabled:opacity-40" title="Enviar foto">
                <ImagePlus className="w-5 h-5" />
              </button>
              <textarea
                value={texto}
                onChange={e => setTexto(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && window.innerWidth >= 768) { e.preventDefault(); enviar(); } }}
                rows={1}
                placeholder={indisponivel ? 'Menina indisponível' : 'Pergunte à Menina…'}
                disabled={!!indisponivel}
                className="flex-1 resize-none max-h-32 px-3 py-2.5 border border-gray-200 rounded-xl text-base md:text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-400 bg-gray-50 focus:bg-white disabled:opacity-50"
              />
              <button type="submit" disabled={enviando || (!texto.trim() && !imagem) || !!indisponivel} className="p-2.5 rounded-xl bg-blue-600 text-white disabled:opacity-40 hover:bg-blue-700">
                <Send className="w-5 h-5" />
              </button>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
