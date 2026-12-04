import { randomBytes } from 'crypto';

// Sem caracteres que confundem ao ditar/digitar (0/O, 1/l/I)
const ALFABETO = 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';

/** Senha aleatória forte (criptográfica) para primeiro acesso ao portal */
export function gerarSenhaAcesso(tamanho = 12): string {
  const bytes = randomBytes(tamanho);
  let s = '';
  for (let i = 0; i < tamanho; i++) s += ALFABETO[bytes[i] % ALFABETO.length];
  return s;
}
