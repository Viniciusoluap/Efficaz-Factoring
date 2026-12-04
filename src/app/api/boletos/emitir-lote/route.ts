import { requireRole, INTERNOS } from '@/lib/auth';
import { NextRequest, NextResponse } from 'next/server';
import { emitirBoletosLote } from '@/lib/servicos/boletos';

export const runtime = 'nodejs';
export const maxDuration = 60;

// Emite no Asaas os boletos dos títulos selecionados (os já emitidos são reaproveitados)
export async function POST(req: NextRequest) {
  const session = await requireRole(INTERNOS);
  if (session instanceof NextResponse) return session;
  let body: any = null;
  try { body = await req.json(); } catch {}
  const tituloIds = body?.tituloIds;
  if (!Array.isArray(tituloIds) || tituloIds.length === 0 || tituloIds.length > 100) {
    return NextResponse.json({ error: 'Informe de 1 a 100 títulos.' }, { status: 400 });
  }
  try {
    const r = await emitirBoletosLote(tituloIds.map(String));
    if (!r.configurado) return NextResponse.json({ titulos: [], asaasNaoConfigurado: true });
    return NextResponse.json({ titulos: r.titulos });
  } catch (err) {
    console.error('[emitir-lote]', err);
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 });
  }
}
