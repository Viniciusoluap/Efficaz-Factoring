import { NextRequest, NextResponse } from 'next/server';
import { requireRole, SO_ADMIN } from '@/lib/auth';
import { lerConfigAsaas, saldo, ErroAsaas } from '@/lib/asaas';

export const dynamic = 'force-dynamic';

// Testa a chave do Asaas (a digitada agora ou a salva) consultando o saldo
export async function POST(req: NextRequest) {
  const session = await requireRole(SO_ADMIN);
  if (session instanceof NextResponse) return session;
  let body: any = {};
  try { body = await req.json(); } catch {}
  const salva = await lerConfigAsaas();
  const apiKey = String(body?.apiKey ?? '').trim() || salva?.apiKey;
  const sandbox = typeof body?.sandbox === 'boolean' ? body.sandbox : salva?.sandbox ?? false;
  if (!apiKey) return NextResponse.json({ ok: false, error: 'Nenhuma chave informada ou salva.' }, { status: 400 });
  try {
    const s = await saldo({ apiKey, sandbox });
    return NextResponse.json({ ok: true, saldo: s, ambiente: sandbox ? 'sandbox' : 'produção' });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof ErroAsaas ? e.message : 'Falha no teste.' }, { status: 400 });
  }
}
