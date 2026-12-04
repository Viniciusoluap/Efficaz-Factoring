import { NextResponse } from 'next/server';
import { PDFDocument } from 'pdf-lib';
import { requireRole, INTERNOS } from '@/lib/auth';
import { prisma } from '@/lib/prisma';

export const runtime = 'nodejs';
export const maxDuration = 60;

// Junta num PDF só os boletos (PDF do Asaas) já emitidos dos títulos da operação
export async function GET(_req: Request, { params }: { params: { id: string } }) {
  const session = await requireRole(INTERNOS);
  if (session instanceof NextResponse) return session;
  const op = await prisma.operacao.findUnique({ where: { id: params.id }, select: { numero: true } });
  if (!op) return NextResponse.json({ error: 'Operação não encontrada.' }, { status: 404 });
  const titulos = await prisma.titulo.findMany({
    where: { operacaoId: params.id, boletoProvedor: 'ASAAS', boletoUrl: { not: null }, status: { notIn: ['CANCELADO'] } },
    orderBy: [{ dataVencimento: 'asc' }, { numero: 'asc' }],
    select: { numero: true, boletoUrl: true },
  });
  if (!titulos.length) return NextResponse.json({ error: 'Nenhum boleto emitido nesta operação. Toque em "Gerar boletos" primeiro.' }, { status: 404 });

  const final = await PDFDocument.create();
  const faltaram: string[] = [];
  for (const t of titulos) {
    try {
      const r = await fetch(t.boletoUrl!, { signal: AbortSignal.timeout(15_000), cache: 'no-store' });
      const buf = new Uint8Array(await r.arrayBuffer());
      // O link do Asaas devolve o PDF do boleto; se vier outra coisa (página), conta como falha
      if (!r.ok || Buffer.from(buf.slice(0, 4)).toString('latin1') !== '%PDF') throw new Error(`status ${r.status}`);
      const doc = await PDFDocument.load(buf, { ignoreEncryption: true });
      const paginas = await final.copyPages(doc, doc.getPageIndices());
      paginas.forEach(p => final.addPage(p));
    } catch (e) {
      console.warn('[boletos/pdf] não baixou', t.numero, e instanceof Error ? e.message : e);
      faltaram.push(t.numero);
    }
  }
  if (!final.getPageCount()) {
    return NextResponse.json({ error: 'Não consegui baixar os PDFs dos boletos no Asaas agora. Abra cada boleto pelo link.' }, { status: 502 });
  }
  const bytes = await final.save();
  return new NextResponse(Buffer.from(bytes), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="boletos-${op.numero}.pdf"`,
      ...(faltaram.length ? { 'X-Boletos-Faltando': faltaram.join(',') } : {}),
    },
  });
}
