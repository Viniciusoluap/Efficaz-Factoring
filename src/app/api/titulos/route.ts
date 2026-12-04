import { NextRequest, NextResponse } from 'next/server';
import { INTERNOS, SO_ADMIN, requireRole } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { calcularOperacao, calcularFiscal, impostoDoTitulo, validarTaxas } from '@/lib/calculos';

// Dates from input are YYYY-MM-DD strings. Using UTC noon prevents timezone-shift
// when the server runs in a non-UTC locale (e.g. UTC-3 would shift midnight to prev day).
const parseDate = (s: string) => new Date(s.includes('T') ? s : s + 'T12:00:00.000Z');
// Aceita vírgula decimal ("3,5") e recusa texto inválido
const parseNum = (v: unknown) => {
  const n = parseFloat(String(v ?? '').replace(',', '.'));
  return Number.isFinite(n) ? n : NaN;
};

async function lerConfigFiscal() {
  try {
    const rows = await prisma.$queryRaw<any[]>`SELECT "taxaMinimaFiscal", "aliquotaImposto" FROM configuracoes WHERE id = 'default'`;
    return rows[0] ?? null;
  } catch { return null; }
}

export async function GET() {
  const session = await requireRole(INTERNOS);
  if (session instanceof NextResponse) return session;

  const titulos = await prisma.titulo.findMany({
    orderBy: [{ dataVencimento: 'asc' }, { valor: 'asc' }],
    include: { cliente: true, fornecedor: true },
  });
  // Imposto sempre com a configuração atual (mesma regra das telas e relatórios)
  const config = await lerConfigFiscal();
  return NextResponse.json(titulos.map(t => {
    const f = impostoDoTitulo(t, config);
    return { ...t, impostoProvisao: f.imposto, spreadLiquido: f.spreadLiquido, baseEspelho: f.baseEspelho };
  }));
}

export async function POST(req: NextRequest) {
  const session = await requireRole(INTERNOS);
  if (session instanceof NextResponse) return session;

  try {
    const body = await req.json();
    const {
      tipo, numero, emitenteCpfCnpj, emitenteNome,
      sacadoCpfCnpj, sacadoNome, dataEmissao, dataVencimento,
      valor, taxaCliente, taxaFornecedor,
      clienteId, fornecedorId, observacoes,
    } = body;

    if (!tipo || !numero || !emitenteCpfCnpj || !emitenteNome || !sacadoCpfCnpj ||
        !sacadoNome || !dataEmissao || !dataVencimento || !valor || !taxaCliente || !taxaFornecedor) {
      return NextResponse.json({ error: 'Campos obrigatórios ausentes.' }, { status: 400 });
    }

    const dEmissao = parseDate(String(dataEmissao));
    const dVencimento = parseDate(String(dataVencimento));
    const vValor = parseNum(valor);
    const vTaxaCliente = parseNum(taxaCliente);
    const vTaxaFornecedor = parseNum(taxaFornecedor);
    if (!(vValor > 0) || !(vTaxaCliente >= 0) || !(vTaxaFornecedor >= 0)
        || isNaN(dEmissao.getTime()) || isNaN(dVencimento.getTime())) {
      return NextResponse.json({ error: 'Valor, taxas ou datas inválidos.' }, { status: 400 });
    }
    const erroTaxa = validarTaxas(vTaxaCliente, vTaxaFornecedor);
    if (erroTaxa) return NextResponse.json({ error: erroTaxa }, { status: 400 });

    let resultado;
    try {
      resultado = calcularOperacao({
        valor: vValor,
        taxaCliente: vTaxaCliente,
        taxaFornecedor: vTaxaFornecedor,
        dataEmissao: dEmissao,
        dataVencimento: dVencimento,
      });
    } catch (e) {
      return NextResponse.json({ error: e instanceof Error ? e.message : 'Datas inválidas.' }, { status: 400 });
    }

    if (resultado.valorLiquidoCliente <= 0) {
      return NextResponse.json({ error: 'O valor do título é menor que o encargo (mínimo R$ 50,00); o líquido do cliente ficaria zero ou negativo.' }, { status: 400 });
    }

    const config = await lerConfigFiscal();
    const fiscal = calcularFiscal(
      resultado,
      vValor,
      resultado.prazoEfetivo,
      config?.taxaMinimaFiscal != null ? Number(config.taxaMinimaFiscal) : undefined,
      config?.aliquotaImposto != null ? Number(config.aliquotaImposto) : undefined,
    );

    const titulo = await prisma.titulo.create({
      data: {
        tipo: tipo as any,
        numero,
        emitenteCpfCnpj,
        emitenteNome,
        sacadoCpfCnpj,
        sacadoNome,
        dataEmissao: dEmissao,
        dataVencimento: dVencimento,
        prazo: resultado.prazo,
        valor: vValor,
        taxaCliente: vTaxaCliente,
        taxaFornecedor: vTaxaFornecedor,
        encargo: resultado.encargo,
        valorLiquidoCliente: resultado.valorLiquidoCliente,
        custoCedente: resultado.custoCedente,
        spreadBruto: resultado.spreadBruto,
        taxaEspelho: fiscal.taxaEspelho,
        baseEspelho: fiscal.baseEspelho,
        impostoProvisao: fiscal.impostoProvisao,
        spreadLiquido: fiscal.spreadLiquido,
        clienteId: clienteId || null,
        fornecedorId: fornecedorId || null,
        observacoes: observacoes || null,
      },
    });

    return NextResponse.json(titulo, { status: 201 });
  } catch (err) {
    console.error('[POST /api/titulos]', err);
    return NextResponse.json({ error: 'Erro ao criar título.' }, { status: 500 });
  }
}
