import React, { useEffect, useState } from 'react';
import { FileText } from 'lucide-react';
import {
  isPdfDocument,
  renderCroppedDataUrl,
  renderPdfPageToDataUrl,
} from '../lib/docImage';
import type { Documento } from '../types';

export function DocCardPreview({ doc }: { doc: Documento }) {
  const isPdf = isPdfDocument(doc.mime_type, doc.archivo_url);
  const [thumbUrl, setThumbUrl] = useState<string>('');
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setFailed(false);

    async function buildThumb() {
      try {
        let src = doc.archivo_url;
        if (isPdf) {
          const rendered = await renderPdfPageToDataUrl(doc.archivo_url, doc.pagina_pdf || 1, 1.2);
          src = rendered.dataUrl;
        }
        const cropped = await renderCroppedDataUrl(src, {
          x: Number(doc.crop_x ?? 0),
          y: Number(doc.crop_y ?? 0),
          w: Math.max(4, Number(doc.crop_w ?? 100)),
          h: Math.max(4, Number(doc.crop_h ?? 100)),
          rotacion: Number(doc.rotacion ?? 0),
        });
        if (!cancelled) setThumbUrl(cropped.dataUrl);
      } catch {
        if (!cancelled) setFailed(true);
      }
    }

    buildThumb();
    return () => {
      cancelled = true;
    };
  }, [doc.id, doc.archivo_url, doc.crop_x, doc.crop_y, doc.crop_w, doc.crop_h, doc.rotacion, doc.pagina_pdf, isPdf]);

  if (failed) {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center text-zinc-400">
        <FileText className="w-8 h-8 text-red-500 mb-1" />
        <span className="text-xs font-mono">{isPdf ? 'PDF' : 'Archivo'}</span>
      </div>
    );
  }

  if (!thumbUrl) {
    return (
      <div className="w-full h-full flex items-center justify-center text-xs text-zinc-500">
        Cargando vista...
      </div>
    );
  }

  return (
    <img
      src={thumbUrl}
      alt={doc.titulo}
      referrerPolicy="no-referrer"
      className="w-full h-full object-contain p-2 select-none"
    />
  );
}
