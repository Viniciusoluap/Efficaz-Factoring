'use client';

import { useState } from 'react';
import { Barcode, ExternalLink, Copy, Check } from 'lucide-react';

// Boleto emitido no Asaas: abrir o PDF e copiar linha digitável / Pix
export default function BoletoAsaas({ boletoUrl, linhaDigitavel, pix, emitidoEm }: {
  boletoUrl: string | null; linhaDigitavel: string | null; pix: string | null; emitidoEm: string | null;
}) {
  const [copiado, setCopiado] = useState<string | null>(null);
  const copiar = (rotulo: string, valor: string) => {
    navigator.clipboard?.writeText(valor).then(() => { setCopiado(rotulo); setTimeout(() => setCopiado(null), 2000); });
  };
  return (
    <div className="bg-white rounded-2xl p-5 border border-gray-100 shadow-sm space-y-3">
      <div className="flex items-center justify-between">
        <p className="text-sm font-semibold text-gray-700 flex items-center gap-2"><Barcode className="w-4 h-4" /> Boleto no Asaas</p>
        {emitidoEm && <span className="text-xs text-gray-400">emitido em {emitidoEm}</span>}
      </div>
      {linhaDigitavel && <p className="text-xs font-mono text-gray-700 break-all bg-gray-50 rounded-lg p-2">{linhaDigitavel}</p>}
      <div className="flex flex-wrap gap-2">
        {boletoUrl && (
          <a href={boletoUrl} target="_blank" rel="noreferrer" className="flex items-center gap-1.5 text-sm font-medium px-3 py-2 rounded-xl bg-blue-600 text-white hover:bg-blue-700">
            <ExternalLink className="w-4 h-4" /> Abrir boleto
          </a>
        )}
        {linhaDigitavel && (
          <button type="button" onClick={() => copiar('linha', linhaDigitavel)} className="flex items-center gap-1.5 text-sm font-medium px-3 py-2 rounded-xl border border-gray-200 text-gray-700 hover:bg-gray-50">
            {copiado === 'linha' ? <Check className="w-4 h-4 text-green-600" /> : <Copy className="w-4 h-4" />} Copiar linha digitável
          </button>
        )}
        {pix && (
          <button type="button" onClick={() => copiar('pix', pix)} className="flex items-center gap-1.5 text-sm font-medium px-3 py-2 rounded-xl border border-gray-200 text-gray-700 hover:bg-gray-50">
            {copiado === 'pix' ? <Check className="w-4 h-4 text-green-600" /> : <Copy className="w-4 h-4" />} Copiar Pix
          </button>
        )}
      </div>
    </div>
  );
}
