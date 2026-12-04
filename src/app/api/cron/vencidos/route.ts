import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { hojeBR, inicioDoDiaBR } from '@/lib/datas';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Rotina diária (Vercel Cron, 00:05 de Brasília): marca como VENCIDO os títulos pendentes cujo
 * vencimento foi antes de hoje (horário de Brasília). Idempotente — rodar de novo não muda nada.
 * Se a variável CRON_SECRET existir, só aceita a chamada com "Authorization: Bearer <CRON_SECRET>"
 * (a Vercel envia esse cabeçalho sozinha).
 */
export async function GET(req: NextRequest) {
  const segredo = process.env.CRON_SECRET;
  if (segredo && req.headers.get('authorization') !== `Bearer ${segredo}`) {
    return NextResponse.json({ error: 'Não autorizado.' }, { status: 401 });
  }

  try {
    const r = await prisma.titulo.updateMany({
      where: {
        status: { in: ['PENDENTE', 'APROVADO'] },
        dataVencimento: { lt: inicioDoDiaBR(hojeBR()) },
      },
      data: { status: 'VENCIDO' },
    });
    return NextResponse.json({ ok: true, marcados: r.count, dia: hojeBR() });
  } catch (err) {
    console.error('[cron/vencidos]', err);
    return NextResponse.json({ error: 'Erro ao atualizar vencidos.' }, { status: 500 });
  }
}
