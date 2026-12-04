import { NextRequest, NextResponse } from 'next/server';
import Anthropic from '@anthropic-ai/sdk';
import { requireRole, SO_ADMIN } from '@/lib/auth';
import { lerConfig } from '@/lib/menina/config';
import { testarChave } from '@/lib/menina/cerebro';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

// Testa a chave do Claude (a digitada agora ou a salva) com uma chamada mínima
export async function POST(req: NextRequest) {
  const session = await requireRole(SO_ADMIN);
  if (session instanceof NextResponse) return session;

  let body: any = {};
  try { body = await req.json(); } catch {}
  const config = await lerConfig();
  const chave = String(body?.anthropicApiKey ?? '').trim() || config.anthropicApiKey;
  const modelo = String(body?.modelo ?? '') || config.modelo;
  if (!chave) return NextResponse.json({ ok: false, error: 'Nenhuma chave informada ou salva.' }, { status: 400 });

  try {
    const inicio = Date.now();
    const texto = await testarChave(chave, modelo);
    return NextResponse.json({ ok: true, mensagem: `Funcionou (${modelo}, ${((Date.now() - inicio) / 1000).toFixed(1)} s): "${texto.slice(0, 40)}"` });
  } catch (err) {
    const status = err instanceof Anthropic.APIError ? err.status : undefined;
    const msg =
      status === 401 ? 'Chave recusada pela Anthropic (inválida ou revogada).'
      : status === 404 ? 'Este motor não está disponível para a sua conta.'
      : status === 429 ? 'Limite de uso atingido; tente em um minuto.'
      : /credit|billing|balance/i.test(String((err as Error)?.message)) ? 'A conta está sem crédito.'
      : 'Não foi possível falar com a Anthropic agora.';
    return NextResponse.json({ ok: false, error: msg }, { status: 400 });
  }
}
