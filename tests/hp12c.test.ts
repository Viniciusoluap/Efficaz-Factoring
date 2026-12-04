// Testes da calculadora HP 12C. Rodar: npm test
import assert from 'node:assert/strict';
import {
  resolverTVM, taxaEquivalente, tir, vpl, jurosSimples, jurosCompostos, descontoComercial,
  descontoRacional, prazoMedio, diasCorridos, somarDiasData, nominalParaEfetiva, efetivaParaNominal, calcular,
} from '../src/lib/hp12c';

let falhas = 0;
function caso(nome: string, fn: () => void) {
  try { fn(); console.log(`ok   ${nome}`); }
  catch (e) { falhas++; console.error(`FALHA ${nome}\n     ${(e as Error).message}`); }
}
const perto = (a: number, b: number, tol = 0.005) => assert.ok(Math.abs(a - b) <= tol, `${a} ≠ ${b}`);

caso('FV: PV -1.000, i 2%, n 12 → 1.268,24', () => {
  perto(resolverTVM({ n: 12, i: 2, pv: -1000, pmt: 0 }).resultado, 1268.24);
});
caso('PV: FV 1.268,24, i 2%, n 12 → -1.000,00', () => {
  perto(resolverTVM({ n: 12, i: 2, pmt: 0, fv: 1268.24 }).resultado, -1000, 0.01);
});
caso('PMT: financiamento 10.000 em 12x a 2% (END) → -945,60', () => {
  perto(resolverTVM({ n: 12, i: 2, pv: 10000, fv: 0 }).resultado, -945.6);
});
caso('PMT antecipado (BEGIN): 10.000 em 12x a 2% → -927,05', () => {
  perto(resolverTVM({ n: 12, i: 2, pv: 10000, fv: 0, inicio: true }).resultado, -927.05);
});
caso('i: PV 10.000, PMT -945,60, n 12 → 2%', () => {
  perto(resolverTVM({ n: 12, pv: 10000, pmt: -945.6, fv: 0 }).resultado, 2, 0.0005);
});
caso('n: PV -1.000, FV 1.268,24, i 2% → 12', () => {
  assert.equal(resolverTVM({ i: 2, pv: -1000, pmt: 0, fv: 1268.24 }).resultado, 12);
});
caso('Taxa equivalente 4% a.m. → 60,10% a.a.', () => {
  perto(taxaEquivalente(4, 30, 360).resultado, 60.1032, 0.0001);
});
caso('Taxa equivalente 60,1032% a.a. → 4% a.m.', () => {
  perto(taxaEquivalente(60.1032, 360, 30).resultado, 4, 0.0001);
});
caso('Taxa ao dia: 3% a.m. → 0,0986% a.d.', () => {
  perto(taxaEquivalente(3, 30, 1).resultado, 0.0986, 0.0001);
});
caso('TIR: -1.000, 500, 600 → 6,39%', () => {
  perto(tir([-1000, 500, 600]).resultado, 6.3941, 0.001);
});
caso('TIR: -10.000, 12x 945,60 → 2%', () => {
  perto(tir([-10000, ...Array(12).fill(945.6)]).resultado, 2, 0.001);
});
caso('VPL a 10%: -1.000, 500, 600 → -49,59', () => {
  perto(vpl(10, [-1000, 500, 600]).resultado, -49.59);
});
caso('Juros simples: 1.000 a 2% por 12 → 240', () => {
  assert.equal(jurosSimples(1000, 2, 12).resultado, 240);
});
caso('Juros compostos: 1.000 a 2% por 12 → 1.268,24', () => {
  perto(jurosCompostos(1000, 2, 12).resultado, 1268.24);
});
caso('Desconto comercial: 10.000, 3% a.m., 2 meses → 600', () => {
  assert.equal(descontoComercial(10000, 3, 2).resultado, 600);
});
caso('Desconto racional: 10.000, 3% a.m., 2 meses → 566,04', () => {
  perto(descontoRacional(10000, 3, 2).resultado, 566.04);
});
caso('Nominal 12% a.a. cap. mensal → efetiva 12,6825%', () => {
  perto(nominalParaEfetiva(12, 12).resultado, 12.6825, 0.0001);
});
caso('Efetiva 12,6825% a.a. → nominal 12% (cap. mensal)', () => {
  perto(efetivaParaNominal(12.6825, 12).resultado, 12, 0.0001);
});
caso('Prazo médio: 1.000 em 30d + 3.000 em 60d → 52,5 dias', () => {
  assert.equal(prazoMedio([{ valor: 1000, dias: 30 }, { valor: 3000, dias: 60 }]).resultado, 52.5);
});
caso('Dias corridos 01/01/2026 → 01/03/2026 = 59', () => {
  assert.equal(diasCorridos('2026-01-01', '2026-03-01').resultado, 59);
});
caso('Somar 30 dias a 31/01/2026 = 02/03/2026', () => {
  assert.equal(somarDiasData('2026-01-31', 30).data, '2026-03-02');
});
caso('Despacho: calcular("tvm") e erros de parâmetro', () => {
  perto(calcular('tvm', { n: 12, taxa: 2, pv: -1000, pmt: 0 }).resultado, 1268.24);
  assert.throws(() => calcular('juros_simples', { capital: 1000, taxa: 2 }), /n/);
  assert.throws(() => resolverTVM({ n: 12, i: 2, pv: -1000 }), /exatamente 4/);
});

if (falhas) { console.error(`\n${falhas} teste(s) falharam`); process.exit(1); }
console.log('\nTodos os testes da HP 12C passaram.');
