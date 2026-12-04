// Sigilo nos contratos (modelo 2): o cliente não vê o investidor e o investidor não vê o cliente.
// Rodar: npm test
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { gerarContratoOperacaoPDF, gerarContratoFornecedorPDF, devedorParaInvestidor, DEVEDOR_SIGILOSO } from '../src/lib/pdf';

let falhas = 0;
async function caso(nome: string, fn: () => void | Promise<void>) {
  try { await fn(); console.log(`ok   ${nome}`); }
  catch (e) { falhas++; console.error(`FALHA ${nome}\n     ${(e as Error).message}`); }
}

const op: any = {
  numero: 'OP-09999', taxaCliente: 4.5, taxaFornecedor: 2.5,
  clienteNome: 'CLIENTE SIGILOSO LTDA', clienteCpfCnpj: '11222333000181',
  fornecedorNome: 'INVESTIDOR SECRETO', fornecedorCpfCnpj: '98765432100',
  criadoEm: '04/12/2026 10:00',
};
const tits: any[] = [
  { numero: 'T1', tipo: 'PROMISSORIA', emitenteNome: 'CLIENTE SIGILOSO LTDA', emitenteCpfCnpj: '11.222.333/0001-81', sacadoNome: 'CLIENTE SIGILOSO LTDA', sacadoCpfCnpj: '11222333000181', dataEmissao: '01/12/2026', dataVencimento: '05/01/2027', prazo: 32, valor: 10000, taxaCliente: 4.5, encargo: 480, valorLiquidoCliente: 9520, custoCedente: 266.67 },
  { numero: 'T2', tipo: 'BOLETO', emitenteNome: 'CLIENTE SIGILOSO LTDA', emitenteCpfCnpj: '11222333000181', sacadoNome: 'DEVEDOR BOM SA', sacadoCpfCnpj: '33444555000172', dataEmissao: '01/12/2026', dataVencimento: '04/02/2027', prazo: 62, valor: 5000, taxaCliente: 4.5, encargo: 465, valorLiquidoCliente: 4535, custoCedente: 258.33 },
];

/** Texto do PDF (pdftotext, se houver; senão o conteúdo bruto, que no jsPDF guarda o texto sem compressão) */
function texto(doc: any): string {
  const bytes = Buffer.from(doc.output('arraybuffer'));
  const arq = path.join(os.tmpdir(), `contrato-${process.pid}-${Math.random()}.pdf`);
  fs.writeFileSync(arq, bytes);
  try { return execFileSync('pdftotext', [arq, '-'], { encoding: 'utf-8' }); }
  catch { return bytes.toString('latin1'); }
  finally { fs.rmSync(arq, { force: true }); }
}

(async () => {
  await caso('devedor: promissória do próprio cliente fica sigilosa', () => {
    assert.equal(devedorParaInvestidor(tits[0], op.clienteCpfCnpj).nome, DEVEDOR_SIGILOSO);
    assert.equal(devedorParaInvestidor(tits[0], op.clienteCpfCnpj).documento, null);
  });
  await caso('devedor: boleto de terceiro aparece', () => {
    assert.equal(devedorParaInvestidor(tits[1], op.clienteCpfCnpj).nome, 'DEVEDOR BOM SA');
  });
  await caso('modelo 2: contrato do cliente sem o investidor', async () => {
    const t = texto(await gerarContratoOperacaoPDF({ ...op, modeloContrato: 2 }, tits));
    assert.ok(t.includes('CLIENTE SIGILOSO'), 'deveria ter o cliente');
    assert.ok(!t.includes('INVESTIDOR SECRETO'), 'vazou o nome do investidor');
    assert.ok(!t.includes('987.654') && !t.includes('2.5000'), 'vazou documento/taxa do investidor');
  });
  await caso('modelo 2: contrato do investidor (comissão) sem o cliente', async () => {
    const t = texto(await gerarContratoFornecedorPDF({ ...op, modeloContrato: 2 }, tits));
    assert.ok(t.includes('COMISSÃO MERCANTIL') || t.includes('COMISS'), 'deveria ser o contrato de comissão');
    assert.ok(t.includes('INVESTIDOR SECRETO'), 'deveria ter o investidor');
    assert.ok(!t.includes('CLIENTE SIGILOSO'), 'vazou o nome do cliente');
    assert.ok(!t.includes('11.222.333') && !t.includes('4.5000'), 'vazou documento/taxa do cliente');
  });
  await caso('modelo 1 (operações antigas): continua como sempre', async () => {
    const c = texto(await gerarContratoOperacaoPDF(op, tits));
    const f = texto(await gerarContratoFornecedorPDF(op, tits));
    assert.ok(c.includes('FORNECEDOR DE CAPITAL'), 'contrato antigo do cliente mudou');
    assert.ok(f.includes('INTERMEDI') && f.includes('CLIENTE SIGILOSO'), 'contrato antigo do investidor mudou');
  });
  if (falhas) { console.error(`\n${falhas} falha(s)`); process.exit(1); }
  console.log('\nContratos: tudo certo.');
})();
