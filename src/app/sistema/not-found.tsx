import Link from 'next/link';

export default function SistemaNotFound() {
  return (
    <div className="max-w-md mx-auto mt-10 bg-white rounded-2xl p-6 border border-gray-100 shadow-sm text-center space-y-3">
      <h2 className="font-semibold text-gray-800">Registro não encontrado</h2>
      <p className="text-sm text-gray-500">Ele pode ter sido excluído ou o endereço está incorreto.</p>
      <Link href="/sistema/dashboard" className="inline-block px-4 py-2.5 text-sm bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-semibold">
        Voltar ao início
      </Link>
    </div>
  );
}
