'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Barcode, Loader2, X, ExternalLink, Copy, Check, AlertTriangle, CheckCircle2, Download } from 'lucide-react';
import { formatarMoeda } from '@/lib/calculos';

interface Item {
  id: string; numero: string; tipo: string; pagador: string; valor: number; vencimento: string;
  linhaDigitavel: string; boletoUrl: string | null; pix: string | null; emitido: boolean; jaExistia?: boolean; erro?: string;
}

const TIPO: Record<string, string> = { BOLETO: 'Boleto', PROMISSORIA: 'Promissória' };

// Botão "Gerar boletos" da operação: emite no Asaas (boletos e promissórias, pelo valor de face)
export default function GerarBoletosBtn({ operacaoId, operacaoNumero, configurado }: { operacaoId: string; operacaoNumero: string; configurado: boolean }) {
  const router = useRouter();
  const [aberto, setAberto] = useState(false);
  const [gerando, setGerando] = useState(false);
  const [itens, setItens] = useState<Item[] | null>(null);
  const [erro, setErro] = useState('');
  const [copiado, setCopiado] = useState<string | null>(null);
  const [baixando, setBaixando] = useState(false);
  const [avisoPdf, setAvisoPdf] = useState('');

  const gerar = async () => {
    setAberto(true); setGerando(true); setErro(''); setItens(null); setAvisoPdf('');
    try {
      const r = await fetch(`/api/operacoes/${operacaoId}/boletos`, { method: 'POST' });
      const d = await r.json().catch(() => ({}));
      if (r.status === 401) { window.location.href = '/login'; return; }
      if (!r.ok) throw new Error(d?.error || `Erro ${r.status}`);
      if (d.asaasNaoConfigurado) throw new Error('O Asaas ainda não está configurado.');
      setItens(d.titulos);
      router.refresh();
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Erro ao gerar os boletos.');
    } finally {
      setGerando(false);
    }
  };

  const baixarPdf = async () => {
    setBaixando(true); setAvisoPdf('');
    try {
      const r = await fetch(`/api/operacoes/${operacaoId}/boletos/pdf`);
      if (!r.ok) { const d = await r.json().catch(() => ({})); throw new Error(d?.error || `Erro ${r.status}`); }
      const faltando = r.headers.get('X-Boletos-Faltando');
      const blob = await r.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = `boletos-${operacaoNumero}.pdf`; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      if (faltando) setAvisoPdf(`Não consegui baixar o PDF destes boletos (abra pelo link): ${faltando}`);
    } catch (e) {
      setAvisoPdf(e instanceof Error ? e.message : 'Erro ao baixar o PDF.');
    } finally {
      setBaixando(false);
    }
  };

  const copiar = (chave: string, valor: string) => {
    navigator.clipboard?.writeText(valor).then(() => { setCopiado(chave); setTimeout(() => setCopiado(null), 2000); });
  };

  const emitidos = (itens ?? []).filter(i => i.emitido);
  const botaoCls = 'inline-flex items-center gap-1.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold px-3 py-2 rounded-xl transition-colors disabled:opacity-60 shadow-sm';

  if (!configurado) {
    return (
      <Link href="/sistema/configuracoes" className={botaoCls} title="Configure o Asaas para emitir boletos">
        <Barcode className="w-3.5 h-3.5" /> Gerar boletos
      </Link>
    );
  }

  return (
    <>
      <button onClick={gerar} disabled={gerando} className={botaoCls}>
        {gerando ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Barcode className="w-3.5 h-3.5" />}
        Gerar boletos
      </button>

      {aberto && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-end md:items-center justify-center p-0 md:p-4" onClick={() => !gerando && setAberto(false)}>
          <div className="bg-white w-full md:max-w-2xl max-h-[90vh] overflow-y-auto rounded-t-2xl md:rounded-2xl shadow-xl" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100 sticky top-0 bg-white">
              <h3 className="font-semibold text-gray-800 flex items-center gap-2"><Barcode className="w-4 h-4" /> Boletos da {operacaoNumero}</h3>
              <button onClick={() => setAberto(false)} disabled={gerando} className="p-1.5 rounded-lg text-gray-400 hover:bg-gray-50"><X className="w-5 h-5" /></button>
            </div>
            <div className="p-5 space-y-3">
              {gerando && <p className="flex items-center gap-2 text-sm text-gray-600"><Loader2 className="w-4 h-4 animate-spin" /> Gerando os boletos no Asaas…</p>}
              {erro && (
                <p className="flex items-start gap-2 text-sm text-red-600"><AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
                  <span>{erro}{erro.includes('configurado') && <> <Link href="/sistema/configuracoes" className="underline">Abrir Configurações</Link></>}</span>
                </p>
              )}
              {itens && (
                <>
                  <p className="text-xs text-gray-500">
                    {emitidos.length} de {itens.length} com boleto. Promissória: boleto em nome do emitente · Boleto: em nome do sacado · valor de face do título.
                  </p>
                  {itens.map(i => (
                    <div key={i.id} className={`rounded-xl border p-3 ${i.emitido ? 'border-gray-100' : 'border-amber-200 bg-amber-50/50'}`}>
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-gray-800 flex items-center gap-1.5">
                            {i.emitido ? <CheckCircle2 className="w-4 h-4 text-green-600 shrink-0" /> : <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />}
                            {TIPO[i.tipo] ?? i.tipo} nº {i.numero}
                            {i.jaExistia && <span className="text-[11px] font-normal text-gray-400">(já emitido)</span>}
                          </p>
                          <p className="text-xs text-gray-500 truncate">Pagador: {i.pagador} · vence {i.vencimento}</p>
                        </div>
                        <p className="text-sm font-bold text-gray-800 shrink-0">{formatarMoeda(i.valor)}</p>
                      </div>
                      {i.emitido ? (
                        <div className="flex flex-wrap gap-2 mt-2">
                          {i.boletoUrl && (
                            <a href={i.boletoUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs font-medium px-2.5 py-1.5 rounded-lg bg-blue-600 text-white">
                              <ExternalLink className="w-3.5 h-3.5" /> Abrir
                            </a>
                          )}
                          {i.linhaDigitavel && (
                            <button onClick={() => copiar(`l${i.id}`, i.linhaDigitavel)} className="inline-flex items-center gap-1 text-xs font-medium px-2.5 py-1.5 rounded-lg border border-gray-200 text-gray-700">
                              {copiado === `l${i.id}` ? <Check className="w-3.5 h-3.5 text-green-600" /> : <Copy className="w-3.5 h-3.5" />} Copiar linha
                            </button>
                          )}
                          {i.pix && (
                            <button onClick={() => copiar(`p${i.id}`, i.pix!)} className="inline-flex items-center gap-1 text-xs font-medium px-2.5 py-1.5 rounded-lg border border-gray-200 text-gray-700">
                              {copiado === `p${i.id}` ? <Check className="w-3.5 h-3.5 text-green-600" /> : <Copy className="w-3.5 h-3.5" />} Copiar Pix
                            </button>
                          )}
                        </div>
                      ) : (
                        <p className="text-xs text-amber-800 mt-1.5">{i.erro}</p>
                      )}
                    </div>
                  ))}
                  {emitidos.length > 0 && (
                    <button onClick={baixarPdf} disabled={baixando} className="w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-xl bg-gray-900 text-white text-sm font-semibold disabled:opacity-60">
                      {baixando ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />} Baixar todos (PDF)
                    </button>
                  )}
                  {avisoPdf && <p className="text-xs text-amber-700">{avisoPdf}</p>}
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
