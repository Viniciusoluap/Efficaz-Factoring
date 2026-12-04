import { NextRequest, NextResponse } from 'next/server';
import { tokenPonteValido } from '@/lib/menina/config';
import { gerarDocumentoOperacao, TIPOS_DOCUMENTO, ErroDocumento, type TipoDocumento } from '@/lib/servicos/documentos';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

// A ponte do WhatsApp baixa aqui o PDF que a Menina vai enviar (token da ponte)
export async function GET(req: NextRequest) {
  if (!(await tokenPonteValido(req.headers.get('authorization')))) {
    return NextResponse.json({ error: 'Não autorizado.' }, { status: 401 });
  }
  const operacao = req.nextUrl.searchParams.get('operacao') ?? '';
  const tipo = req.nextUrl.searchParams.get('tipo') ?? '';
  if (!operacao || !(TIPOS_DOCUMENTO as readonly string[]).includes(tipo)) return NextResponse.json({ error: 'Parâmetros inválidos.' }, { status: 400 });
  try {
    const r = await gerarDocumentoOperacao(operacao, tipo as TipoDocumento);
    return new NextResponse(Buffer.from(r.bytes), {
      headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="${r.nomeArquivo}"` },
    });
  } catch (e) {
    if (!(e instanceof ErroDocumento)) console.error('[ponte/documento]', e);
    return NextResponse.json({ error: e instanceof ErroDocumento ? e.message : 'Erro ao gerar o documento.' }, { status: e instanceof ErroDocumento ? 400 : 500 });
  }
}
