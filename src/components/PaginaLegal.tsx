import Header from '@/components/Header';
import Footer from '@/components/Footer';

// Moldura comum das páginas de Privacidade e Termos (mesmo visual do site)
export default function PaginaLegal({ titulo, atualizadoEm, children }: { titulo: string; atualizadoEm: string; children: React.ReactNode }) {
  return (
    <main>
      <Header />
      {/* Faixa escura atrás do cabeçalho (ele é transparente, feito para o topo escuro da página inicial) */}
      <div className="h-20 bg-primary-900" />
      <section className="pt-10 pb-16 bg-white">
        <div className="container mx-auto px-4 md:px-6 max-w-3xl">
          <h1 className="text-3xl font-bold text-gray-900 mb-2">{titulo}</h1>
          <p className="text-sm text-gray-500 mb-8">Última atualização: {atualizadoEm}</p>
          <div className="space-y-6 text-gray-700 leading-relaxed text-[15px] [&_h2]:text-lg [&_h2]:font-semibold [&_h2]:text-gray-900 [&_h2]:mt-8 [&_h2]:mb-2 [&_ul]:list-disc [&_ul]:pl-5 [&_ul]:space-y-1 [&_a]:text-primary-600 [&_a]:underline">
            {children}
          </div>
        </div>
      </section>
      <Footer />
    </main>
  );
}
