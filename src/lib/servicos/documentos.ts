/**
 * Documentos da operação (contrato do cliente, contrato do fornecedor e documentos dos títulos).
 * Mesma montagem de dados usada pelos botões da tela da operação — agora também no servidor,
 * para a Menina gerar e enviar os PDFs.
 */
import { prisma } from '@/lib/prisma';
import { formatarDataBR, formatarDataHoraBR } from '@/lib/datas';
import {
  gerarContratoOperacaoPDF, gerarContratoFornecedorPDF, gerarDocumentosTitulosPDF,
  type EmpresaConfig, type OperacaoPDF, type TituloOperacaoPDF, type TituloFornecedorPDF, type TituloDocumentoItem,
} from '@/lib/pdf';

export const TIPOS_DOCUMENTO = ['contrato_cliente', 'contrato_fornecedor', 'titulos'] as const;
export type TipoDocumento = typeof TIPOS_DOCUMENTO[number];
export const NOME_DOCUMENTO: Record<TipoDocumento, string> = {
  contrato_cliente: 'Contrato do cliente',
  contrato_fornecedor: 'Contrato do fornecedor (investidor)',
  titulos: 'Documentos dos títulos (notas promissórias, boletos e cheques)',
};

type OperacaoCompleta = NonNullable<Awaited<ReturnType<typeof buscarOperacao>>>;

export function buscarOperacao(id: string) {
  return prisma.operacao.findUnique({
    where: { id },
    include: { cliente: true, fornecedor: true, titulos: { orderBy: [{ dataVencimento: 'asc' }, { valor: 'asc' }] } },
  });
}

/** Dados no formato dos geradores de PDF (o mesmo que a tela entrega aos botões) */
export function montarDadosDocumentos(operacao: OperacaoCompleta) {
  const operacaoPDF: OperacaoPDF = {
    numero: operacao.numero,
    taxaCliente: Number(operacao.taxaCliente),
    taxaFornecedor: Number(operacao.taxaFornecedor),
    clienteNome: operacao.cliente?.nome,
    clienteCpfCnpj: operacao.cliente?.cpfCnpj,
    clienteEmail: operacao.cliente?.email,
    clienteTelefone: operacao.cliente?.telefone ?? undefined,
    clienteEndereco: operacao.cliente?.endereco ?? undefined,
    clienteRepresentanteNome: operacao.cliente?.representanteNome ?? undefined,
    clienteRepresentanteCpf: operacao.cliente?.representanteCpf ?? undefined,
    fornecedorNome: operacao.fornecedor?.nome,
    fornecedorCpfCnpj: operacao.fornecedor?.cpfCnpj,
    fornecedorEmail: operacao.fornecedor?.email,
    fornecedorTelefone: operacao.fornecedor?.telefone ?? undefined,
    criadoEm: formatarDataHoraBR(operacao.criadoEm),
    modeloContrato: operacao.modeloContrato,
  };
  const titulosPDF: TituloOperacaoPDF[] = operacao.titulos.map(t => ({
    numero: t.numero, tipo: t.tipo,
    emitenteNome: t.emitenteNome, emitenteCpfCnpj: t.emitenteCpfCnpj,
    sacadoNome: t.sacadoNome, sacadoCpfCnpj: t.sacadoCpfCnpj,
    dataEmissao: formatarDataBR(t.dataEmissao), dataVencimento: formatarDataBR(t.dataVencimento),
    prazo: t.prazo, valor: Number(t.valor), taxaCliente: Number(t.taxaCliente),
    encargo: Number(t.encargo), valorLiquidoCliente: Number(t.valorLiquidoCliente),
  }));
  const titulosFornecedor: TituloFornecedorPDF[] = operacao.titulos.map(t => ({
    numero: t.numero, tipo: t.tipo, sacadoNome: t.sacadoNome, sacadoCpfCnpj: t.sacadoCpfCnpj,
    emitenteNome: t.emitenteNome, emitenteCpfCnpj: t.emitenteCpfCnpj,
    dataVencimento: formatarDataBR(t.dataVencimento), prazo: t.prazo,
    valor: Number(t.valor), custoCedente: Number(t.custoCedente),
  }));
  const titulosDocumento: TituloDocumentoItem[] = operacao.titulos
    .filter(t => t.status !== 'CANCELADO')
    .map(t => ({
      id: t.id, numero: t.numero, tipo: t.tipo,
      sacadoNome: t.sacadoNome, sacadoCpfCnpj: t.sacadoCpfCnpj,
      emitenteNome: t.emitenteNome, emitenteCpfCnpj: t.emitenteCpfCnpj,
      dataVencimento: formatarDataBR(t.dataVencimento), dataEmissao: formatarDataBR(t.dataEmissao),
      prazo: t.prazo, valor: Number(t.valor), encargo: Number(t.encargo),
      valorLiquidoCliente: Number(t.valorLiquidoCliente), linhaDigitavel: t.linhaDigitavel ?? null,
    }));
  return { operacaoPDF, titulosPDF, titulosFornecedor, titulosDocumento };
}

async function empresaConfig(): Promise<EmpresaConfig> {
  try {
    const rows = await prisma.$queryRaw<any[]>`SELECT "nomeEmpresa", cnpj, "emailSistema", telefone, endereco FROM configuracoes WHERE id = 'default'`;
    return rows[0] ?? {};
  } catch { return {}; }
}

export class ErroDocumento extends Error {}

/** Gera o PDF pedido; devolve os bytes e o nome do arquivo */
export async function gerarDocumentoOperacao(operacaoId: string, tipo: TipoDocumento): Promise<{ bytes: Uint8Array; nomeArquivo: string }> {
  const op = await buscarOperacao(operacaoId);
  if (!op) throw new ErroDocumento('Operação não encontrada.');
  if (!op.titulos.length) throw new ErroDocumento('A operação não tem títulos.');
  const d = montarDadosDocumentos(op);
  const cfg = await empresaConfig();
  let doc;
  if (tipo === 'contrato_cliente') {
    doc = await gerarContratoOperacaoPDF(d.operacaoPDF, d.titulosPDF, cfg);
  } else if (tipo === 'contrato_fornecedor') {
    if (!op.fornecedor) throw new ErroDocumento('A operação não tem fornecedor (investidor) vinculado.');
    doc = await gerarContratoFornecedorPDF(d.operacaoPDF, d.titulosFornecedor, cfg);
  } else {
    if (!d.titulosDocumento.length) throw new ErroDocumento('Todos os títulos da operação estão cancelados.');
    doc = await gerarDocumentosTitulosPDF(d.titulosDocumento, op.numero, op.cliente?.nome, op.cliente?.cpfCnpj);
  }
  if (!doc) throw new ErroDocumento('Não foi possível gerar o documento.');
  const nomes: Record<TipoDocumento, string> = {
    contrato_cliente: `contrato-cliente-${op.numero}.pdf`,
    contrato_fornecedor: `contrato-fornecedor-${op.numero}.pdf`,
    titulos: `titulos-${op.numero}.pdf`,
  };
  return { bytes: new Uint8Array(doc.output('arraybuffer')), nomeArquivo: nomes[tipo] };
}
