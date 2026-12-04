import { NextResponse } from 'next/server';
import { requireRole, INTERNOS } from '@/lib/auth';
import { gerarDocumentoOperacao, TIPOS_DOCUMENTO, ErroDocumento, type TipoDocumento } from '@/lib/servicos/documentos';

export const runtime = 'nodejs';
export const maxDuration = 60;

// Download do PDF da operação (mesmo documento dos botões da tela) — usado pelos links da Menina no chat
export async function GET(_req: Request, { params }: { params: { id: string; tipo: string } }) {
  const session = await requireRole(INTERNOS);
  if (session instanceof NextResponse) return session;
  if (!(TIPOS_DOCUMENTO as readonly string[]).includes(params.tipo)) return NextResponse.json({ error: 'Documento inválido.' }, { status: 400 });
  try {
    const r = await gerarDocumentoOperacao(params.id, params.tipo as TipoDocumento);
    return new NextResponse(Buffer.from(r.bytes), {
      headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="${r.nomeArquivo}"` },
    });
  } catch (e) {
    const msg = e instanceof ErroDocumento ? e.message : 'Erro ao gerar o documento.';
    if (!(e instanceof ErroDocumento)) console.error('[documentos]', e);
    return NextResponse.json({ error: msg }, { status: e instanceof ErroDocumento ? 400 : 500 });
  }
}
