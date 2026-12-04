import { requireRole, INTERNOS, SO_ADMIN } from '@/lib/auth';
import { NextRequest, NextResponse } from 'next/server';
import { getToken } from 'next-auth/jwt';
import { prisma } from '@/lib/prisma';
import { put } from '@vercel/blob';
import { validarArquivo } from '@/lib/upload';

export const runtime = 'nodejs';

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await requireRole(INTERNOS);
  if (session instanceof NextResponse) return session;

  const token = await getToken({ req });
  if (!token) return NextResponse.json({ error: 'Não autorizado.' }, { status: 401 });

  const formData = await req.formData();
  const file = formData.get('file') as File | null;
  const nomeCustom = (formData.get('nome') as string) || '';

  if (!file) return NextResponse.json({ error: 'Nenhum arquivo enviado.' }, { status: 400 });
  const v = validarArquivo(file);
  if ('erro' in v) return NextResponse.json({ error: v.erro }, { status: 400 });
  const { ext, contentType } = v;

  const operacao = await prisma.operacao.findUnique({ where: { id: params.id }, select: { id: true } });
  if (!operacao) return NextResponse.json({ error: 'Operação não encontrada.' }, { status: 404 });

  const blobPath = `operacoes/${params.id}/${Date.now()}.${ext}`;
  const nome = (nomeCustom || file.name).slice(0, 200);

  let url: string;
  try {
    const blob = await put(blobPath, file, { access: 'public', contentType, addRandomSuffix: true });
    url = blob.url;
  } catch {
    // Vercel Blob não configurado: guarda em base64 (limitado a 4 MB pela validação)
    const buffer = await file.arrayBuffer();
    const base64 = Buffer.from(buffer).toString('base64');
    url = `data:${contentType};base64,${base64}`;
  }

  const doc = await (prisma as any).documentoOperacao.create({
    data: { operacaoId: params.id, nome, url },
  });

  return NextResponse.json(doc, { status: 201 });
}

export async function DELETE(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await requireRole(SO_ADMIN);
  if (session instanceof NextResponse) return session;

  const token = await getToken({ req });
  if (!token) return NextResponse.json({ error: 'Não autorizado.' }, { status: 401 });

  const { docId } = await req.json();
  try {
    await (prisma as any).documentoOperacao.delete({
      where: { id: docId, operacaoId: params.id },
    });
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: 'Erro ao remover documento.' }, { status: 500 });
  }
}

export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await requireRole(INTERNOS);
  if (session instanceof NextResponse) return session;

  const token = await getToken({ req });
  if (!token) return NextResponse.json({ error: 'Não autorizado.' }, { status: 401 });

  const docs = await (prisma as any).documentoOperacao.findMany({
    where: { operacaoId: params.id },
    orderBy: { criadoEm: 'desc' },
  });
  return NextResponse.json(docs);
}
