import { requireRole, INTERNOS, SO_ADMIN } from '@/lib/auth';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';

export const runtime = 'nodejs';

// Segredos e campos do antigo C6 (substituído pelo Asaas) nunca saem do servidor
const CAMPOS_OCULTOS = [
  'c6BankAccessToken', 'c6BankWebhookSecret', 'c6BankPersonId', 'c6BankSandbox', 'whatsappApiKey',
  'asaasApiKey', 'asaasWebhookToken', 'asaasWebhookId',
] as const;

// Nunca devolve segredos ao navegador: só indica se estão configurados
function semSegredos(cfg: any) {
  if (!cfg) return null;
  const pub: any = { ...cfg };
  for (const k of CAMPOS_OCULTOS) delete pub[k];
  pub.asaasConfigurado = !!cfg.asaasApiKey;
  pub.asaasWebhookConfigurado = !!(cfg.asaasWebhookToken && cfg.asaasWebhookId);
  return pub;
}

async function lerConfig() {
  const rows = await prisma.$queryRaw<any[]>`SELECT * FROM configuracoes WHERE id = 'default'`;
  return rows[0] ?? null;
}

// Leitura liberada à equipe interna (PDFs usam os dados da empresa); escrita só ADMIN
export async function GET() {
  const session = await requireRole(INTERNOS);
  if (session instanceof NextResponse) return session;

  try {
    return NextResponse.json(semSegredos(await lerConfig()));
  } catch {
    return NextResponse.json(null);
  }
}

export async function POST(req: NextRequest) {
  const session = await requireRole(SO_ADMIN);
  if (session instanceof NextResponse) return session;

  try {
    const body = await req.json();
    const {
      nomeEmpresa, cnpj, emailSistema, telefone, endereco,
      taxaMinimaFiscal, aliquotaImposto,
      aliquotaPIS, aliquotaCOFINS, aliquotaIRPJ,
      aliquotaCSLL, aliquotaISS, aliquotaIOF,
      asaasApiKey, asaasSandbox, removerAsaasApiKey,
    } = body;

    // Aceita 0 como valor válido; só usa o padrão quando o campo vem vazio/inválido
    const num = (v: unknown, padrao: number) => {
      const n = parseFloat(String(v ?? '').replace(',', '.'));
      return Number.isFinite(n) && n >= 0 ? n : padrao;
    };
    const tMF = num(taxaMinimaFiscal, 0.5);
    const tAI = num(aliquotaImposto, 38.63);
    const tPIS = num(aliquotaPIS, 1.65);
    const tCOFINS = num(aliquotaCOFINS, 7.6);
    const tIRPJ = num(aliquotaIRPJ, 15);
    const tCSLL = num(aliquotaCSLL, 9);
    const tISS = num(aliquotaISS, 5);
    const tIOF = num(aliquotaIOF, 0.38);

    let atual: any = null;
    try { atual = await lerConfig(); } catch {}

    const nome = nomeEmpresa || 'Efficaz Factoring';
    const cnpjVal = cnpj || null;
    const emailVal = emailSistema || null;
    const telVal = telefone || null;
    const endVal = endereco || null;
    // Segredo enviado vazio = manter o valor atual (a tela nunca recebe o valor salvo)
    const chaveNova = typeof asaasApiKey === 'string' ? asaasApiKey.trim() : '';
    const asaasKey = removerAsaasApiKey === true ? null : chaveNova || atual?.asaasApiKey || null;
    const asaasSand = asaasSandbox === true;
    // Trocou a chave ou o ambiente: o aviso de pagamento precisa ser ativado de novo na conta certa
    const mudouConta = (chaveNova && chaveNova !== atual?.asaasApiKey) || removerAsaasApiKey === true
      || asaasSand !== Boolean(atual?.asaasSandbox);
    const whToken = mudouConta ? null : atual?.asaasWebhookToken ?? null;
    const whId = mudouConta ? null : atual?.asaasWebhookId ?? null;

    // Raw SQL: inclui atualizadoEm (NOT NULL @updatedAt sem default no PostgreSQL)
    await prisma.$executeRaw`
      INSERT INTO configuracoes (
        id, "taxaMinimaFiscal", "aliquotaImposto", "nomeEmpresa", "cnpj", "emailSistema",
        "telefone", "endereco", "aliquotaPIS", "aliquotaCOFINS", "aliquotaIRPJ",
        "aliquotaCSLL", "aliquotaISS", "aliquotaIOF",
        "asaasApiKey", "asaasSandbox", "asaasWebhookToken", "asaasWebhookId",
        "atualizadoEm"
      )
      VALUES (
        'default', ${tMF}, ${tAI}, ${nome}, ${cnpjVal}, ${emailVal},
        ${telVal}, ${endVal}, ${tPIS}, ${tCOFINS}, ${tIRPJ},
        ${tCSLL}, ${tISS}, ${tIOF},
        ${asaasKey}, ${asaasSand}, ${whToken}, ${whId},
        NOW()
      )
      ON CONFLICT (id) DO UPDATE SET
        "taxaMinimaFiscal" = ${tMF},
        "aliquotaImposto" = ${tAI},
        "nomeEmpresa" = ${nome},
        "cnpj" = ${cnpjVal},
        "emailSistema" = ${emailVal},
        "telefone" = ${telVal},
        "endereco" = ${endVal},
        "aliquotaPIS" = ${tPIS},
        "aliquotaCOFINS" = ${tCOFINS},
        "aliquotaIRPJ" = ${tIRPJ},
        "aliquotaCSLL" = ${tCSLL},
        "aliquotaISS" = ${tISS},
        "aliquotaIOF" = ${tIOF},
        "asaasApiKey" = ${asaasKey},
        "asaasSandbox" = ${asaasSand},
        "asaasWebhookToken" = ${whToken},
        "asaasWebhookId" = ${whId},
        "atualizadoEm" = NOW()
    `;

    let saved = null;
    try { saved = semSegredos(await lerConfig()); } catch {}
    return NextResponse.json(saved ?? { id: 'default', taxaMinimaFiscal: tMF, aliquotaImposto: tAI });
  } catch (err) {
    console.error('[PUT /api/configuracoes]', err);
    return NextResponse.json({ error: 'Erro ao salvar configurações.' }, { status: 500 });
  }
}
