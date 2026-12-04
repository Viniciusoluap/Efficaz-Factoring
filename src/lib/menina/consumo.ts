import { prisma } from '@/lib/prisma';
import { hojeBR, inicioDoDiaBR, limitesMesBR, somarDias } from '@/lib/datas';
import { MOTORES, custoUsd, tabelaPrecos } from './precos';

// Sem histórico, a estimativa usa uma conversa típica (mensagem + 1–2 consultas ao sistema)
const TURNO_TIPICO = { entrada: 3000, saida: 900, cacheLeitura: 14000, cacheEscrita: 1500 };
const TURNOS_DIA_PADRAO = 100;

/** Consumo de hoje e do mês, média por mensagem e estimativa mensal para cada motor */
export async function resumoConsumo(precosEditados: unknown) {
  const precos = tabelaPrecos(precosEditados);
  const hoje = hojeBR();
  const inicioHoje = inicioDoDiaBR(hoje);
  const { inicio: inicioMes } = limitesMesBR(+hoje.slice(0, 4), +hoje.slice(5, 7));
  const inicio30 = inicioDoDiaBR(somarDias(hoje, -30));

  const agregar = (desde: Date) =>
    prisma.meninaConsumo.aggregate({
      where: { criadoEm: { gte: desde } },
      _sum: { custoUsd: true, entrada: true, saida: true, cacheLeitura: true, cacheEscrita: true },
      _count: { id: true },
    });
  const [dia, mes, ultimos30, porModelo, primeiro] = await Promise.all([
    agregar(inicioHoje),
    agregar(inicioMes),
    agregar(inicio30),
    prisma.meninaConsumo.groupBy({
      by: ['modelo'],
      where: { criadoEm: { gte: inicioMes } },
      _sum: { custoUsd: true, entrada: true, saida: true },
      _count: { id: true },
    }),
    prisma.meninaConsumo.findFirst({ where: { criadoEm: { gte: inicio30 } }, orderBy: { criadoEm: 'asc' }, select: { criadoEm: true } }),
  ]);

  const turnos = ultimos30._count.id;
  const comHistorico = turnos >= 5;
  const media = comHistorico
    ? {
        entrada: Number(ultimos30._sum.entrada ?? 0) / turnos,
        saida: Number(ultimos30._sum.saida ?? 0) / turnos,
        cacheLeitura: Number(ultimos30._sum.cacheLeitura ?? 0) / turnos,
        cacheEscrita: Number(ultimos30._sum.cacheEscrita ?? 0) / turnos,
      }
    : TURNO_TIPICO;
  let turnosPorDia = TURNOS_DIA_PADRAO;
  if (comHistorico && primeiro) {
    const dias = Math.max(1, (Date.now() - primeiro.criadoEm.getTime()) / 86400000);
    turnosPorDia = Math.max(1, Math.round(turnos / Math.min(30, dias)));
  }

  const estimativas = MOTORES.map(m => {
    const porTurno = custoUsd(media, precos[m.id]);
    return { modelo: m.id, nome: m.nome, porMensagemUsd: porTurno, mensalUsd: Math.round(porTurno * turnosPorDia * 30 * 100) / 100 };
  });

  return {
    hoje: { custoUsd: Number(dia._sum.custoUsd ?? 0), mensagens: dia._count.id },
    mes: { custoUsd: Number(mes._sum.custoUsd ?? 0), mensagens: mes._count.id },
    mediaPorMensagemUsd: mes._count.id ? Number(mes._sum.custoUsd ?? 0) / mes._count.id : 0,
    porModelo: porModelo.map(p => ({
      modelo: p.modelo, custoUsd: Number(p._sum.custoUsd ?? 0), mensagens: p._count.id,
      entrada: p._sum.entrada ?? 0, saida: p._sum.saida ?? 0,
    })),
    estimativa: {
      base: comHistorico ? 'média observada nos últimos 30 dias' : `conversa típica, ${TURNOS_DIA_PADRAO} mensagens por dia (ainda sem histórico)`,
      mensagensPorDia: turnosPorDia,
      motores: estimativas,
    },
  };
}
