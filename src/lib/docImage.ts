import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { fetchAuthenticatedBlobUrl } from './api';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

const pdfPageCache = new Map<string, { dataUrl: string; numPages: number; width: number; height: number }>();

export function isPdfDocument(mimeType?: string | null, url?: string | null): boolean {
  if (mimeType === 'application/pdf') return true;
  if (url && url.toLowerCase().split('?')[0].endsWith('.pdf')) return true;
  return false;
}

export async function renderPdfPageToDataUrl(
  url: string,
  pageNumber = 1,
  scale = 2.1
): Promise<{ dataUrl: string; numPages: number; width: number; height: number }> {
  const cacheKey = `${url}::${pageNumber}::${scale}`;
  const cached = pdfPageCache.get(cacheKey);
  if (cached) return cached;

  const resolvedUrl = await fetchAuthenticatedBlobUrl(url);
  const loadingTask = pdfjsLib.getDocument({ url: resolvedUrl });
  const pdf = await loadingTask.promise;
  const safePage = Math.max(1, Math.min(pdf.numPages, pageNumber));
  const page = await pdf.getPage(safePage);
  const viewport = page.getViewport({ scale });

  const canvas = document.createElement('canvas');
  canvas.width = Math.round(viewport.width);
  canvas.height = Math.round(viewport.height);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('No se pudo inicializar el renderizador de PDF');

  // Fondo blanco limpio al rasterizar PDFs con transparencia
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  await page.render({ canvasContext: ctx, viewport, canvas }).promise;
  const dataUrl = canvas.toDataURL('image/png');
  const result = {
    dataUrl,
    numPages: pdf.numPages,
    width: canvas.width,
    height: canvas.height,
  };
  pdfPageCache.set(cacheKey, result);
  return result;
}

export async function loadImage(src: string): Promise<HTMLImageElement> {
  const resolvedSrc = await fetchAuthenticatedBlobUrl(src);
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('No se pudo cargar la imagen'));
    img.src = resolvedSrc;
  });
}

/**
 * Detecta automáticamente los bordes blancos alrededor de un documento escaneado
 * (por ejemplo, un pasaporte o DNI en el centro de un folio A4 blanco).
 */
export async function autoTrimWhiteBorders(
  imageSrc: string
): Promise<{ x: number; y: number; w: number; h: number }> {
  const img = await loadImage(imageSrc);
  const maxDim = 560;
  const ratio = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(16, Math.round(img.naturalWidth * ratio));
  const h = Math.max(16, Math.round(img.naturalHeight * ratio));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return { x: 0, y: 0, w: 100, h: 100 };

  ctx.drawImage(img, 0, 0, w, h);
  const { data } = ctx.getImageData(0, 0, w, h);

  const rowCounts = new Uint32Array(h);
  const colCounts = new Uint32Array(w);

  // Un píxel se considera "contenido" si no es blanco/casi blanco
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      const a = data[idx + 3];
      if (a > 20 && (r < 236 || g < 236 || b < 236)) {
        rowCounts[y]++;
        colCounts[x]++;
      }
    }
  }

  // Umbral mínimo por fila/columna para ignorar polvo/motas aisladas del escáner
  const minRowPixels = Math.max(2, Math.floor(w * 0.015));
  const minColPixels = Math.max(2, Math.floor(h * 0.015));

  let top = 0;
  while (top < h && rowCounts[top] < minRowPixels) top++;
  let bottom = h - 1;
  while (bottom > top && rowCounts[bottom] < minRowPixels) bottom--;

  let left = 0;
  while (left < w && colCounts[left] < minColPixels) left++;
  let right = w - 1;
  while (right > left && colCounts[right] < minColPixels) right--;

  if (right - left < 8 || bottom - top < 8) {
    return { x: 0, y: 0, w: 100, h: 100 };
  }

  // Margen respiratorio muy fino del 1% para no cortar esquinas
  const padX = w * 0.01;
  const padY = h * 0.01;
  const x1 = Math.max(0, left - padX);
  const y1 = Math.max(0, top - padY);
  const x2 = Math.min(w, right + 1 + padX);
  const y2 = Math.min(h, bottom + 1 + padY);

  return {
    x: Number(((x1 / w) * 100).toFixed(2)),
    y: Number(((y1 / h) * 100).toFixed(2)),
    w: Number((((x2 - x1) / w) * 100).toFixed(2)),
    h: Number((((y2 - y1) / h) * 100).toFixed(2)),
  };
}

export function normalizeRotationDeg(deg: number): number {
  if (!Number.isFinite(deg)) return 0;
  let val = deg % 360;
  if (val <= -180) val += 360;
  if (val > 180) val -= 360;
  const rounded = Math.round(val * 100) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
}

/**
 * Renderiza únicamente la región recortada y rotada a un DataURL limpio,
 * eliminando por completo el fondo blanco o sobrante y permitiendo giro fino en grados.
 */
export async function renderCroppedDataUrl(
  imageSrc: string,
  crop: { x: number; y: number; w: number; h: number; rotacion: number },
  filters?: { brightness?: number; contrast?: number; grayscale?: boolean }
): Promise<{ dataUrl: string; width: number; height: number }> {
  const img = await loadImage(imageSrc);
  const sx = (Math.max(0, crop.x) / 100) * img.naturalWidth;
  const sy = (Math.max(0, crop.y) / 100) * img.naturalHeight;
  const sw = Math.max(8, (Math.min(100 - crop.x, crop.w) / 100) * img.naturalWidth);
  const sh = Math.max(8, (Math.min(100 - crop.y, crop.h) / 100) * img.naturalHeight);

  const rot = normalizeRotationDeg(crop.rotacion || 0);
  const rad = (rot * Math.PI) / 180;
  const absCos = Math.abs(Math.cos(rad));
  const absSin = Math.abs(Math.sin(rad));

  let outW: number;
  let outH: number;
  if (rot === 0 || Math.abs(rot) === 180) {
    outW = Math.round(sw);
    outH = Math.round(sh);
  } else if (Math.abs(rot) === 90) {
    outW = Math.round(sh);
    outH = Math.round(sw);
  } else {
    outW = Math.max(8, Math.round(sw * absCos + sh * absSin));
    outH = Math.max(8, Math.round(sw * absSin + sh * absCos));
  }

  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;

  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('No se pudo crear el canvas');

  const b = filters?.brightness ?? 100;
  const c = filters?.contrast ?? 100;
  const g = filters?.grayscale ? 100 : 0;
  ctx.filter = `brightness(${b}%) contrast(${c}%) grayscale(${g}%)`;

  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate(rad);
  ctx.drawImage(img, sx, sy, sw, sh, -sw / 2, -sh / 2, sw, sh);

  return {
    dataUrl: canvas.toDataURL('image/png'),
    width: canvas.width,
    height: canvas.height,
  };
}
