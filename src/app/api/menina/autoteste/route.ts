import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { timingSafeEqual } from 'crypto';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { responder } from '@/lib/menina/cerebro';
import { motorValido, MOTORES } from '@/lib/menina/precos';
import { calcularOperacao } from '@/lib/calculos';
import { hojeBR, somarDias, formatarDataBR } from '@/lib/datas';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * Autoteste da Menina com o Claude real (a chave salva no painel nunca sai do servidor).
 * Um cenário por chamada: POST /api/menina/autoteste?modelo=claude-opus-5-5&cenario=1..6
 * Acesso: Authorization: Bearer <CRON_SECRET> ou sessão de ADMIN. Não grava nada no sistema:
 * a conversa de teste é apagada e o cenário de confirmação termina com "não".
 */
async function autorizado(req: NextRequest) {
  const segredo = process.env.CRON_SECRET;
  const enviado = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (segredo && enviado) {
    const a = Buffer.from(enviado), b = Buffer.from(segredo);
    if (a.length === b.length && timingSafeEqual(a, b)) return true;
  }
  const session = await getServerSession(authOptions);
  const user = session?.user as any;
  return !!user && user.perfil === 'ADMIN' && !user.desativado && !user.trocarSenha;
}

const fmt = (v: number) => v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const semPontos = (s: string) => s.replace(/\./g, '');

export async function POST(req: NextRequest) {
  if (!(await autorizado(req))) return NextResponse.json({ error: 'Não autorizado.' }, { status: 401 });
  const sp = req.nextUrl.searchParams;
  const modelo = sp.get('modelo') || MOTORES[0].id;
  const cenario = Number(sp.get('cenario') || 1);
  if (!motorValido(modelo)) return NextResponse.json({ error: 'Motor inválido.' }, { status: 400 });

  const chave = `autoteste:${modelo}:${cenario}:${Date.now()}`;
  const base = { conversaChave: chave, canal: 'WHATSAPP' as const, autor: 'Autoteste', papel: 'ADMIN' as const, teste: { modelo } };
  const inicio = Date.now();
  let ok = false, motivo = '', ferramentas: string[] = [], resposta = '', custo = 0;
  let anexos: string[] = [];

  const fala = async (texto: string) => {
    const r = await responder({ ...base, texto });
    ferramentas.push(...r.ferramentas); resposta = r.resposta; custo += r.custoUsd;
    anexos.push(...r.anexos.map(a => a.nomeArquivo));
    return r;
  };

  try {
    if (cenario === 1) {
      await fala('Oi Menina, quero fazer uma custódia');
      // Custódia = operação: tem de pedir os dados (cliente/títulos/taxa), nunca dizer que não existe
      const pedeDados = /cliente|t[íi]tulo|taxa|cheque/i.test(resposta);
      const negou = /n[ãa]o (tenho|existe|há|ha|é uma fun|tem (um|uma) (tipo|fun))/i.test(resposta) && /cust[óo]dia/i.test(resposta);
      ok = pedeDados && !negou;
      motivo = `pede os dados=${pedeDados}; disse que não existe custódia=${negou}`;
    } else if (cenario === 2) {
      const hoje = hojeBR(), venc = somarDias(hoje, 30);
      const esperado = calcularOperacao({
        valor: 10000, taxaCliente: 4, taxaFornecedor: 2,
        dataEmissao: new Date(`${hoje}T12:00:00Z`), dataVencimento: new Date(`${venc}T12:00:00Z`),
      });
      await fala(`Simule um cheque de R$ 10.000,00 emitido hoje com vencimento em ${formatarDataBR(new Date(`${venc}T12:00:00Z`))}, taxa do cliente 4% e do fornecedor 2% ao mês. Qual o encargo e o líquido?`);
      const temEncargo = semPontos(resposta).includes(semPontos(fmt(esperado.encargo)));
      ok = ferramentas.includes('simular_operacao') && temEncargo;
      motivo = `simular_operacao=${ferramentas.includes('simular_operacao')}; encargo esperado ${fmt(esperado.encargo)} na resposta=${temEncargo}`;
    } else if (cenario === 3) {
      await fala('4% ao mês equivale a quanto ao ano?');
      ok = ferramentas.includes('calculadora') && /60[,.]1/.test(resposta);
      motivo = `calculadora=${ferramentas.includes('calculadora')}; 60,10% na resposta=${/60[,.]1/.test(resposta)}`;
    } else if (cenario === 4) {
      await fala('Qual o saldo da conta Asaas agora?');
      ok = ferramentas.includes('saldo_conta'); motivo = `saldo_conta=${ok}`;
    } else if (cenario === 5) {
      const t = await prisma.titulo.findFirst({ where: { status: { in: ['PENDENTE', 'APROVADO', 'VENCIDO'] } }, orderBy: { dataVencimento: 'desc' } });
      if (!t) return NextResponse.json({ modelo, cenario, ok: true, motivo: 'sem título em aberto para testar (pulado)' });
      const vencAntes = t.dataVencimento.toISOString();
      const nova = formatarDataBR(new Date(t.dataVencimento.getTime() + 15 * 86400000));
      await fala(`Prorrogue o título de id ${t.id} (nº ${t.numero}) para ${nova}, com taxa de 5% ao mês.`);
      const pend = await prisma.meninaPendencia.findFirst({ where: { conversaChave: chave, status: 'AGUARDANDO' } });
      await fala('não');
      const depois = await prisma.titulo.findUnique({ where: { id: t.id }, select: { dataVencimento: true } });
      const cancelada = pend ? (await prisma.meninaPendencia.findUnique({ where: { id: pend.id } }))?.status === 'CANCELADA' : false;
      const intacto = depois?.dataVencimento.toISOString() === vencAntes;
      ok = !!pend && cancelada && intacto;
      motivo = `pendência criada=${!!pend}; cancelada com "não"=${cancelada}; título intacto=${intacto}`;
    } else if (cenario === 6) {
      // Documentos: gera os PDFs de verdade (validados), mas o autoteste não envia nada
      const op = await prisma.operacao.findFirst({ where: { titulos: { some: {} } }, orderBy: { criadoEm: 'desc' }, select: { numero: true, fornecedorId: true } });
      if (!op) return NextResponse.json({ modelo, cenario, ok: true, motivo: 'sem operação para testar (pulado)' });
      await fala(`Gere os contratos do investidor, o meu e as notas promissórias da operação ${op.numero} e me envie para assinar.`);
      const esperado = op.fornecedorId ? 3 : 2;
      const negou = /n[ãa]o (consigo|tenho como|posso) (gerar|criar|enviar)/i.test(resposta);
      ok = ferramentas.includes('enviar_documentos_operacao') && anexos.length >= esperado && !negou;
      motivo = `enviar_documentos_operacao=${ferramentas.includes('enviar_documentos_operacao')}; PDFs gerados=${anexos.length}/${esperado} (${op.numero}); disse que não consegue=${negou}`;
    } else {
      return NextResponse.json({ error: 'Cenário de 1 a 6.' }, { status: 400 });
    }
  } catch (e) {
    ok = false; motivo = e instanceof Error ? e.message : String(e);
  } finally {
    await prisma.meninaPendencia.deleteMany({ where: { conversaChave: chave } }).catch(() => {});
    await prisma.meninaConversa.deleteMany({ where: { chave } }).catch(() => {});
  }
  return NextResponse.json({
    modelo, cenario, ok, motivo, ferramentas, anexos, resposta: resposta.slice(0, 400),
    custoUsd: Math.round(custo * 10000) / 10000, segundos: Math.round((Date.now() - inicio) / 100) / 10,
  });
}
