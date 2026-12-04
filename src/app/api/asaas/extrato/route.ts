import { NextRequest, NextResponse } from 'next/server';
import { requireRole, INTERNOS } from '@/lib/auth';
import { lerConfigAsaas, extrato, ErroAsaas, TIPO_LANCAMENTO } from '@/lib/asaas';
import { hojeBR, somarDias } from '@/lib/datas';

export const dynamic = 'force-dynamic';

const dia = (v: string | null) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);

export async function GET(req: NextRequest) {
  const session = await requireRole(INTERNOS);
  if (session instanceof NextResponse) return session;
  const cfg = await lerConfigAsaas();
  if (!cfg) return NextResponse.json({ configurado: false });
  const sp = req.nextUrl.searchParams;
  const ate = dia(sp.get('ate')) ?? hojeBR();
  const de = dia(sp.get('de')) ?? somarDias(ate, -30);
  if (de > ate) return NextResponse.json({ error: 'A data inicial é depois da final.' }, { status: 400 });
  const offset = Math.max(0, parseInt(sp.get('offset') ?? '0', 10) || 0);
  try {
    const r = await extrato(cfg, { de, ate, offset, limit: 50 });
    return NextResponse.json({
      configurado: true, de, ate, offset: r.offset, temMais: r.hasMore, total: r.totalCount,
      lancamentos: (r.data ?? []).map(l => ({ ...l, tipoLabel: TIPO_LANCAMENTO[l.type] ?? l.type })),
    });
  } catch (e) {
    return NextResponse.json({ configurado: true, error: e instanceof ErroAsaas ? e.message : 'Erro ao consultar o extrato.' }, { status: 502 });
  }
}
