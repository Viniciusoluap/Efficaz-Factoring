import { withAuth } from 'next-auth/middleware';
import { NextResponse } from 'next/server';

export default withAuth(
  function middleware(req) {
    const token = req.nextauth.token as any;
    const perfil = token?.perfil;
    const { pathname } = req.nextUrl;

    // Conta com a senha padrão antiga: só pode acessar a troca de senha
    if (token?.trocarSenha) {
      const liberado = pathname.startsWith('/sistema/trocar-senha') || pathname.startsWith('/api/trocar-senha');
      if (!liberado) {
        if (pathname.startsWith('/api/')) {
          return NextResponse.json({ error: 'Troque sua senha para continuar.' }, { status: 403 });
        }
        return NextResponse.redirect(new URL('/sistema/trocar-senha', req.url));
      }
      return NextResponse.next();
    }

    if (perfil === 'CLIENTE') {
      const allowed =
        pathname.startsWith('/sistema/portal') ||
        pathname.startsWith('/api/portal') ||
        pathname.startsWith('/sistema/trocar-senha');
      if (!allowed) {
        return NextResponse.redirect(new URL('/sistema/portal', req.url));
      }
    }

    if (perfil === 'FORNECEDOR') {
      const allowed =
        pathname.startsWith('/sistema/portal/fornecedor') ||
        pathname.startsWith('/sistema/portal/configuracoes') ||
        pathname.startsWith('/sistema/trocar-senha') ||
        pathname.startsWith('/api/portal/fornecedor') ||
        pathname.startsWith('/api/portal/perfil') ||
        pathname.startsWith('/api/portal/upload');
      if (!allowed) {
        return NextResponse.redirect(new URL('/sistema/portal/fornecedor', req.url));
      }
    }

    return NextResponse.next();
  },
  {
    callbacks: {
      authorized: ({ token }) => !!token && !(token as any).desativado,
    },
  }
);

export const config = {
  matcher: ['/sistema/:path*', '/api/portal/:path*', '/api/trocar-senha'],
};
