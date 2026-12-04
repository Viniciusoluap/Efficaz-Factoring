/**
 * Lê a resposta de uma chamada à API no navegador.
 * - Sessão expirada (401): leva para o login em vez de quebrar a tela.
 * - Erro (4xx/5xx): lança um Error com a mensagem da API, para não guardar {error} no estado.
 */
export async function lerJson<T = any>(r: Response): Promise<T> {
  if (r.status === 401 && typeof window !== 'undefined') {
    window.location.href = `/login?callbackUrl=${encodeURIComponent(window.location.pathname)}`;
    throw new Error('Sessão expirada.');
  }
  const data = await r.json().catch(() => null);
  if (!r.ok) throw new Error((data && (data.error as string)) || `Erro ${r.status}`);
  return data as T;
}
