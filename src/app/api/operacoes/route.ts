import { NextRequest, NextResponse } from 'next/server';
import { INTERNOS, SO_ADMIN, requireRole } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { criarOperacao } from '@/lib/servicos/operacoes';

export async function GET() {
  const session = await requireRole(INTERNOS);
  if (session instanceof NextResponse) return session;

  const operacoes = await prisma.operacao.findMany({
    orderBy: { criadoEm: 'desc' },
    include: {
      cliente: { select: { nome: true } },
      fornecedor: { select: { nome: true } },
      _count: { select: { titulos: true } },
    },
  });
  return NextResponse.json(operacoes);
}

export async function POST(req: NextRequest) {
  const session = await requireRole(INTERNOS);
  if (session instanceof NextResponse) return session;

  let body: any;
  try { body = await req.json(); } catch { return NextResponse.json({ error: 'Dados inválidos.' }, { status: 400 }); }
  const r = await criarOperacao(body);
  return NextResponse.json(r.body, { status: r.status });
}
