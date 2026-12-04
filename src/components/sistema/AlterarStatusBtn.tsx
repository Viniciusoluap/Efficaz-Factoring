'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { ChevronDown } from 'lucide-react';

const statusOpcoes = [
  { value: 'PENDENTE', label: 'Pendente' },
  { value: 'LIQUIDADO', label: 'Pago' },
  { value: 'VENCIDO', label: 'Vencido' },
];

export default function AlterarStatusBtn({
  tituloId,
  statusAtual,
}: {
  tituloId: string;
  statusAtual: string;
}) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);

  const [erro, setErro] = useState('');
  // Status fora da lista simplificada (Aprovado, Protestado, Cancelado) aparecem como opção própria,
  // para não serem trocados por "Pendente" sem querer
  const rotulosExtras: Record<string, string> = { APROVADO: 'Aprovado', PROTESTADO: 'Protestado', CANCELADO: 'Cancelado' };
  const opcoes = statusOpcoes.some(s => s.value === statusAtual) || !rotulosExtras[statusAtual]
    ? statusOpcoes
    : [{ value: statusAtual, label: rotulosExtras[statusAtual] }, ...statusOpcoes];
  const valorAtual = opcoes.some(s => s.value === statusAtual) ? statusAtual : 'PENDENTE';

  const alterar = async (novoStatus: string) => {
    if (novoStatus === statusAtual) return;
    setLoading(true); setErro('');
    try {
      const res = await fetch(`/api/titulos/${tituloId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: novoStatus }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? 'Erro ao alterar status.');
      const dados = await res.json().catch(() => ({}));
      if (dados?.avisoAsaas) alert(dados.avisoAsaas);
      router.refresh();
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Erro ao alterar status.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="relative inline-block">
      <select
        value={valorAtual}
        onChange={(e) => alterar(e.target.value)}
        disabled={loading}
        className="appearance-none bg-white/10 border border-white/20 text-white text-xs font-medium px-3 py-1.5 rounded-lg pr-7 cursor-pointer hover:bg-white/20 transition-colors disabled:opacity-60"
      >
        {opcoes.map((s) => (
          <option key={s.value} value={s.value} className="text-gray-800 bg-white">
            {s.label}
          </option>
        ))}
      </select>
      <ChevronDown className="absolute right-2 top-1/2 -translate-y-1/2 w-3 h-3 text-white/60 pointer-events-none" />
      {erro && <p className="absolute left-0 top-full mt-1 text-[11px] text-red-300 whitespace-nowrap">{erro}</p>}
    </div>
  );
}
