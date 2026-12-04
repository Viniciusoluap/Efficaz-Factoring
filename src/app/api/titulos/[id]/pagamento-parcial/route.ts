import { requireRole, INTERNOS } from '@/lib/auth';
import { NextRequest, NextResponse } from 'next/server';
import { registrarPagamentoParcial } from '@/lib/servicos/titulos';

/**
 * Pagamento parcial (regra do dono): registra valor e data do pagamento e reduz só o saldo
 * a receber. Encargo, líquido do cliente e spread contratados não mudam.
 */
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await requireRole(INTERNOS);
  if (session instanceof NextResponse) return session;

  let body: any;
  try { body = await req.json(); } catch { return NextResponse.json({ error: 'Dados inválidos.' }, { status: 400 }); }
  const r = await registrarPagamentoParcial(params.id, body);
  return NextResponse.json(r.body, { status: r.status });
}
