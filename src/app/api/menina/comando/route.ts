import { NextRequest, NextResponse } from 'next/server';
import { requireRole, SO_ADMIN } from '@/lib/auth';
import { prisma } from '@/lib/prisma';

export const dynamic = 'force-dynamic';

// Painel → ponte: desconectar o WhatsApp ou recarregar a lista de grupos
export async function POST(req: NextRequest) {
  const session = await requireRole(SO_ADMIN);
  if (session instanceof NextResponse) return session;
  let body: any = null;
  try { body = await req.json(); } catch {}
  const tipo = String(body?.tipo ?? '');
  if (!['desconectar', 'atualizar_grupos'].includes(tipo)) return NextResponse.json({ error: 'Comando inválido.' }, { status: 400 });
  await prisma.meninaComando.create({ data: { tipo } });
  return NextResponse.json({ ok: true });
}
