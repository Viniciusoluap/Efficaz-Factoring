import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { tokenPonteValido } from '@/lib/menina/config';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Sessão do WhatsApp guardada no banco (só a ponte, com o token).
 * POST { acao: 'ler' }                        → { valores: { chave: valor } } (tudo)
 * POST { acao: 'gravar', gravar: {}, apagar: [] }
 * POST { acao: 'limpar' }                     → apaga a sessão (desconectar / QR novo)
 */
export async function POST(req: NextRequest) {
  if (!(await tokenPonteValido(req.headers.get('authorization')))) {
    return NextResponse.json({ error: 'Não autorizado.' }, { status: 401 });
  }
  let body: any = null;
  try { body = await req.json(); } catch {}
  const acao = String(body?.acao ?? '');

  if (acao === 'ler') {
    const linhas = await prisma.meninaSessaoWhatsapp.findMany({ select: { chave: true, valor: true } });
    return NextResponse.json({ valores: Object.fromEntries(linhas.map(l => [l.chave, l.valor])) });
  }
  if (acao === 'gravar') {
    const gravar = body?.gravar && typeof body.gravar === 'object' ? (body.gravar as Record<string, unknown>) : {};
    const apagar: string[] = Array.isArray(body?.apagar) ? body.apagar.map(String) : [];
    const entradas = Object.entries(gravar).filter(([k, v]) => k.length <= 300 && typeof v === 'string');
    if (entradas.length > 2000 || apagar.length > 2000) return NextResponse.json({ error: 'Lote grande demais.' }, { status: 400 });
    await prisma.$transaction([
      ...entradas.map(([chave, valor]) =>
        prisma.meninaSessaoWhatsapp.upsert({ where: { chave }, update: { valor: valor as string }, create: { chave, valor: valor as string } })),
      ...(apagar.length ? [prisma.meninaSessaoWhatsapp.deleteMany({ where: { chave: { in: apagar } } })] : []),
    ]);
    return NextResponse.json({ ok: true, gravados: entradas.length, apagados: apagar.length });
  }
  if (acao === 'limpar') {
    const r = await prisma.meninaSessaoWhatsapp.deleteMany({});
    return NextResponse.json({ ok: true, apagados: r.count });
  }
  return NextResponse.json({ error: 'Ação inválida.' }, { status: 400 });
}
