import { NextResponse } from 'next/server';
import { INTERNOS, SO_ADMIN, requireRole } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { hojeBR, inicioDoDiaBR, somarDias } from '@/lib/datas';

export async function GET() {
  const session = await requireRole(INTERNOS);
  if (session instanceof NextResponse) return session;

  // Dia de hoje no horário de Brasília
  const hoje = hojeBR();
  const inicioHoje = inicioDoDiaBR(hoje);
  const inicioAmanha = inicioDoDiaBR(somarDias(hoje, 1));

  const [solicitacoesNaoLidas, titulosVencendoHoje, titulosVencidos] = await Promise.all([
    prisma.solicitacao.count({ where: { lida: false } }),
    prisma.titulo.count({
      where: {
        dataVencimento: { gte: inicioHoje, lt: inicioAmanha },
        status: { notIn: ['LIQUIDADO', 'CANCELADO'] },
      },
    }),
    prisma.titulo.count({ where: { status: 'VENCIDO' } }),
  ]);

  return NextResponse.json({
    solicitacoesNaoLidas,
    titulosVencendoHoje,
    titulosVencidos,
    total: solicitacoesNaoLidas + titulosVencendoHoje + titulosVencidos,
  });
}
