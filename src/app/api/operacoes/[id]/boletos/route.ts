import { NextResponse } from 'next/server';
import { requireRole, INTERNOS } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { emitirBoletosLote, TIPOS_COM_BOLETO } from '@/lib/servicos/boletos';

export const runtime = 'nodejs';
export const maxDuration = 60;

// Botão "Gerar boletos": emite no Asaas os boletos de todos os títulos boleto/promissória da operação
export async function POST(_req: Request, { params }: { params: { id: string } }) {
  const session = await requireRole(INTERNOS);
  if (session instanceof NextResponse) return session;
  const titulos = await prisma.titulo.findMany({
    where: { operacaoId: params.id, tipo: { in: [...TIPOS_COM_BOLETO] } },
    select: { id: true },
  });
  if (!titulos.length) return NextResponse.json({ error: 'Esta operação não tem boletos nem promissórias.' }, { status: 400 });
  try {
    const r = await emitirBoletosLote(titulos.map(t => t.id));
    if (!r.configurado) return NextResponse.json({ asaasNaoConfigurado: true, titulos: [] });
    return NextResponse.json({ titulos: r.titulos });
  } catch (e) {
    console.error('[operacoes/boletos]', e);
    return NextResponse.json({ error: 'Erro ao gerar os boletos.' }, { status: 500 });
  }
}
