import { NextRequest, NextResponse } from 'next/server';
import { requireRole, SO_ADMIN } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { lerConfig, configPublica, normalizarTelefone } from '@/lib/menina/config';
import { resumoConsumo } from '@/lib/menina/consumo';
import { motorValido, ESFORCOS, MOTORES } from '@/lib/menina/precos';

export const dynamic = 'force-dynamic';

// Painel da Menina: só ADMIN. Chaves e tokens nunca saem daqui.
export async function GET() {
  const session = await requireRole(SO_ADMIN);
  if (session instanceof NextResponse) return session;

  const config = await lerConfig();
  const [contatos, grupos, acoes, conversas, consumo, memorias] = await Promise.all([
    prisma.meninaContato.findMany({ orderBy: [{ papel: 'asc' }, { criadoEm: 'asc' }] }),
    prisma.meninaGrupo.findMany({ orderBy: { criadoEm: 'asc' } }),
    prisma.meninaAcao.findMany({
      orderBy: { criadoEm: 'desc' },
      take: 30,
      select: { id: true, ferramenta: true, solicitante: true, canal: true, parametros: true, sucesso: true, criadoEm: true },
    }),
    prisma.meninaConversa.findMany({
      orderBy: { atualizadoEm: 'desc' },
      take: 10,
      select: { id: true, chave: true, canal: true, titulo: true, atualizadoEm: true, _count: { select: { mensagens: true } } },
    }),
    resumoConsumo(config.precos),
    prisma.meninaMemoria.findMany({ orderBy: { criadoEm: 'desc' }, take: 200 }),
  ]);

  const ultimoErro = await prisma.meninaAcao.findFirst({
    where: { ferramenta: 'erro_claude', criadoEm: { gte: new Date(Date.now() - 7 * 86400000) } },
    orderBy: { criadoEm: 'desc' },
    select: { resultado: true, parametros: true, criadoEm: true },
  });
  const ultimoSucesso = await prisma.meninaConsumo.findFirst({ orderBy: { criadoEm: 'desc' }, select: { criadoEm: true } });
  // Só mostra o erro se ele for mais novo que a última resposta bem-sucedida
  const erroAtual = ultimoErro && (!ultimoSucesso || ultimoErro.criadoEm > ultimoSucesso.criadoEm) ? ultimoErro : null;
  return NextResponse.json({ config: configPublica(config), contatos, grupos, acoes, conversas, consumo, memorias, ultimoErro: erroAtual });
}

