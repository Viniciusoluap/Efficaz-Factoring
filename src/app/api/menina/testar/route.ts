import { NextRequest, NextResponse } from 'next/server';
import { requireRole, SO_ADMIN } from '@/lib/auth';
import { lerConfig } from '@/lib/menina/config';
import { testarChave } from '@/lib/menina/cerebro';
import { transcritor } from '@/lib/menina/transcricao';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

// Testa a chave do Claude (a digitada agora ou a salva) com uma chamada mínima
export async function POST(req: NextRequest) {
  const session = await requireRole(SO_ADMIN);
  if (session instanceof NextResponse) return session;

  let body: any = {};
  try { body = await req.json(); } catch {}
  const config = await lerConfig();

  // Teste da chave de transcrição de áudio
  if (body?.alvo === 'transcricao') {
    const chaveT = String(body?.transcricaoApiKey ?? '').trim() || config.transcricaoApiKey;
    if (!chaveT) return NextResponse.json({ ok: false, error: 'Nenhuma chave informada ou salva.' }, { status: 400 });
    try {
      await transcritor(config.transcricaoProvedor).testar(chaveT);
      return NextResponse.json({ ok: true, mensagem: 'Chave do Groq funcionando.' });
    } catch (e) {
      return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : 'Falha no teste.' }, { status: 400 });
    }
  }

  const chave = String(body?.anthropicApiKey ?? '').trim() || config.anthropicApiKey;
  const modelo = String(body?.modelo ?? '') || config.modelo;
  if (!chave) return NextResponse.json({ ok: false, error: 'Nenhuma chave informada ou salva.' }, { status: 400 });

  try {
    const inicio = Date.now();
    const r = await testarChave(chave, modelo);
    const tempo = ((Date.now() - inicio) / 1000).toFixed(1);
    if (!r.ok) return NextResponse.json({ ok: false, error: r.texto }, { status: 400 });
    return NextResponse.json({ ok: true, mensagem: `Menina funcionando (${modelo}, ${tempo} s, com ferramentas): "${r.texto.slice(0, 80)}"` });
  } catch (err) {
    // MeninaIndisponivel já traz a mensagem exata da API do Claude
    const msg = err instanceof Error ? err.message : 'Não foi possível falar com a Anthropic agora.';
    return NextResponse.json({ ok: false, error: msg }, { status: 400 });
  }
}
