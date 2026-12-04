'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { AlertTriangle, RefreshCw } from 'lucide-react';

// Mostrado quando uma tela do sistema quebra (em vez da tela branca "Application error")
export default function SistemaError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => { console.error('[sistema]', error); }, [error]);

  return (
    <div className="max-w-md mx-auto mt-10 bg-white rounded-2xl p-6 border border-gray-100 shadow-sm text-center space-y-4">
      <div className="w-12 h-12 mx-auto bg-red-50 rounded-2xl flex items-center justify-center">
        <AlertTriangle className="w-6 h-6 text-red-500" />
      </div>
      <h2 className="font-semibold text-gray-800">Não foi possível carregar esta tela</h2>
      <p className="text-sm text-gray-500">
        Pode ser a conexão ou a sessão que expirou. Tente de novo; se continuar, entre novamente no sistema.
      </p>
      <div className="flex gap-2 justify-center">
        <button onClick={reset}
          className="inline-flex items-center gap-2 bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold px-4 py-2.5 rounded-xl">
          <RefreshCw className="w-4 h-4" /> Tentar de novo
        </button>
        <Link href="/login" className="px-4 py-2.5 text-sm bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-xl font-medium">
          Entrar novamente
        </Link>
      </div>
    </div>
  );
}