export async function POST(req: NextRequest) {
  const session = await requireRole(SO_ADMIN);
  if (session instanceof NextResponse) return session;

  let body: any = null;
  try { body = await req.json(); } catch {}
  if (!body || typeof body !== 'object') return NextResponse.json({ error: 'Dados inválidos.' }, { status: 400 });

  const data: Record<string, unknown> = {};
  if (typeof body.ativa === 'boolean') data.ativa = body.ativa;
  if (body.modelo !== undefined) {
    if (!motorValido(String(body.modelo))) return NextResponse.json({ error: 'Motor inválido.' }, { status: 400 });
    data.modelo = String(body.modelo);
  }
  if (body.esforco !== undefined) {
    if (!(ESFORCOS as readonly string[]).includes(String(body.esforco))) return NextResponse.json({ error: 'Esforço inválido.' }, { status: 400 });
    data.esforco = String(body.esforco);
  }
  if (body.precos && typeof body.precos === 'object') {
    const precos: Record<string, Record<string, number>> = {};
    for (const m of MOTORES) {
      const p = (body.precos as any)[m.id];
      if (!p) continue;
      precos[m.id] = {};
      for (const k of ['entrada', 'saida', 'cacheLeitura', 'cacheEscrita']) {
        const bruto = String(p[k] ?? '').trim();
        if (!bruto) continue; // em branco = preço de tabela
        const n = Number(bruto.replace(',', '.'));
        if (Number.isFinite(n) && n >= 0 && n < 1000) precos[m.id][k] = n;
      }
    }
    data.precos = precos;
  }
  // Segredos: em branco = manter o que já está salvo
  if (typeof body.anthropicApiKey === 'string' && body.anthropicApiKey.trim()) data.anthropicApiKey = body.anthropicApiKey.trim();
  if (body.removerAnthropicApiKey === true) data.anthropicApiKey = null;
  if (typeof body.transcricaoApiKey === 'string' && body.transcricaoApiKey.trim()) data.transcricaoApiKey = body.transcricaoApiKey.trim();
  if (typeof body.transcricaoProvedor === 'string' && ['groq'].includes(body.transcricaoProvedor)) data.transcricaoProvedor = body.transcricaoProvedor;
  if (typeof body.ponteUrl === 'string') {
    const url = body.ponteUrl.trim();
    if (url && !/^https:\/\/[^\s]+$/i.test(url)) return NextResponse.json({ error: 'A URL do serviço do WhatsApp precisa começar com https://' }, { status: 400 });
    data.ponteUrl = url || null;
  }
  if (typeof body.textoExterno === 'string') data.textoExterno = body.textoExterno.slice(0, 4000);
  if (typeof body.lembreteHorarios === 'string') {
    const h = body.lembreteHorarios.split(',').map((x: string) => x.trim()).filter(Boolean);
    if (!h.length || h.some((x: string) => !/^([01]\d|2[0-3]):[0-5]\d$/.test(x))) {
      return NextResponse.json({ error: 'Horários no formato HH:MM, separados por vírgula (ex.: 08:00,14:00).' }, { status: 400 });
    }
    data.lembreteHorarios = h.join(',');
  }
  if (typeof body.lembreteDias === 'string') {
    const d = body.lembreteDias.split(',').map((x: string) => x.trim()).filter(Boolean);
    if (!d.length || d.some((x: string) => !/^\d{1,2}$/.test(x))) {
      return NextResponse.json({ error: 'Antecedência em dias, separados por vírgula (ex.: 0,1,3).' }, { status: 400 });
    }
    data.lembreteDias = d.join(',');
  }
  if (typeof body.lembreteDestino === 'string') {
    const d = body.lembreteDestino.split(',').filter((x: string) => ['ADMIN', 'OPERADOR'].includes(x));
    data.lembreteDestino = d.join(',') || 'ADMIN';
  }

  // Números: lista completa (admin + operadores). Substitui a lista salva.
  let contatos: { telefone: string; nome: string; papel: string }[] | null = null;
  if (Array.isArray(body.contatos)) {
    contatos = [];
    const vistos = new Set<string>();
    for (const c of body.contatos) {
      const nome = String(c?.nome ?? '').trim();
      const bruto = String(c?.telefone ?? '').trim();
      if (!nome && !bruto) continue;
      const telefone = normalizarTelefone(bruto);
      const papel = c?.papel === 'ADMIN' ? 'ADMIN' : 'OPERADOR';
      if (!telefone) return NextResponse.json({ error: `Telefone inválido: "${bruto || nome}". Use DDD + número, ex.: (99) 98139-2210.` }, { status: 400 });
      if (!nome) return NextResponse.json({ error: `Informe o nome de quem usa o número ${telefone}.` }, { status: 400 });
      if (vistos.has(telefone)) return NextResponse.json({ error: `O número ${telefone} está repetido.` }, { status: 400 });
      vistos.add(telefone);
      contatos.push({ telefone, nome: nome.slice(0, 80), papel });
    }
    if (contatos.filter(c => c.papel === 'ADMIN').length > 1) {
      return NextResponse.json({ error: 'Cadastre só um número de administrador.' }, { status: 400 });
    }
  }

  // Grupos acompanhados: lista completa dos marcados no painel
  let grupos: { jid: string; nome: string }[] | null = null;
  if (Array.isArray(body.grupos)) {
    grupos = body.grupos
      .filter((g: any) => typeof g?.jid === 'string' && g.jid.endsWith('@g.us'))
      .slice(0, 50)
      .map((g: any) => ({ jid: g.jid, nome: String(g.nome ?? g.jid).slice(0, 120) }));
  }

  await lerConfig(); // garante a linha padrão
  await prisma.$transaction(async tx => {
    if (Object.keys(data).length) await tx.meninaConfig.update({ where: { id: 'default' }, data });
    if (grupos) {
      await tx.meninaGrupo.deleteMany({ where: { jid: { notIn: grupos.map(g => g.jid) } } });
      for (const g of grupos) {
        await tx.meninaGrupo.upsert({ where: { jid: g.jid }, update: { nome: g.nome, ativo: true }, create: { jid: g.jid, nome: g.nome } });
      }
    }
    if (contatos) {
      await tx.meninaContato.deleteMany({});
      if (contatos.length) await tx.meninaContato.createMany({ data: contatos });
    }
  });

  return NextResponse.json({ ok: true });
}
