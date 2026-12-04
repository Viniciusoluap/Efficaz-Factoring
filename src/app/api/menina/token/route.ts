import { NextResponse } from 'next/server';
import { requireRole, SO_ADMIN } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { lerConfig, gerarTokenPonte, hashToken } from '@/lib/menina/config';

export const dynamic = 'force-dynamic';

// Gera (ou regenera) o token da ponte do WhatsApp. É mostrado só uma vez; o banco guarda o hash.
export async function POST() {
  const session = await requireRole(SO_ADMIN);
  if (session instanceof NextResponse) return session;
  await lerConfig();
  const token = gerarTokenPonte();
  await prisma.meninaConfig.update({ where: { id: 'default' }, data: { ponteTokenHash: hashToken(token) } });
  return NextResponse.json({ token });
}
