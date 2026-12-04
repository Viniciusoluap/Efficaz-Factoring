import { NextRequest, NextResponse } from 'next/server';
import { timingSafeEqual } from 'crypto';
import { lerConfigAsaas } from '@/lib/asaas';
import { registrarPagamentoAsaas } from '@/lib/servicos/boletos';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const EVENTOS_PAGO = ['PAYMENT_RECEIVED', 'PAYMENT_CONFIRMED'];

/**
 * Aviso do Asaas (webhook). Confere o header asaas-access-token com o token salvo e, para pagamento,
 * consulta a cobrança no próprio Asaas antes de dar baixa (não confia só no corpo do aviso).
 * Responde 200 sempre que o aviso for autêntico, para o Asaas não pausar a fila.
 */
export async function POST(req: NextRequest) {
  const cfg = await lerConfigAsaas().catch(() => null);
  const esperado = cfg?.webhookToken;
  const recebido = req.headers.get('asaas-access-token') ?? '';
  const a = Buffer.from(recebido);
  const b = Buffer.from(esperado ?? '');
  if (!esperado || a.length !== b.length || !timingSafeEqual(a, b)) {
    return NextResponse.json({ error: 'Não autorizado.' }, { status: 401 });
  }

  let evento: any = null;
  try { evento = await req.json(); } catch {}
  const tipo = String(evento?.event ?? '');
  const paymentId = String(evento?.payment?.id ?? '');
  if (!EVENTOS_PAGO.includes(tipo) || !paymentId) return NextResponse.json({ recebido: true, ignorado: true });

  try {
    const r = await registrarPagamentoAsaas(paymentId);
    return NextResponse.json({ recebido: true, ...r });
  } catch (e) {
    // Erro nosso (ou Asaas fora do ar na consulta): registra e responde 200; o título pode ser baixado à mão
    console.error('[asaas/webhook]', paymentId, e);
    return NextResponse.json({ recebido: true, baixado: false });
  }
}
