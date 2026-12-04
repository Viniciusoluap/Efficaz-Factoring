import { NextRequest, NextResponse } from 'next/server';
import { INTERNOS, SO_ADMIN, requireRole } from '@/lib/auth';
import { prisma } from '@/lib/prisma';

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await requireRole(INTERNOS);
  if (session instanceof NextResponse) return session;

  const { lida } = await req.json();
  const solicitacao = await prisma.solicitacao.update({
    where: { id: params.id },
    data: { lida },
  });
  return NextResponse.json(solicitacao);
}

export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  const session = await requireRole(SO_ADMIN);
  if (session instanceof NextResponse) return session;

  await prisma.solicitacao.delete({ where: { id: params.id } });
  return NextResponse.json({ ok: true });
}
