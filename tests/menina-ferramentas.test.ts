// Limites da API do Claude para as ferramentas da Menina. Rodar: npm test
import assert from 'node:assert/strict';
import { montarFerramentas } from '../src/lib/menina/cerebro';

const f = montarFerramentas();
const nomes = f.map(t => t.name);
assert.ok(f.filter(t => (t as any).strict).length <= 20, 'no máximo 20 ferramentas com strict: true');
assert.equal(new Set(nomes).size, nomes.length, 'nomes de ferramentas repetidos');
assert.ok(nomes.every(n => /^[a-zA-Z0-9_-]{1,64}$/.test(n)), 'nome de ferramenta inválido');
for (const t of f) {
  const s = t.input_schema as any;
  assert.equal(s.type, 'object', `${t.name}: schema precisa ser object`);
  if ((t as any).strict) assert.equal(s.additionalProperties, false, `${t.name}: strict exige additionalProperties false`);
}
console.log(`ok   ferramentas da Menina: ${f.length} no total, ${f.filter(t => (t as any).strict).length} estritas (limite 20)`);
