import { NextRequest, NextResponse } from 'next/server';
import { tokenPonteValido } from '@/lib/menina/config';
import { rodarLembretes } from '@/lib/menina/lembretes';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

// Chamado pela ponte do WhatsApp a cada 5 minutos; devolve as mensagens a enviar
export async function POST(req: NextRequest) {
  if (!(await tokenPonteValido(req.headers.get('authorization')))) {
    return NextResponse.json({ error: 'Não autorizado.' }, { status: 401 });
  }
  try {
    return NextResponse.json(await rodarLembretes());
  } catch (e) {
    console.error('[POST /api/menina/lembretes]', e);
    return NextResponse.json({ enviar: [] }, { status: 500 });
  }
}
