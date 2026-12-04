import { NextRequest, NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { prisma } from '@/lib/prisma';
import { requireRole } from '@/lib/auth';

export const runtime = 'nodejs';

// Troca de senha do próprio usuário. Liberada mesmo com a troca obrigatória pendente.
export async function POST(req: NextRequest) {
  const session = await requireRole(['ADMIN', 'OPERADOR', 'CLIENTE', 'FORNECEDOR'], { permitirTrocaPendente: true });
  if (session instanceof NextResponse) return session;

  let body: any;
  try { body = await req.json(); } catch { return NextResponse.json({ error: 'Dados inválidos.' }, { status: 400 }); }
  const senhaAtual = String(body?.senhaAtual ?? '');
  const novaSenha = String(body?.novaSenha ?? '');

  if (novaSenha.length < 10) {
    return NextResponse.json({ error: 'A nova senha precisa ter pelo menos 10 caracteres.' }, { status: 400 });
  }
  if (novaSenha === senhaAtual) {
    return NextResponse.json({ error: 'A nova senha precisa ser diferente da atual.' }, { status: 400 });
  }

  const userId = (session.user as any).id as string;
  const usuario = await prisma.usuario.findUnique({ where: { id: userId } });
  if (!usuario) return NextResponse.json({ error: 'Usuário não encontrado.' }, { status: 404 });

  const ok = await bcrypt.compare(senhaAtual, usuario.senha);
  if (!ok) return NextResponse.json({ error: 'Senha atual incorreta.' }, { status: 400 });

  await prisma.usuario.update({ where: { id: userId }, data: { senha: await bcrypt.hash(novaSenha, 10) } });
  return NextResponse.json({ ok: true });
}
