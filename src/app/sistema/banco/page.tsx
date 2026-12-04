'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Landmark, RefreshCw, Loader2, ArrowDownLeft, ArrowUpRight, AlertCircle } from 'lucide-react';
import { formatarMoeda } from '@/lib/calculos';
import { hojeBR, somarDias, formatarDataBR } from '@/lib/datas';

interface Lancamento { id: string; value: number; balance: number; type: string; tipoLabel: string; date: string; description: string }

const inputCls = 'px-3 py-2 border border-gray-200 rounded-xl text-sm bg-gray-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/30';
const dataBR = (iso: string) => formatarDataBR(new Date(`${iso.slice(0, 10)}T12:00:00Z`));

export default function BancoPage() {
  const [saldo, setSaldo] = useState<{ configurado?: boolean; saldo?: number; sandbox?: boolean; error?: string } | null>(null);
  const [de, setDe] = useState(somarDias(hojeBR(), -30));
  const [ate, setAte] = useState(hojeBR());
  const [lista, setLista] = useState<Lancamento[]>([]);
  const [temMais, setTemMais] = useState(false);
  const [offset, setOffset] = useState(0);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState('');

  const carregarSaldo = useCallback(async () => {
    setSaldo(null);
    const r = await fetch('/api/asaas/saldo').catch(() => null);
    setSaldo(r ? await r.json().catch(() => ({ error: 'Erro ao ler o saldo.' })) : { error: 'Erro de rede.' });
  }, []);

  const carregarExtrato = useCallback(async (novoOffset: number) => {
    setCarregando(true); setErro('');
    try {
      const r = await fetch(`/api/asaas/extrato?de=${de}&ate=${ate}&offset=${novoOffset}`);
      const d = await r.json().catch(() => ({}));
      if (!r.ok || d.error) throw new Error(d.error || `Erro ${r.status}`);
      if (d.configurado === false) return;
      setLista(prev => (novoOffset === 0 ? d.lancamentos : [...prev, ...d.lancamentos]));
      setTemMais(!!d.temMais);
      setOffset(novoOffset);
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Erro ao carregar o extrato.');
    } finally {
      setCarregando(false);
    }
  }, [de, ate]);

  useEffect(() => { carregarSaldo(); carregarExtrato(0); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const entradas = lista.filter(l => l.value > 0).reduce((s, l) => s + l.value, 0);
  const saidas = lista.filter(l => l.value < 0).reduce((s, l) => s + l.value, 0);

  if (saldo && saldo.configurado === false) {
    return (
      <div className="max-w-2xl bg-white rounded-2xl p-6 border border-gray-100 shadow-sm text-sm text-gray-600">
        A conta Asaas ainda não está configurada. O administrador cadastra a chave em{' '}
        <Link href="/sistema/configuracoes" className="text-blue-600 underline">Configurações › Asaas</Link>.
      </div>
    );
  }

  return (
    <div className="max-w-4xl space-y-5">
      <div className="bg-gradient-to-br from-slate-800 to-slate-900 rounded-2xl p-5 text-white flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-xl bg-white/10 flex items-center justify-center"><Landmark className="w-5 h-5" /></div>
          <div>
            <p className="text-xs text-slate-300">Saldo disponível no Asaas{saldo?.sandbox ? ' (sandbox)' : ''}</p>
            {saldo === null ? <Loader2 className="w-5 h-5 animate-spin mt-1" />
              : saldo.error ? <p className="text-sm text-red-300">{saldo.error}</p>
              : <p className="text-2xl font-bold">{formatarMoeda(Number(saldo.saldo ?? 0))}</p>}
          </div>
        </div>
        <button onClick={() => { carregarSaldo(); carregarExtrato(0); }} className="p-2 rounded-xl hover:bg-white/10" aria-label="Atualizar">
          <RefreshCw className="w-5 h-5" />
        </button>
      </div>

      <div className="bg-white rounded-2xl p-5 border border-gray-100 shadow-sm space-y-4">
        <div className="flex flex-wrap items-end gap-3">
          <label className="text-xs font-semibold text-gray-600">De<br /><input type="date" className={inputCls} value={de} onChange={e => setDe(e.target.value)} /></label>
          <label className="text-xs font-semibold text-gray-600">Até<br /><input type="date" className={inputCls} value={ate} onChange={e => setAte(e.target.value)} /></label>
          <button onClick={() => carregarExtrato(0)} disabled={carregando} className="px-4 py-2 rounded-xl bg-blue-600 text-white text-sm font-semibold disabled:opacity-60">
            {carregando && offset === 0 ? 'Buscando…' : 'Ver extrato'}
          </button>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="bg-green-50 rounded-xl p-3"><p className="text-xs text-green-700">Entradas (lista)</p><p className="font-bold text-green-800">{formatarMoeda(entradas)}</p></div>
          <div className="bg-red-50 rounded-xl p-3"><p className="text-xs text-red-700">Saídas (lista)</p><p className="font-bold text-red-800">{formatarMoeda(Math.abs(saidas))}</p></div>
        </div>

        {erro && <p className="flex items-center gap-2 text-sm text-red-600"><AlertCircle className="w-4 h-4" /> {erro}</p>}
        {!erro && !carregando && lista.length === 0 && <p className="text-sm text-gray-400">Nenhum lançamento no período.</p>}

        <div className="divide-y divide-gray-50">
          {lista.map(l => (
            <div key={l.id} className="py-2.5 flex items-start justify-between gap-3">
              <div className="flex items-start gap-2 min-w-0">
                {l.value >= 0 ? <ArrowDownLeft className="w-4 h-4 text-green-600 mt-0.5 shrink-0" /> : <ArrowUpRight className="w-4 h-4 text-red-500 mt-0.5 shrink-0" />}
                <div className="min-w-0">
                  <p className="text-sm text-gray-800 truncate">{l.description || l.tipoLabel}</p>
                  <p className="text-xs text-gray-400">{dataBR(l.date)} · {l.tipoLabel}</p>
                </div>
              </div>
              <div className="text-right shrink-0">
                <p className={`text-sm font-semibold ${l.value >= 0 ? 'text-green-700' : 'text-red-600'}`}>{formatarMoeda(l.value)}</p>
                <p className="text-xs text-gray-400">saldo {formatarMoeda(l.balance)}</p>
              </div>
            </div>
          ))}
        </div>
        {temMais && (
          <button onClick={() => carregarExtrato(offset + 50)} disabled={carregando} className="w-full py-2 rounded-xl border border-gray-200 text-sm text-gray-700 hover:bg-gray-50">
            {carregando ? 'Carregando…' : 'Carregar mais'}
          </button>
        )}
      </div>
    </div>
  );
}
