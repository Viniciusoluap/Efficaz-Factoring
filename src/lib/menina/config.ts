import { createHash, randomBytes, timingSafeEqual } from 'crypto';
import { prisma } from '@/lib/prisma';
import { MOTORES, tabelaPrecos } from './precos';

export const TEXTO_EXTERNO_PADRAO = `Olá! Aqui é a Menina, assistente da Efficaz Factoring.

Somos uma empresa de fomento mercantil (factoring) em Imperatriz – MA. Trabalhamos com antecipação de duplicatas, compra de títulos e cheques, capital de giro e gestão de cobrança: você vende a prazo e recebe à vista, com análise personalizada e processo ágil.

Para analisarmos o seu cadastro, precisamos de:
• Contrato social (e última alteração) e cartão CNPJ
• RG/CPF e comprovante de residência dos sócios
• Comprovante de endereço da empresa
• Faturamento dos últimos 12 meses
• Exemplos dos títulos que deseja antecipar

Um atendente da nossa equipe vai entrar em contato com você.`;

/** Lê a configuração da Menina (cria a padrão se não existir) */
export async function lerConfig() {
  const existente = await prisma.meninaConfig.findUnique({ where: { id: 'default' } });
  if (existente) return existente;
  return prisma.meninaConfig.create({ data: { id: 'default' } });
}

/** Versão segura para o navegador: nunca devolve chaves nem tokens */
export function configPublica(c: Awaited<ReturnType<typeof lerConfig>>) {
  return {
    ativa: c.ativa,
    modelo: c.modelo,
    esforco: c.esforco,
    precos: tabelaPrecos(c.precos),
    motores: MOTORES.map(({ id, nome, descricao, preco }) => ({ id, nome, descricao, precoTabela: preco })),
    anthropicConfigurada: !!c.anthropicApiKey,
    transcricaoProvedor: c.transcricaoProvedor,
    transcricaoConfigurada: !!c.transcricaoApiKey,
    ponteConfigurada: !!c.ponteTokenHash,
    ponteUrl: c.ponteUrl ?? '',
    whatsappStatus: c.whatsappStatus ?? 'desconectado',
    whatsappNumero: c.whatsappNumero ?? null,
    whatsappQr: c.whatsappQr ?? null,
    whatsappCodigo: c.whatsappCodigo ?? null,
    whatsappCodigoErro: c.whatsappCodigoErro ?? null,
    whatsappAtualizadoEm: c.whatsappAtualizadoEm,
    whatsappCaiuEm: c.whatsappCaiuEm,
    // A ponte manda status a cada 20 s; sem notícia há 90 s = serviço do Railway fora do ar
    ponteOnline: !!c.whatsappAtualizadoEm && Date.now() - new Date(c.whatsappAtualizadoEm).getTime() < 90_000,
    whatsappGrupos: Array.isArray(c.whatsappGrupos) ? (c.whatsappGrupos as { jid: string; nome: string }[]) : [],
    textoExterno: c.textoExterno ?? TEXTO_EXTERNO_PADRAO,
    lembreteHorarios: c.lembreteHorarios,
    lembreteDias: c.lembreteDias,
    lembreteDestino: c.lembreteDestino,
  };
}

/**
 * Normaliza telefone para E.164 (+55…). Aceita (99) 98139-2210, 99981392210, +55 99 9…, 5599….
 * Devolve null se não parecer um telefone válido.
 */
export function normalizarTelefone(entrada: string): string | null {
  const bruto = String(entrada ?? '').trim();
  let d = bruto.replace(/\D/g, '');
  if (!d) return null;
  if (bruto.startsWith('+')) {
    return d.length >= 10 && d.length <= 15 ? `+${d}` : null;
  }
  if (d.startsWith('00')) d = d.slice(2);
  // Número brasileiro sem DDI: DDD (2) + 8 ou 9 dígitos
  if (d.length === 10 || d.length === 11) d = `55${d}`;
  if (d.startsWith('55') && (d.length === 12 || d.length === 13)) return `+${d}`;
  return d.length >= 10 && d.length <= 15 ? `+${d}` : null;
}

/**
 * Variantes do mesmo celular brasileiro com e sem o 9º dígito
 * (o WhatsApp às vezes entrega o número antigo, sem o 9).
 */
export function variantesTelefone(e164: string): string[] {
  const d = e164.replace(/\D/g, '');
  const v = new Set([`+${d}`]);
  if (d.startsWith('55') && d.length === 13 && d[4] === '9') v.add(`+${d.slice(0, 4)}${d.slice(5)}`);
  if (d.startsWith('55') && d.length === 12) v.add(`+${d.slice(0, 4)}9${d.slice(4)}`);
  return Array.from(v);
}

// ─── Token da ponte (Railway ↔ sistema) ──────────────────────────────────────

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function gerarTokenPonte(): string {
  return `mna_${randomBytes(32).toString('base64url')}`;
}

/** Confere o Authorization: Bearer da ponte contra o hash salvo (comparação em tempo constante) */
export async function tokenPonteValido(authorization: string | null): Promise<boolean> {
  const token = (authorization ?? '').replace(/^Bearer\s+/i, '').trim();
  if (!token) return false;
  const c = await prisma.meninaConfig.findUnique({ where: { id: 'default' }, select: { ponteTokenHash: true } });
  if (!c?.ponteTokenHash) return false;
  const a = Buffer.from(hashToken(token), 'hex');
  const b = Buffer.from(c.ponteTokenHash, 'hex');
  return a.length === b.length && timingSafeEqual(a, b);
}
