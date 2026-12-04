/**
 * Reduz fotos (ex.: do iPhone) antes do upload, no navegador. A Vercel recusa envios acima de ~4,5 MB
 * e o sistema aceita até 4 MB. PDFs e arquivos que não são imagem passam sem alteração.
 */
const LIMITE_BYTES = 3.5 * 1024 * 1024;
const LADO_MAXIMO = 2000;

function carregarImagem(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Não foi possível ler a imagem.')); };
    img.src = url;
  });
}

function paraBlob(canvas: HTMLCanvasElement, qualidade: number): Promise<Blob | null> {
  return new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', qualidade));
}

export async function comprimirImagem(file: File): Promise<File> {
  if (!file.type.startsWith('image/') && !/\.(heic|heif|jpe?g|png|webp)$/i.test(file.name)) return file;
  if (file.size <= LIMITE_BYTES && !/\.(heic|heif)$/i.test(file.name)) return file;

  let img: HTMLImageElement;
  try {
    img = await carregarImagem(file);
  } catch {
    return file; // navegador não conseguiu abrir (ex.: HEIC em navegador sem suporte): envia como está
  }

  let lado = LADO_MAXIMO;
  for (let tentativa = 0; tentativa < 4; tentativa++) {
    const escala = Math.min(1, lado / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(img.naturalWidth * escala);
    canvas.height = Math.round(img.naturalHeight * escala);
    canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
    for (const q of [0.82, 0.7, 0.6]) {
      const blob = await paraBlob(canvas, q);
      if (blob && blob.size <= LIMITE_BYTES) {
        const nome = file.name.replace(/\.[^.]+$/, '') + '.jpg';
        return new File([blob], nome, { type: 'image/jpeg', lastModified: Date.now() });
      }
    }
    lado = Math.round(lado * 0.75);
  }
  return file;
}
