import { NextRequest, NextResponse } from 'next/server';
import { tokenPonteValido } from '@/lib/menina/config';
import { receberMensagem } from '@/lib/menina/whatsapp';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

// Chamado pela ponte do WhatsApp (Railway) a cada mensagem recebida
export async function POST(req: NextRequest) {
  if (!(await tokenPonteValido(req.headers.get('authorization')))) {
    return NextResponse.json({ error: 'Não autorizado.' }, { status: 401 });
  }
  let body: any = null;
  try { body = await req.json(); } catch {}
  if (!body || typeof body !== 'object') return NextResponse.json({ error: 'Dados inválidos.' }, { status: 400 });
  try {
    return NextResponse.json(await receberMensagem(body));
  } catch (e) {
    console.error('[POST /api/menina/whatsapp]', e);
    return NextResponse.json({ responder: false }, { status: 500 });
  }
}
