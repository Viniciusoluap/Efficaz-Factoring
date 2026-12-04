import { requireRole, INTERNOS } from '@/lib/auth';
import { NextRequest, NextResponse } from 'next/server';
import { prorrogarTitulo } from '@/lib/servicos/titulos';

/**
 * Prorrogação (regra do dono): o encargo, o líquido do cliente e o spread originais ficam congelados.
 * A prorrogação cobra só a extensão, com a taxa nova, do D+2 do vencimento anterior até o D+2 da nova data.
 */
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await requireRole(INTERNOS);
  if (session instanceof NextResponse) return session;

  let body: any;
  try { body = await req.json(); } catch { return NextResponse.json({ error: 'Dados inválidos.' }, { status: 400 }); }
  const r = await prorrogarTitulo(params.id, body);
  return NextResponse.json(r.body, { status: r.status });
}
