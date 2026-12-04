import { NextAuthOptions, getServerSession } from 'next-auth';
import CredentialsProvider from 'next-auth/providers/credentials';
import { NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { prisma } from './prisma';

export type Perfil = 'ADMIN' | 'OPERADOR' | 'CLIENTE' | 'FORNECEDOR';
export const INTERNOS: Perfil[] = ['ADMIN', 'OPERADOR'];
export const SO_ADMIN: Perfil[] = ['ADMIN'];

// Hash bcrypt da antiga senha padrão do seed. Serve só para detectar contas que
// ainda usam essa senha — nunca como credencial.
const HASH_SENHA_PADRAO_ANTIGA = '$2a$10$.v4SWiCgeG2h//zM81geUu1FJVIw0ax3JmvWvmQf6ZXPkK3.V.C1.';

const SESSAO_DIAS = 7;

// Limite de tentativas de login: 5 falhas em 15 min bloqueiam por 15 min (por e-mail e por IP).
// Memória da instância — não substitui um WAF, mas barra tentativa de senha em sequência.
const JANELA_LOGIN_MS = 15 * 60 * 1000;
const MAX_FALHAS_LOGIN = 5;
const falhasLogin = new Map<string, number[]>();
function bloqueado(chave: string): boolean {
  const agora = Date.now();
  const recentes = (falhasLogin.get(chave) ?? []).filter(t => agora - t < JANELA_LOGIN_MS);
  falhasLogin.set(chave, recentes);
  return recentes.length >= MAX_FALHAS_LOGIN;
}
function registrarFalha(chave: string) {
  const agora = Date.now();
  const recentes = (falhasLogin.get(chave) ?? []).filter(t => agora - t < JANELA_LOGIN_MS);
  recentes.push(agora);
  falhasLogin.set(chave, recentes);
  if (falhasLogin.size > 10000) falhasLogin.clear();
}
export const _limiteLogin = { bloqueado, registrarFalha, limpar: (k: string) => falhasLogin.delete(k) };
const RECHECAR_USUARIO_MS = 5 * 60 * 1000;

export const authOptions: NextAuthOptions = {
  providers: [
    CredentialsProvider({
      name: 'credentials',
      credentials: {
        email: { label: 'E-mail', type: 'email' },
        senha: { label: 'Senha', type: 'password' },
      },
      async authorize(credentials, req) {
        if (!credentials?.email || !credentials?.senha) return null;

        const email = String(credentials.email).trim().toLowerCase();
        const fwd = (req?.headers as any)?.['x-forwarded-for'];
        const ip = String(Array.isArray(fwd) ? fwd[0] : fwd ?? '').split(',')[0].trim() || 'sem-ip';
        const chaves = [`email:${email}`, `ip:${ip}`];
        if (chaves.some(bloqueado)) {
          throw new Error('Muitas tentativas. Aguarde 15 minutos e tente de novo.');
        }
        const falhar = () => { chaves.forEach(registrarFalha); return null; };

        const usuario = await prisma.usuario.findUnique({
          where: { email: credentials.email },
          include: {
            cliente: true,
            fornecedor: true,
          },
        });

        if (!usuario || !usuario.ativo) return falhar();

        const senhaCorreta = await bcrypt.compare(credentials.senha, usuario.senha);
        if (!senhaCorreta) return falhar();

        // Conta ainda com a senha padrão antiga: só o ADMIN entra, e é obrigado a trocar.
        const senhaPadrao = await bcrypt.compare(credentials.senha, HASH_SENHA_PADRAO_ANTIGA);
        if (senhaPadrao && usuario.perfil !== 'ADMIN') return falhar();

        chaves.forEach(k => falhasLogin.delete(k));

        return {
          id: usuario.id,
          name: usuario.nome,
          email: usuario.email,
          perfil: usuario.perfil,
          clienteId: usuario.cliente?.id ?? null,
          fornecedorId: usuario.fornecedor?.id ?? null,
          trocarSenha: senhaPadrao,
        };
      },
    }),
  ],
  session: { strategy: 'jwt', maxAge: SESSAO_DIAS * 24 * 60 * 60 },
  pages: {
    signIn: '/login',
    error: '/login',
  },
  callbacks: {
    async jwt({ token, user }) {
      if (user) {
        token.perfil = (user as any).perfil;
        token.clienteId = (user as any).clienteId;
        token.fornecedorId = (user as any).fornecedorId;
        token.trocarSenha = (user as any).trocarSenha ?? false;
        token.verificadoEm = Date.now();
        return token;
      }
      // Reconfere periodicamente se o usuário continua ativo e com o mesmo perfil
      const ultima = Number(token.verificadoEm ?? 0);
      if (token.sub && Date.now() - ultima > RECHECAR_USUARIO_MS) {
        try {
          const u = await prisma.usuario.findUnique({
            where: { id: token.sub },
            select: { ativo: true, perfil: true },
          });
          if (!u || !u.ativo) token.desativado = true;
          else token.perfil = u.perfil;
          token.verificadoEm = Date.now();
        } catch {}
      }
      return token;
    },
    async session({ session, token }) {
      if (session.user) {
        (session.user as any).id = token.sub;
        (session.user as any).perfil = token.perfil;
        (session.user as any).clienteId = token.clienteId;
        (session.user as any).fornecedorId = token.fornecedorId;
        (session.user as any).trocarSenha = token.trocarSenha ?? false;
        (session.user as any).desativado = token.desativado ?? false;
      }
      return session;
    },
  },
  secret: process.env.NEXTAUTH_SECRET,
};

/**
 * Exige sessão válida com um dos perfis informados.
 * Uso: const auth = await requireRole(INTERNOS); if (auth instanceof NextResponse) return auth;
 */
export async function requireRole(perfis: Perfil[], opts: { permitirTrocaPendente?: boolean } = {}) {
  const session = await getServerSession(authOptions);
  const user = session?.user as any;
  if (!session || !user || user.desativado) {
    return NextResponse.json({ error: 'Não autorizado.' }, { status: 401 });
  }
  if (user.trocarSenha && !opts.permitirTrocaPendente) {
    return NextResponse.json({ error: 'Troque sua senha para continuar.' }, { status: 403 });
  }
  if (!perfis.includes(user.perfil)) {
    return NextResponse.json({ error: 'Acesso negado.' }, { status: 403 });
  }
  return session;
}
