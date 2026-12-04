'use client';

import { useState } from 'react';
import { signOut } from 'next-auth/react';
import { Lock, AlertCircle, Loader2 } from 'lucide-react';

export default function TrocarSenhaPage() {
  const [senhaAtual, setSenhaAtual] = useState('');
  const [novaSenha, setNovaSenha] = useState('');
  const [confirmacao, setConfirmacao] = useState('');
  const [erro, setErro] = useState('');
  const [loading, setLoading] = useState(false);

  const inputCls = 'w-full px-3 py-2.5 border border-gray-200 rounded-xl text-base md:text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-400 bg-gray-50 focus:bg-white transition-all';

  const salvar = async (e: React.FormEvent) => {
    e.preventDefault();
    setErro('');
    if (novaSenha.length < 10) { setErro('A nova senha precisa ter pelo menos 10 caracteres.'); return; }
    if (novaSenha !== confirmacao) { setErro('A confirmação não confere com a nova senha.'); return; }
    setLoading(true);
    try {
      const res = await fetch('/api/trocar-senha', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ senhaAtual, novaSenha }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? 'Erro ao trocar a senha.');
      // Entra de novo com a senha nova
      await signOut({ callbackUrl: '/login' });
    } catch (err) {
      setErro(err instanceof Error ? err.message : 'Erro ao trocar a senha.');
      setLoading(false);
    }
  };

  return (
    <div className="max-w-md mx-auto bg-white rounded-2xl p-6 border border-gray-100 shadow-sm space-y-4">
      <div className="flex items-center gap-2">
        <Lock className="w-5 h-5 text-blue-600" />
        <h1 className="font-semibold text-gray-800">Crie uma nova senha</h1>
      </div>
      <p className="text-sm text-gray-500">
        Por segurança, a senha padrão não pode mais ser usada. Crie uma senha nova com pelo menos 10 caracteres.
        Depois de salvar, entre de novo com ela.
      </p>
      <form onSubmit={salvar} className="space-y-3">
        <div>
          <label className="block text-xs font-semibold text-gray-600 mb-1">Senha atual</label>
          <input type="password" className={inputCls} value={senhaAtual} onChange={e => setSenhaAtual(e.target.value)} required autoComplete="current-password" />
        </div>
        <div>
          <label className="block text-xs font-semibold text-gray-600 mb-1">Nova senha</label>
          <input type="password" className={inputCls} value={novaSenha} onChange={e => setNovaSenha(e.target.value)} required minLength={10} autoComplete="new-password" />
        </div>
        <div>
          <label className="block text-xs font-semibold text-gray-600 mb-1">Confirme a nova senha</label>
          <input type="password" className={inputCls} value={confirmacao} onChange={e => setConfirmacao(e.target.value)} required minLength={10} autoComplete="new-password" />
        </div>
        {erro && (
          <div className="flex items-center gap-2 bg-red-50 border border-red-200 rounded-xl px-4 py-3 text-red-600 text-sm">
            <AlertCircle className="w-4 h-4 flex-shrink-0" /> {erro}
          </div>
        )}
        <button type="submit" disabled={loading}
          className="w-full flex items-center justify-center gap-2 bg-blue-600 hover:bg-blue-700 text-white font-semibold px-5 py-2.5 rounded-xl transition-colors disabled:opacity-60 text-sm">
          {loading && <Loader2 className="w-4 h-4 animate-spin" />} Salvar nova senha
        </button>
      </form>
    </div>
  );
}
