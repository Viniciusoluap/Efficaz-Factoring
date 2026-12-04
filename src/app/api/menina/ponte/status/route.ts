import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { lerConfig, tokenPonteValido } from '@/lib/menina/config';

export const dynamic = 'force-dynamic';

const STATUS = ['iniciando', 'qr', 'conectado', 'desconectado'];

// A ponte informa o status a cada 20 s e recebe os comandos pendentes
export async function POST(req: NextRequest) {
  if (!(await tokenPonteValido(req.headers.get('authorization')))) {
    return NextResponse.json({ error: 'Não autorizado.' }, { status: 401 });
  }
  let body: any = null;
  try { body = await req.json(); } catch {}
  if (!body || typeof body !== 'object') return NextResponse.json({ error: 'Dados inválidos.' }, { status: 400 });

  const status = STATUS.includes(body.status) ? body.status : 'desconectado';
  const qr = typeof body.qr === 'string' && body.qr.startsWith('data:image/png;base64,') && body.qr.length < 400_000 ? body.qr : null;
  const numero = typeof body.numero === 'string' ? body.numero.slice(0, 20) : null;
  const codigo = typeof body.codigo === 'string' && /^[A-Z0-9-]{4,12}$/i.test(body.codigo) ? body.codigo.toUpperCase() : null;
  const erroCodigo = typeof body.erroCodigo === 'string' ? body.erroCodigo.slice(0, 300) : null;
  const grupos = Array.isArray(body.grupos)
    ? body.grupos
        .filter((g: any) => typeof g?.jid === 'string' && g.jid.endsWith('@g.us'))
        .slice(0, 300)
        .map((g: any) => ({ jid: g.jid, nome: String(g.nome ?? g.jid).slice(0, 120) }))
    : undefined;

  const antes = await lerConfig();
  // Marca a queda: estava conectado e deixou de estar (o painel avisa em vermelho)
  const caiu = antes.whatsappStatus === 'conectado' && status !== 'conectado';
  await prisma.meninaConfig.update({
    where: { id: 'default' },
    data: {
      whatsappStatus: status,
      whatsappNumero: status === 'conectado' ? numero : null,
      whatsappQr: status === 'qr' ? qr : null,
      whatsappCodigo: status === 'conectado' ? null : codigo,
      whatsappCodigoErro: status === 'conectado' ? null : erroCodigo,
      whatsappAtualizadoEm: new Date(),
      ...(status === 'conectado' ? { whatsappCaiuEm: null } : caiu ? { whatsappCaiuEm: new Date() } : {}),
      ...(grupos && grupos.length ? { whatsappGrupos: grupos } : {}),
    },
  });

  // Comandos pendentes da última hora (os mais antigos expiram)
  const comandos = await prisma.meninaComando.findMany({
    where: { entregueEm: null, criadoEm: { gte: new Date(Date.now() - 60 * 60 * 1000) } },
    orderBy: { criadoEm: 'asc' },
    take: 50,
  });
  if (comandos.length) {
    await prisma.meninaComando.updateMany({ where: { id: { in: comandos.map(c => c.id) } }, data: { entregueEm: new Date() } });
  }
  return NextResponse.json({ comandos: comandos.map(c => ({ id: c.id, tipo: c.tipo, dados: c.dados })) });
}
