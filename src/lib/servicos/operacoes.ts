import { prisma } from '@/lib/prisma';
import { calcularOperacao, calcularFiscal, validarTaxas } from '@/lib/calculos';

/**
 * Cria uma operação com seus títulos (ou acrescenta títulos a uma operação existente, com operacaoId).
 * Mesma lógica usada pela tela Nova Operação (POST /api/operacoes) e pela Menina.
 */
export interface Resposta { status: number; body: any }
const resp = (body: any, init?: { status?: number }): Resposta => ({ body, status: init?.status ?? 200 });
const parseDate = (s: string) => new Date(s.includes('T') ? s : s + 'T12:00:00.000Z');

export async function criarOperacao(body: any): Promise<Resposta> {
  try {
    const { taxaCliente, taxaFornecedor, clienteId, fornecedorId, observacoes, titulos, operacaoId } = body;

    const erroTaxa = validarTaxas(parseFloat(String(taxaCliente).replace(',', '.')), parseFloat(String(taxaFornecedor).replace(',', '.')));
    if (taxaCliente && taxaFornecedor && erroTaxa) {
      return resp({ error: erroTaxa }, { status: 400 });
    }

    if (!taxaCliente || !taxaFornecedor || !titulos?.length) {
      return resp({ error: 'Campos obrigatórios ausentes.' }, { status: 400 });
    }

    let config: any = null;
    try {
      const rows = await prisma.$queryRaw<any[]>`SELECT * FROM configuracoes WHERE id = 'default'`;
      config = rows[0] ?? null;
    } catch {}

    const montarTitulo = (t: any, idx: number, opId: string) => {
      const valor = parseFloat(t.valor);
      const dEmissao = parseDate(t.dataEmissao);
      const dVencimento = parseDate(t.dataVencimento);
      if (!isFinite(valor) || isNaN(dEmissao.getTime()) || isNaN(dVencimento.getTime())) {
        throw new Error(`TITULO_INVALIDO:${idx + 1}`);
      }
      let resultado;
      try {
        resultado = calcularOperacao({
          valor,
          taxaCliente: parseFloat(taxaCliente),
          taxaFornecedor: parseFloat(taxaFornecedor),
          dataEmissao: dEmissao,
          dataVencimento: dVencimento,
        });
      } catch {
        throw new Error(`TITULO_DATAS:${idx + 1}`);
      }
      // Encargo (ou o mínimo de R$ 50) não pode consumir o título inteiro
      if (resultado.valorLiquidoCliente <= 0) throw new Error(`TITULO_LIQUIDO:${idx + 1}`);
      const fiscal = calcularFiscal(
        resultado,
        valor,
        resultado.prazoEfetivo,
        Number(config?.taxaMinimaFiscal ?? 0.5),
        Number(config?.aliquotaImposto ?? 38.63),
      );
      return {
        operacaoId: opId,
        tipo: t.tipo,
        numero: t.numero,
        emitenteCpfCnpj: t.emitenteCpfCnpj,
        emitenteNome: t.emitenteNome,
        sacadoCpfCnpj: t.sacadoCpfCnpj,
        sacadoNome: t.sacadoNome,
        dataEmissao: dEmissao,
        dataVencimento: dVencimento,
        prazo: resultado.prazo,
        valor,
        taxaCliente: parseFloat(taxaCliente),
        taxaFornecedor: parseFloat(taxaFornecedor),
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
      };
    };
    const txOpts = { timeout: 30000, maxWait: 10000 };

    if (operacaoId) {
      const op = await prisma.operacao.findUnique({ where: { id: operacaoId } });
      if (!op) return resp({ error: 'Operação não encontrada.' }, { status: 404 });
      const data = titulos.map((t: any, i: number) => montarTitulo(t, i, operacaoId));
      await prisma.titulo.createMany({ data });
      return resp({ id: operacaoId }, { status: 200 });
    }

    // Número sequencial baseado no maior existente; retenta em caso de colisão (unique)
    for (let tentativa = 0; tentativa < 5; tentativa++) {
      // Maior número pelo valor numérico (ordenar o texto "OP-xxxxx" falharia depois de OP-99999)
      const rows = await prisma.$queryRaw<{ max: number | null }[]>`
        SELECT MAX(CAST(NULLIF(regexp_replace(numero, '[^0-9]', '', 'g'), '') AS INTEGER)) AS max FROM operacoes`;
      const proximo = (Number(rows[0]?.max) || 0) + 1 + tentativa;
      const numero = `OP-${String(proximo).padStart(5, '0')}`;
      try {
        const operacao = await prisma.$transaction(async (tx) => {
          const op = await tx.operacao.create({
            data: {
              numero,
              taxaCliente: parseFloat(taxaCliente),
              taxaFornecedor: parseFloat(taxaFornecedor),
              clienteId: clienteId || null,
              fornecedorId: fornecedorId || null,
              observacoes: observacoes || null,
              modeloContrato: 2, // contratos com sigilo (comissão mercantil)
            },
          });
          const data = titulos.map((t: any, i: number) => montarTitulo(t, i, op.id));
          await tx.titulo.createMany({ data });
          return op;
        }, txOpts);
        return resp(operacao, { status: 201 });
      } catch (e: any) {
        if (e?.code === 'P2002' && tentativa < 4) continue;
        throw e;
      }
    }
    return resp({ error: 'Não foi possível gerar o número da operação.' }, { status: 500 });
  } catch (err) {
    console.error('[criarOperacao]', err);
    const msg = err instanceof Error ? err.message : '';
    if (msg.startsWith('TITULO_DATAS:')) {
      return resp({ error: `Título ${msg.split(':')[1]}: o vencimento precisa ser depois da emissão.` }, { status: 400 });
    }
    if (msg.startsWith('TITULO_LIQUIDO:')) {
      return resp({ error: `Título ${msg.split(':')[1]}: o valor é menor que o encargo (mínimo R$ 50,00); o líquido do cliente ficaria zero ou negativo.` }, { status: 400 });
    }
    if (msg.startsWith('TITULO_INVALIDO:')) {
      return resp({ error: `Título ${msg.split(':')[1]}: valor ou data inválidos.` }, { status: 400 });
    }
    // Mostra só o código do erro (ex.: P2002) para diagnóstico, sem detalhes internos do banco
    const codigo = (err as any)?.code ? String((err as any).code) : undefined;
    return resp({ error: 'Erro ao criar operação.', detail: codigo }, { status: 500 });
  }
}
