'use client';

import { useState } from 'react';
import { useSession } from 'next-auth/react';
import { KeyRound, Loader2, Copy, Check } from 'lucide-react';

/**
 * Gera uma senha nova de acesso ao portal (só ADMIN). A senha aparece uma única vez,
 * para o admin copiar e enviar ao cliente/fornecedor (ex.: por WhatsApp).
 */
export default function GerarAcessoPortal({ tipo, id }: { tipo: 'clientes' | 'fornecedores'; id: string }) {
  const { data: session } = useSession();
  const [loading, setLoading] = useState(false);
  const [acesso, setAcesso] = useState<{ email: string; senha: string } | null>(null);
  const [copiado, setCopiado] = useState(false);
  const [erro, setErro] = useState('');

  if ((session?.user as any)?.perfil !== 'ADMIN') return null;

  const gerar = async () => {
    if (!confirm('Gerar uma senha nova? A senha atual do portal deixa de funcionar.')) return;
    setLoading(true); setErro(''); setCopiado(false);
    try {
      const res = await fetch(`/api/${tipo}/${id}/acesso`, { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? 'Erro ao gerar a senha.');
      setAcesso(data);
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Erro ao gerar a senha.');
    } finally {
      setLoading(false);
    }
  };

  const texto = acesso
    ? `Acesso ao portal Efficaz Factoring\nEndereço: ${typeof window !== 'undefined' ? window.location.origin : ''}/login\nE-mail: ${acesso.email}\nSenha: ${acesso.senha}`
    : '';

  const copiar = async () => {
    try { await navigator.clipboard.writeText(texto); setCopiado(true); } catch {}
  };

  return (
    <div className="bg-white rounded-2xl p-6 border border-gray-100 shadow-sm space-y-3">
      <h2 className="font-semibold text-gray-700 flex items-center gap-2 text-sm">
        <KeyRound className="w-4 h-4" /> Acesso ao portal
      </h2>
      <p className="text-xs text-gray-500">
        Gere uma senha para o primeiro acesso (ou se a pessoa esqueceu a senha). Ela aparece só uma vez: copie e envie.
      </p>
      {acesso ? (
        <div className="bg-green-50 border border-green-200 rounded-xl p-3 space-y-2">
          <pre className="text-xs text-green-900 whitespace-pre-wrap break-all font-mono">{texto}</pre>
          <button type="button" onClick={copiar}
            className="inline-flex items-center gap-1.5 text-xs font-semibold bg-green-600 hover:bg-green-700 text-white px-3 py-2 rounded-lg">
            {copiado ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            {copiado ? 'Copiado' : 'Copiar mensagem'}
          </button>
        </div>
      ) : (
        <button type="button" onClick={gerar} disabled={loading}
          className="inline-flex items-center gap-1.5 text-xs font-semibold bg-gray-900 hover:bg-gray-800 text-white px-3 py-2 rounded-lg disabled:opacity-60">
          {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <KeyRound className="w-3.5 h-3.5" />}
          Gerar senha do portal
        </button>
      )}
      {erro && <p className="text-xs text-red-600">{erro}</p>}
    </div>
  );
}
