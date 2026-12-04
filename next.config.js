/** @type {import('next').NextConfig} */
const nextConfig = {
  images: {
    unoptimized: true,
  },
  typescript: {
    ignoreBuildErrors: true,
  },
  eslint: {
    ignoreDuringBuilds: true,
  },
  // Endereços antigos (fora de /sistema) levam para as telas atuais
  async redirects() {
    const antigos = [
      'dashboard', 'titulos', 'clientes', 'fornecedores', 'vencimentos',
      'relatorios', 'calcular', 'configuracoes',
    ];
    return [
      ...antigos.map(p => ({ source: `/${p}`, destination: `/sistema/${p}`, permanent: false })),
      { source: '/titulos/:path*', destination: '/sistema/titulos/:path*', permanent: false },
      { source: '/clientes/:path*', destination: '/sistema/clientes/:path*', permanent: false },
      { source: '/fornecedores/:path*', destination: '/sistema/fornecedores/:path*', permanent: false },
      { source: '/portal/cliente', destination: '/sistema/portal', permanent: false },
      { source: '/portal/fornecedor', destination: '/sistema/portal/fornecedor', permanent: false },
      { source: '/portal', destination: '/sistema/portal', permanent: false },
    ];
  },
};

module.exports = nextConfig;
