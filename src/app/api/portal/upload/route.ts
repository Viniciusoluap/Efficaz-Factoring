import { put } from '@vercel/blob';
import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { validarArquivo } from '@/lib/upload';

export const runtime = 'nodejs';

// Pastas aceitas (o cliente só escolhe entre estas; o resto do caminho é montado aqui)
const PASTAS = ['solicitacoes', 'fotos-perfil'];

export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: 'Não autorizado.' }, { status: 401 });

  const userId = (session.user as any).id as string;

  const formData = await req.formData();
  const file = formData.get('file') as File | null;
  const pastaPedida = String(formData.get('pasta') ?? '');
  const pasta = PASTAS.includes(pastaPedida) ? pastaPedida : 'solicitacoes';

  if (!file) return NextResponse.json({ error: 'Nenhum arquivo enviado.' }, { status: 400 });

  const v = validarArquivo(file);
  if ('erro' in v) return NextResponse.json({ error: v.erro }, { status: 400 });
  const { ext, contentType } = v;
  const filename = `${pasta}/${userId}/${Date.now()}.${ext}`;

  // Vercel Blob primeiro (nome com sufixo aleatório); base64 só se o Blob não estiver configurado
  try {
    const blob = await put(filename, file, { access: 'public', contentType, addRandomSuffix: true });
    return NextResponse.json({ url: blob.url });
  } catch {
    const buffer = await file.arrayBuffer();
    const base64 = Buffer.from(buffer).toString('base64');
    const dataUri = `data:${contentType};base64,${base64}`;
    return NextResponse.json({ url: dataUri });
  }
}
