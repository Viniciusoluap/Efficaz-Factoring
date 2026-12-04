import { NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { prisma } from '@/lib/prisma';
import { requireRole, SO_ADMIN } from '@/lib/auth';
import { gerarSenhaAcesso } from '@/lib/senha';

export const runtime = 'nodejs';

/** Gera uma senha nova de acesso ao portal para o fornecedor. A senha é mostrada só nesta resposta. */
export async function POST(_req: Request, { params }: { params: { id: string } }) {
  const session = await requireRole(SO_ADMIN);
  if (session instanceof NextResponse) return session;

  const fornecedor = await prisma.fornecedor.findUnique({ where: { id: params.id }, select: { usuarioId: true, usuario: { select: { email: true } } } });
  if (!fornecedor) return NextResponse.json({ error: 'Fornecedor não encontrado.' }, { status: 404 });

  const senha = gerarSenhaAcesso();
  await prisma.usuario.update({
    where: { id: fornecedor.usuarioId },
    data: { senha: await bcrypt.hash(senha, 10), ativo: true },
  });
  // E-mail de login é o do usuário (pode diferir do e-mail de contato)
  return NextResponse.json({ email: fornecedor.usuario.email, senha });
}
