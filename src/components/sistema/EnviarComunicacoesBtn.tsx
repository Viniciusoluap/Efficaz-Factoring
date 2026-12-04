'use client';

import { useState } from 'react';
import { Send, Loader2, CheckCircle } from 'lucide-react';

export default function EnviarComunicacoesBtn({
  tituloIds,
  gatilho,
  label = 'Enviar notificações',
}: {
  tituloIds: string[];
  gatilho: string;
  label?: string;
}) {
  const [loading, setLoading] = useState(false);
  const [ok, setOk] = useState(false);
  const [resumo, setResumo] = useState('');

  // Mostra o resultado real: quantos avisos saíram de fato
  const enviar = async () => {
    setLoading(true); setResumo('');
    try {
      const res = await fetch('/api/comunicacoes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tituloIds, gatilho }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? 'Erro ao enviar.');
      const enviados = Number(data.enviados ?? 0);
      const total = Number(data.total ?? tituloIds.length);
      if (enviados === 0) {
        setResumo('Nenhum aviso enviado');
        alert('Nenhum aviso foi enviado. Confira se os clientes têm e-mail/WhatsApp e se o envio está configurado.');
      } else {
        setResumo(`${enviados} de ${total} enviado${enviados !== 1 ? 's' : ''}`);
        setOk(true);
      }
      setTimeout(() => { setOk(false); setResumo(''); }, 4000);
    } catch (e) {
      alert(e instanceof Error ? e.message : 'Erro ao enviar.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <button
      onClick={enviar}
      disabled={loading || ok || tituloIds.length === 0}
      className="flex items-center gap-1.5 text-xs bg-orange-500 hover:bg-orange-600 text-white px-3 py-1.5 rounded-lg font-semibold transition-colors disabled:opacity-60"
    >
      {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> :
       ok ? <CheckCircle className="w-3.5 h-3.5" /> :
       <Send className="w-3.5 h-3.5" />}
      {resumo || (ok ? 'Enviado!' : label)}
    </button>
  );
}
