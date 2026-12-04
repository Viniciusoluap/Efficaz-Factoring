// Regras comuns de upload: só PDF e imagens, até 4 MB (a Vercel recusa requisições acima de ~4,5 MB)
export const UPLOAD_MAX_BYTES = 4 * 1024 * 1024;

export const MIME_POR_EXTENSAO: Record<string, string> = {
  pdf: 'application/pdf',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  heic: 'image/heic',
  heif: 'image/heif',
};

export function validarArquivo(file: File): { ext: string; contentType: string } | { erro: string } {
  const ext = (file.name.split('.').pop() ?? '').toLowerCase();
  const contentType = MIME_POR_EXTENSAO[ext];
  if (!contentType) return { erro: 'Tipo de arquivo não permitido. Envie PDF ou imagem (JPG, PNG, HEIC, WEBP).' };
  if (file.size > UPLOAD_MAX_BYTES) return { erro: 'Arquivo muito grande. Máximo de 4 MB por arquivo.' };
  return { ext, contentType };
}
