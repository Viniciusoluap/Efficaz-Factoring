/**
 * Rotina de lembretes da Menina (chamada pela ponte do WhatsApp a cada 5 minutos).
 * - Nos horários do painel (padrão 08:00 e 14:00, Brasília): títulos vencendo (hoje/1/3 dias) e
 *   títulos vencidos ainda em aberto, perguntando "já recebeu?" — SIM dá baixa.
 * - A qualquer hora: lembretes pontuais que chegaram na hora.
 * Nada se repete no mesmo dia (MeninaAviso guarda o que já foi enviado).
 */
import { TituloStatus } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { hojeBR, diaBR, diasEntre, formatarDataBR } from '@/lib/datas';
import { arredondar } from '@/lib/calculos';
import { lerConfig } from './config';
import { chaveContato } from './whatsapp';
import { VALIDADE_PENDENCIA_MS } from './acoes';

const ABERTOS: TituloStatus[] = [TituloStatus.PENDENTE, TituloStatus.APROVADO, TituloStatus.VENCIDO];
const TIPO: Record<string, string> = { CHEQUE: 'Cheque', BOLETO: 'Boleto', PROMISSORIA: 'Promissória' };
const real = (v: number) => `R$ ${v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const MAX_LISTA = 15;

const fmtHora = new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit', hour12: false });

/** Marca uma chave como enviada; devolve false se já existia */
async function marcar(chave: string): Promise<boolean> {
  const r = await prisma.meninaAviso.createMany({ data: [{ chave }], skipDuplicates: true });
  return r.count === 1;
}

export interface Envio { para: string; texto: string }

async function registrarEnvio(telefone: string, nome: string, texto: string) {
  const chave = chaveContato(telefone);
  const conversa = await prisma.meninaConversa.upsert({
    where: { chave },
    update: { atualizadoEm: new Date() },
    create: { chave, canal: 'WHATSAPP', titulo: nome },
  });
  await prisma.meninaMensagem.create({ data: { conversaId: conversa.id, papel: 'assistant', autor: 'Menina', texto } });
}

function linhaTitulo(t: any) {
  const pago = (t.pagamentos ?? []).reduce((s: number, p: any) => s + Number(p.valor), 0);
  const saldo = arredondar(Number(t.valor) - pago);
  const quem = t.cliente?.nome ? ` (cliente ${t.cliente.nome})` : '';
  return `${TIPO[t.tipo] ?? t.tipo} nº ${t.numero} de ${t.emitenteNome}${quem} — ${real(saldo)}${saldo < Number(t.valor) ? ' de saldo' : ''}`;
}

export async function rodarLembretes(agora = new Date()): Promise<{ enviar: Envio[]; rodouHorario: string | null }> {
  const config = await lerConfig();
  const enviar: Envio[] = [];
  if (!config.ativa) return { enviar, rodouHorario: null };

  const hoje = hojeBR();
  const horaAgora = fmtHora.format(agora);
  const papeis = config.lembreteDestino.split(',').filter(Boolean);
  const destinatarios = await prisma.meninaContato.findMany({ where: { ativo: true, papel: { in: papeis } } });

  // ─── Lembretes pontuais ───
  const pontuais = await prisma.meninaLembrete.findMany({ where: { enviadoEm: null, quando: { lte: agora } }, take: 50 });
  for (const l of pontuais) {
    const marcou = await prisma.meninaLembrete.updateMany({ where: { id: l.id, enviadoEm: null }, data: { enviadoEm: agora } });
    if (!marcou.count) continue;
    for (const tel of l.destinos.split(',').filter(Boolean)) {
      const texto = `⏰ Lembrete (pedido por ${l.criadoPor}):\n${l.texto}`;
      enviar.push({ para: tel, texto });
      const c = await prisma.meninaContato.findUnique({ where: { telefone: tel } });
      await registrarEnvio(tel, c?.nome ?? tel, texto);
    }
  }

  // ─── Rotina dos horários ───
  const horarios = config.lembreteHorarios.split(',').map(h => h.trim()).filter(Boolean).sort();
  const devidos = horarios.filter(h => h <= horaAgora);
  if (!devidos.length || !destinatarios.length) return { enviar, rodouHorario: null };
  const ultimo = devidos[devidos.length - 1];
  // Marca todos os horários já passados (se o serviço ficou fora, roda só uma vez)
  let novo = false;
  for (const h of devidos) if (await marcar(`horario:${hoje}:${h}`)) novo = true;
  if (!novo) return { enviar, rodouHorario: null };

  const titulos = await prisma.titulo.findMany({
    where: { status: { in: ABERTOS } },
    orderBy: [{ dataVencimento: 'asc' }, { valor: 'desc' }],
    include: { cliente: { select: { nome: true } }, pagamentos: { select: { valor: true } } },
  });
  const dias = config.lembreteDias.split(',').map(Number).filter(n => Number.isFinite(n) && n >= 0);
  const comDias = titulos.map(t => ({ t, d: diasEntre(hoje, diaBR(t.dataVencimento)) }));

  // 1) Vencendo hoje / em N dias — só os que ainda não foram avisados hoje
  const vencendo: { t: any; d: number }[] = [];
  for (const x of comDias.filter(x => x.d >= 0 && dias.includes(x.d))) {
    if (await marcar(`vencendo:${x.t.id}:${hoje}`)) vencendo.push(x);
  }
  // 2) Vencidos em aberto — pergunta "já recebeu?" uma vez por dia
  const vencidos: any[] = [];
  for (const x of comDias.filter(x => x.d < 0)) {
    if (await marcar(`vencido:${x.t.id}:${hoje}`)) vencidos.push(x.t);
  }

  const rotulo = (d: number) => (d === 0 ? 'Vencem hoje' : d === 1 ? 'Vencem amanhã' : `Vencem em ${d} dias`);
  let msgVencendo = '';
  if (vencendo.length) {
    const grupos = Array.from(new Set(vencendo.map(x => x.d))).sort((a, b) => a - b);
    const partes = grupos.map(d => {
      const l = vencendo.filter(x => x.d === d);
      const total = l.reduce((s, x) => s + Number(x.t.valor), 0);
      return `*${rotulo(d)}* (${l.length} · ${real(arredondar(total))}):\n` +
        l.slice(0, MAX_LISTA).map(x => `• ${linhaTitulo(x.t)}`).join('\n') +
        (l.length > MAX_LISTA ? `\n… e mais ${l.length - MAX_LISTA}` : '');
    });
    msgVencendo = `📅 Bom dia! Agenda de vencimentos:\n\n${partes.join('\n\n')}`;
    if (ultimo >= '12:00') msgVencendo = msgVencendo.replace('Bom dia! ', '');
  }

  let msgVencidos = '';
  const lote = vencidos.slice(0, MAX_LISTA);
  if (lote.length) {
    if (lote.length === 1) {
      const t = lote[0];
      msgVencidos = `⚠️ O ${linhaTitulo(t)} venceu em ${formatarDataBR(t.dataVencimento)} e ainda está em aberto.\nJá recebeu? Responda *SIM* para eu dar baixa, ou *NÃO*.`;
    } else {
      msgVencidos = `⚠️ Estes títulos venceram e ainda estão em aberto:\n` +
        lote.map((t, i) => `${i + 1}. ${linhaTitulo(t)} — venceu em ${formatarDataBR(t.dataVencimento)}`).join('\n') +
        (vencidos.length > lote.length ? `\n… e mais ${vencidos.length - lote.length} (veja em Vencimentos)` : '') +
        `\n\nJá recebeu? Responda *SIM* para eu dar baixa em todos da lista, *NÃO*, ou me diga quais já recebeu.`;
    }
  }

  for (const c of destinatarios) {
    if (msgVencendo) {
      enviar.push({ para: c.telefone, texto: msgVencendo });
      await registrarEnvio(c.telefone, c.nome, msgVencendo);
    }
    if (msgVencidos) {
      enviar.push({ para: c.telefone, texto: msgVencidos });
      await registrarEnvio(c.telefone, c.nome, msgVencidos);
      // Pendência de baixa para quem recebeu: "SIM" executa a baixa desses títulos
      const chave = chaveContato(c.telefone);
      await prisma.meninaPendencia.updateMany({ where: { conversaChave: chave, status: 'AGUARDANDO' }, data: { status: 'CANCELADA' } });
      await prisma.meninaPendencia.create({
        data: {
          conversaChave: chave,
          solicitante: c.nome,
          acao: 'dar_baixa_titulo',
          parametros: { tituloIds: lote.map(t => t.id) },
          resumo: `Dar baixa (LIQUIDADO) por recebimento em:\n${lote.map(t => `• ${linhaTitulo(t)}`).join('\n')}`,
          // Lembrete de vencido vale até o fim do dia (mais que os 30 min das ações pedidas)
          expiraEm: new Date(Math.max(Date.now() + VALIDADE_PENDENCIA_MS, Date.now() + 10 * 60 * 60 * 1000)),
        },
      });
    }
  }
  await prisma.meninaAcao.create({
    data: {
      ferramenta: 'lembretes',
      solicitante: 'Rotina automática',
      canal: 'WHATSAPP',
      parametros: { horario: ultimo, dia: hoje },
      resultado: { vencendo: vencendo.length, vencidos: vencidos.length, destinatarios: destinatarios.length },
      sucesso: true,
    },
  }).catch(() => {});
  return { enviar, rodouHorario: ultimo };
}
