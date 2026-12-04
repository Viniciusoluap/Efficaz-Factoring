import { NextResponse } from 'next/server';
import { requireRole, SO_ADMIN } from '@/lib/auth';
import { prisma } from '@/lib/prisma';

export const dynamic = 'force-dynamic';

// Apaga um item da memória da Menina (painel do administrador)
export async function DELETE(_req: Request, { params }: { params: { id: string } }) {
  const session = await requireRole(SO_ADMIN);
  if (session instanceof NextResponse) return session;
  await prisma.meninaMemoria.deleteMany({ where: { id: params.id } });
  return NextResponse.json({ ok: true });
}
