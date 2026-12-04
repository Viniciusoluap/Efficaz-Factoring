import { NextRequest, NextResponse } from 'next/server';
import { requireRole, SO_ADMIN } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { lerConfigAsaas, configurarWebhook, ErroAsaas } from '@/lib/asaas';

export const dynamic = 'force-dynamic';

// Ativa (ou refaz) o aviso de pagamento: registra no Asaas o webhook que aponta para este sistema
export async function POST(req: NextRequest) {
  const session = await requireRole(SO_ADMIN);
  if (session instanceof NextResponse) return session;
  const cfg = await lerConfigAsaas();
  if (!cfg) return NextResponse.json({ error: 'Cadastre e salve a chave do Asaas primeiro.' }, { status: 400 });
  const base = (process.env.NEXTAUTH_URL && !process.env.NEXTAUTH_URL.includes('localhost') ? process.env.NEXTAUTH_URL : req.nextUrl.origin).replace(/\/+$/, '');
  if (!base.startsWith('https://') && !process.env.ASAAS_BASE_URL) {
    return NextResponse.json({ error: 'O aviso de pagamento só funciona no endereço público do sistema (https).' }, { status: 400 });
  }
  try {
    const r = await configurarWebhook(cfg, `${base}/api/boletos/asaas/webhook`, cfg.emailSistema || 'contato@grupoefficaz.com.br', cfg.webhookId);
    await prisma.$executeRaw`UPDATE configuracoes SET "asaasWebhookToken" = ${r.token}, "asaasWebhookId" = ${r.id}, "atualizadoEm" = NOW() WHERE id = 'default'`;
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ error: e instanceof ErroAsaas ? e.message : 'Não foi possível ativar o aviso.' }, { status: 400 });
  }
}
