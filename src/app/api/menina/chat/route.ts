import { NextRequest, NextResponse } from 'next/server';
import { requireRole, INTERNOS } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { responder, MeninaIndisponivel } from '@/lib/menina/cerebro';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const TIPOS_IMAGEM = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'] as const;
const MAX_IMAGEM = 4 * 1024 * 1024;

// Chat da Menina dentro do sistema: cada usuário interno tem a sua conversa
export async function GET() {
  const session = await requireRole(INTERNOS);
  if (session instanceof NextResponse) return session;
  const usuarioId = (session.user as any).id as string;

  const [config, conversa] = await Promise.all([
    prisma.meninaConfig.findUnique({ where: { id: 'default' }, select: { ativa: true, anthropicApiKey: true } }),
    prisma.meninaConversa.findUnique({
      where: { chave: `sistema:${usuarioId}` },
      include: { mensagens: { orderBy: { criadoEm: 'desc' }, take: 50 } },
    }),
  ]);
  return NextResponse.json({
    ativa: !!config?.ativa,
    configurada: !!config?.anthropicApiKey,
    mensagens: (conversa?.mensagens ?? []).reverse().map(m => ({ id: m.id, papel: m.papel, texto: m.texto, tipo: m.tipo, criadoEm: m.criadoEm })),
  });
}

export async function POST(req: NextRequest) {
  const session = await requireRole(INTERNOS);
  if (session instanceof NextResponse) return session;
  const user = session.user as any;

  let body: any = null;
  try { body = await req.json(); } catch {}
  const texto = String(body?.texto ?? '').trim().slice(0, 4000);
  const imagens: { mediaType: (typeof TIPOS_IMAGEM)[number]; base64: string }[] = [];
  for (const img of Array.isArray(body?.imagens) ? body.imagens.slice(0, 3) : []) {
    const m = String(img ?? '').match(/^data:(image\/[a-z]+);base64,(.+)$/);
    if (!m || !(TIPOS_IMAGEM as readonly string[]).includes(m[1])) {
      return NextResponse.json({ error: 'Imagem inválida (use JPG, PNG ou WEBP).' }, { status: 400 });
    }
    if (m[2].length * 0.75 > MAX_IMAGEM) return NextResponse.json({ error: 'Imagem maior que 4 MB.' }, { status: 400 });
    imagens.push({ mediaType: m[1] as (typeof TIPOS_IMAGEM)[number], base64: m[2] });
  }
  if (!texto && !imagens.length) return NextResponse.json({ error: 'Escreva uma mensagem.' }, { status: 400 });

  try {
    const r = await responder({
      conversaChave: `sistema:${user.id}`,
      canal: 'SISTEMA',
      autor: user.name ?? user.email ?? 'Usuário',
      papel: user.perfil === 'ADMIN' ? 'ADMIN' : 'OPERADOR',
      texto,
      imagens,
    });
    return NextResponse.json({ resposta: r.resposta, anexos: r.anexos.map(a => ({ nome: a.legenda, link: a.link })) });
  } catch (err) {
    if (err instanceof MeninaIndisponivel) return NextResponse.json({ error: err.message }, { status: 503 });
    console.error('[POST /api/menina/chat]', err);
    return NextResponse.json({ error: 'Erro ao falar com a Menina.' }, { status: 500 });
  }
}

// Começa uma conversa nova (apaga o histórico do chat deste usuário)
export async function DELETE() {
  const session = await requireRole(INTERNOS);
  if (session instanceof NextResponse) return session;
  const usuarioId = (session.user as any).id as string;
  await prisma.meninaConversa.deleteMany({ where: { chave: `sistema:${usuarioId}` } });
  return NextResponse.json({ ok: true });
}
