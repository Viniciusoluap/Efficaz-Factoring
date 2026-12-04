import { requireRole, INTERNOS, SO_ADMIN } from '@/lib/auth';
import { NextRequest, NextResponse } from 'next/server';

export const runtime = 'nodejs';

const MIME_BY_EXT: Record<string, string> = {
  pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg',
  png: 'image/png', gif: 'image/gif', webp: 'image/webp',
  heic: 'image/heic', heif: 'image/heif', bmp: 'image/bmp',
  tiff: 'image/tiff', tif: 'image/tiff',
};

export async function GET(req: NextRequest) {
  const session = await requireRole(INTERNOS);
  if (session instanceof NextResponse) return session;

  const url = req.nextUrl.searchParams.get('url');
  // Nome só com caracteres seguros para o cabeçalho Content-Disposition
  const name = (req.nextUrl.searchParams.get('name') ?? 'arquivo')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\w.\- ]+/g, '_').slice(0, 120) || 'arquivo';

  if (!url) return new NextResponse('URL obrigatória', { status: 400 });

  // Só repassa arquivos do nosso Vercel Blob (confere o host de verdade, não um trecho da URL)
  let alvo: URL;
  try { alvo = new URL(url); } catch { return new NextResponse('URL inválida', { status: 400 }); }
  if (alvo.protocol !== 'https:' || !alvo.hostname.endsWith('.public.blob.vercel-storage.com')) {
    return new NextResponse('URL não permitida', { status: 403 });
  }

  try {
    const upstream = await fetch(alvo.toString());
    if (!upstream.ok) return new NextResponse('Arquivo não encontrado', { status: 404 });
    const buffer = await upstream.arrayBuffer();
    const ext = name.split('.').pop()?.toLowerCase() ?? '';
    const contentType = MIME_BY_EXT[ext]
      ?? upstream.headers.get('content-type')
      ?? 'application/octet-stream';

    return new NextResponse(buffer, {
      headers: {
        'Content-Type': contentType,
        'Content-Disposition': `inline; filename="${name}"`,
        'Content-Length': String(buffer.byteLength),
        'Cache-Control': 'private, max-age=3600',
      },
    });
  } catch {
    return new NextResponse('Erro ao buscar arquivo', { status: 502 });
  }
}
