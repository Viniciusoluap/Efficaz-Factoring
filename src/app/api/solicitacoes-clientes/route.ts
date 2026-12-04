import { NextResponse } from 'next/server';
import { INTERNOS, SO_ADMIN, requireRole } from '@/lib/auth';
import { prisma } from '@/lib/prisma';

export async function GET() {
  const session = await requireRole(INTERNOS);
  if (session instanceof NextResponse) return session;

  const solicitacoes = await prisma.solicitacaoCliente.findMany({
    orderBy: { criadoEm: 'desc' },
    include: {
      cliente: {
        select: { nome: true, cpfCnpj: true, email: true, telefone: true },
      },
    },
  });

  return NextResponse.json(solicitacoes);
}
