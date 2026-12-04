import { NextRequest, NextResponse } from 'next/server';
import { requireRole, SO_ADMIN } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { normalizarTelefone } from '@/lib/menina/config';

export const dynamic = 'force-dynamic';

// Painel → ponte: desconectar o WhatsApp ou recarregar a lista de grupos
export async function POST(req: NextRequest) {
  const session = await requireRole(SO_ADMIN);
  if (session instanceof NextResponse) return session;
  let body: any = null;
  try { body = await req.json(); } catch {}
  const tipo = String(body?.tipo ?? '');
  if (!['desconectar', 'atualizar_grupos', 'novo_qr', 'codigo_pareamento'].includes(tipo)) return NextResponse.json({ error: 'Comando inválido.' }, { status: 400 });
  let dados: { numero: string } | undefined;
  if (tipo === 'codigo_pareamento') {
    const numero = normalizarTelefone(String(body?.numero ?? ''));
    if (!numero) return NextResponse.json({ error: 'Número do chip inválido. Use DDD + número, ex.: (99) 98139-2210.' }, { status: 400 });
    dados = { numero: numero.replace(/\D/g, '') };
  }
  // Limpa o código anterior para a tela não mostrar um código velho
  if (tipo === 'novo_qr' || tipo === 'codigo_pareamento') {
    await prisma.meninaConfig.updateMany({ where: { id: 'default' }, data: { whatsappCodigo: null, whatsappCodigoErro: null, ...(tipo === 'novo_qr' ? { whatsappQr: null } : {}) } });
  }
  await prisma.meninaComando.create({ data: { tipo, ...(dados ? { dados } : {}) } });
  return NextResponse.json({ ok: true });
}
