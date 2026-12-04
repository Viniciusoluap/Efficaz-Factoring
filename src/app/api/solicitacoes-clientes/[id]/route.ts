import { NextRequest, NextResponse } from 'next/server';
import { INTERNOS, SO_ADMIN, requireRole } from '@/lib/auth';
import { prisma } from '@/lib/prisma';

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await requireRole(INTERNOS);
  if (session instanceof NextResponse) return session;

  const body = await req.json();
  const { status, observacaoAdmin } = body;

  const solicitacao = await prisma.solicitacaoCliente.update({
    where: { id: params.id },
    data: {
      ...(status !== undefined && { status }),
      ...(observacaoAdmin !== undefined && { observacaoAdmin }),
    },
  });

  return NextResponse.json(solicitacao);
}

export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  const session = await requireRole(SO_ADMIN);
  if (session instanceof NextResponse) return session;

  await prisma.solicitacaoCliente.delete({ where: { id: params.id } });
  return NextResponse.json({ ok: true });
}
