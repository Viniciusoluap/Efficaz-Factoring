import { NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { prisma } from '@/lib/prisma';
import { requireRole, SO_ADMIN } from '@/lib/auth';
import { gerarSenhaAcesso } from '@/lib/senha';

export const runtime = 'nodejs';

/** Gera uma senha nova de acesso ao portal para o cliente. A senha é mostrada só nesta resposta. */
export async function POST(_req: Request, { params }: { params: { id: string } }) {
  const session = await requireRole(SO_ADMIN);
  if (session instanceof NextResponse) return session;

  const cliente = await prisma.cliente.findUnique({ where: { id: params.id }, select: { usuarioId: true, usuario: { select: { email: true } } } });
  if (!cliente) return NextResponse.json({ error: 'Cliente não encontrado.' }, { status: 404 });

  const senha = gerarSenhaAcesso();
  await prisma.usuario.update({
    where: { id: cliente.usuarioId },
    data: { senha: await bcrypt.hash(senha, 10), ativo: true },
  });
  // E-mail de login é o do usuário (pode diferir do e-mail de contato)
  return NextResponse.json({ email: cliente.usuario.email, senha });
}
