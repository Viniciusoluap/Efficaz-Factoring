// Limites da API do Claude para as ferramentas da Menina. Rodar: npm test
import assert from 'node:assert/strict';
import { montarFerramentas } from '../src/lib/menina/cerebro';

const f = montarFerramentas();
const nomes = f.map(t => t.name);
assert.equal(f.filter(t => (t as any).strict).length, 0, 'nenhuma ferramenta com strict (a API limita a 20 ferramentas e 24 opcionais)');
assert.equal(new Set(nomes).size, nomes.length, 'nomes de ferramentas repetidos');
assert.ok(nomes.every(n => /^[a-zA-Z0-9_-]{1,64}$/.test(n)), 'nome de ferramenta inválido');
for (const t of f) {
  const s = t.input_schema as any;
  assert.equal(s.type, 'object', `${t.name}: schema precisa ser object`);
  assert.ok(typeof t.description === 'string' && t.description.length > 10, `${t.name}: sem descrição`);
}
console.log(`ok   ferramentas da Menina: ${f.length} no total, nenhuma no modo estrito`);
