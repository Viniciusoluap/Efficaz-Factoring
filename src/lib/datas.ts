/**
 * Datas no fuso de Brasília. O servidor (Vercel) roda em UTC e o celular do usuário em UTC-3:
 * tudo que depende de "que dia é hoje" ou mostra hora passa por aqui, para dar o mesmo
 * resultado no servidor e no navegador.
 */
export const FUSO_BR = 'America/Sao_Paulo';

const fmtDia = new Intl.DateTimeFormat('en-CA', { timeZone: FUSO_BR, year: 'numeric', month: '2-digit', day: '2-digit' });
const fmtDataBR = new Intl.DateTimeFormat('pt-BR', { timeZone: FUSO_BR, day: '2-digit', month: '2-digit', year: 'numeric' });
const fmtHoraBR = new Intl.DateTimeFormat('pt-BR', { timeZone: FUSO_BR, hour: '2-digit', minute: '2-digit', hour12: false });

/** 'yyyy-MM-dd' do dia, em Brasília, do instante informado */
export function diaBR(d: Date | string | number): string {
  return fmtDia.format(new Date(d));
}

/** 'yyyy-MM-dd' de hoje em Brasília */
export function hojeBR(): string {
  return diaBR(new Date());
}

/** Diferença de offset (minutos) entre UTC e Brasília num instante — Brasília não tem horário de verão desde 2019 */
function offsetBRMin(instante: Date): number {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: FUSO_BR, hour12: false, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
    }).formatToParts(instante).map(x => [x.type, x.value]),
  );
  const comoUTC = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second);
  return Math.round((instante.getTime() - comoUTC) / 60000);
}

/** Instante UTC da meia-noite de Brasília do dia 'yyyy-MM-dd' */
export function inicioDoDiaBR(dia: string): Date {
  const [a, m, d] = dia.split('-').map(Number);
  const aproximado = new Date(Date.UTC(a, m - 1, d, 3, 0, 0));
  return new Date(Date.UTC(a, m - 1, d) + offsetBRMin(aproximado) * 60000);
}

/** Soma dias a um 'yyyy-MM-dd' (sem passar por fuso) */
export function somarDias(dia: string, n: number): string {
  const [a, m, d] = dia.split('-').map(Number);
  return new Date(Date.UTC(a, m - 1, d + n)).toISOString().slice(0, 10);
}

/** Dias corridos entre dois 'yyyy-MM-dd' (b − a) */
export function diasEntre(a: string, b: string): number {
  const ta = Date.UTC(+a.slice(0, 4), +a.slice(5, 7) - 1, +a.slice(8, 10));
  const tb = Date.UTC(+b.slice(0, 4), +b.slice(5, 7) - 1, +b.slice(8, 10));
  return Math.round((tb - ta) / 86400000);
}

/** Início (inclusivo) e fim (exclusivo) do mês civil de Brasília, em UTC */
export function limitesMesBR(ano: number, mes: number): { inicio: Date; fim: Date } {
  const inicio = inicioDoDiaBR(`${ano}-${String(mes).padStart(2, '0')}-01`);
  const proxAno = mes === 12 ? ano + 1 : ano;
  const proxMes = mes === 12 ? 1 : mes + 1;
  const fim = inicioDoDiaBR(`${proxAno}-${String(proxMes).padStart(2, '0')}-01`);
  return { inicio, fim };
}

/** Limites do ano civil de Brasília */
export function limitesAnoBR(ano: number): { inicio: Date; fim: Date } {
  return { inicio: inicioDoDiaBR(`${ano}-01-01`), fim: inicioDoDiaBR(`${ano + 1}-01-01`) };
}

/** dd/MM/yyyy em Brasília */
export function formatarDataBR(d: Date | string | number): string {
  return fmtDataBR.format(new Date(d));
}

/** dd/MM/yyyy às HH:mm em Brasília */
export function formatarDataHoraBR(d: Date | string | number, separador = ' às '): string {
  const dt = new Date(d);
  return `${fmtDataBR.format(dt)}${separador}${fmtHoraBR.format(dt)}`;
}

// ── Feriados nacionais bancários ────────────────────────────────────────────

/** Domingo de Páscoa (algoritmo de Meeus/Jones/Butcher), como 'yyyy-MM-dd' */
function pascoa(ano: number): string {
  const a = ano % 19, b = Math.floor(ano / 100), c = ano % 100;
  const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31);
  const dia = ((h + l - 7 * m + 114) % 31) + 1;
  return `${ano}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;
}

const cacheFeriados = new Map<number, Set<string>>();

/** Feriados em que os bancos não compensam: nacionais fixos + Carnaval, Sexta-feira Santa e Corpus Christi */
export function feriadosNacionais(ano: number): Set<string> {
  const pronto = cacheFeriados.get(ano);
  if (pronto) return pronto;
  const fixos = ['01-01', '04-21', '05-01', '09-07', '10-12', '11-02', '11-15', '11-20', '12-25'].map(md => `${ano}-${md}`);
  const p = pascoa(ano);
  const moveis = [somarDias(p, -48), somarDias(p, -47), somarDias(p, -2), somarDias(p, 60)];
  const set = new Set([...fixos, ...moveis]);
  cacheFeriados.set(ano, set);
  return set;
}

/** O dia 'yyyy-MM-dd' é feriado bancário nacional? */
export function ehFeriado(dia: string): boolean {
  return feriadosNacionais(+dia.slice(0, 4)).has(dia);
}

const fmtDataLongaBR = new Intl.DateTimeFormat('pt-BR', { timeZone: FUSO_BR, day: '2-digit', month: 'long', year: 'numeric' });

/** "04 de dezembro de 2026 às 22:30" em Brasília */
export function formatarDataLongaHoraBR(d: Date | string | number): string {
  const dt = new Date(d);
  return `${fmtDataLongaBR.format(dt)} às ${fmtHoraBR.format(dt)}`;
}

/** "dd/MM HH:mm" em Brasília */
export function formatarDiaMesHoraBR(d: Date | string | number): string {
  const dt = new Date(d);
  return `${fmtDataBR.format(dt).slice(0, 5)} ${fmtHoraBR.format(dt)}`;
}

const fmtExtensoSemanaBR = new Intl.DateTimeFormat('pt-BR', { timeZone: FUSO_BR, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

/** "sexta-feira, 4 de dezembro de 2026" em Brasília */
export function formatarDataExtensoBR(d: Date | string | number): string {
  return fmtExtensoSemanaBR.format(new Date(d));
}
