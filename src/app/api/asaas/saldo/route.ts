import { NextResponse } from 'next/server';
import { requireRole, INTERNOS } from '@/lib/auth';
import { lerConfigAsaas, saldo, ErroAsaas } from '@/lib/asaas';

export const dynamic = 'force-dynamic';

export async function GET() {
  const session = await requireRole(INTERNOS);
  if (session instanceof NextResponse) return session;
  const cfg = await lerConfigAsaas();
  if (!cfg) return NextResponse.json({ configurado: false });
  try {
    return NextResponse.json({ configurado: true, saldo: await saldo(cfg), sandbox: cfg.sandbox });
  } catch (e) {
    return NextResponse.json({ configurado: true, error: e instanceof ErroAsaas ? e.message : 'Erro ao consultar o saldo.' }, { status: 502 });
  }
}
