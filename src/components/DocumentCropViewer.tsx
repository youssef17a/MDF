import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Crop,
  Download,
  Expand,
  FileText,
  Maximize2,
  RotateCcw,
  RotateCw,
  Scissors,
  X,
} from 'lucide-react';
import { downloadAuthenticatedFile, fetchAuthenticatedBlobUrl } from '../lib/api';
import {
  autoTrimWhiteBorders,
  isPdfDocument,
  normalizeRotationDeg,
  renderCroppedDataUrl,
  renderPdfPageToDataUrl,
} from '../lib/docImage';
import type { Documento } from '../types';

interface Props {
  documentos: Documento[];
  selectedDocId: number | null;
  canEdit: boolean;
  startEditSignal?: number;
  onSelectDoc: (id: number) => void;
  onSaveCrop: (
    docId: number,
    crop: {
      crop_x: number;
      crop_y: number;
      crop_w: number;
      crop_h: number;
      rotacion: number;
      pagina_pdf?: number;
      preview_size?: string;
    }
  ) => Promise<void>;
  onUploadClick: () => void;
  onOpenLightbox: (doc: Documento) => void;
}

interface CropBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

type DragMode =
  | { type: 'draw'; startX: number; startY: number }
  | { type: 'move'; startX: number; startY: number; orig: CropBox }
  | { type: 'resize'; corner: 'nw' | 'ne' | 'sw' | 'se'; startX: number; startY: number; orig: CropBox };

export function DocumentCropViewer({
  documentos,
  selectedDocId,
  canEdit,
  startEditSignal,
  onSelectDoc,
  onSaveCrop,
  onUploadClick,
  onOpenLightbox,
}: Props) {
  const activeDoc =
    documentos.find((d) => d.id === selectedDocId) ||
    documentos.find((d) => d.es_principal_dni === 1) ||
    documentos.find((d) => d.tipo === 'DNI' || d.tipo === 'Pasaporte') ||
    documentos[0] ||
    null;

  const [isEditingCrop, setIsEditingCrop] = useState(false);
  const [showFullUnclipped, setShowFullUnclipped] = useState(false);
  const [saving, setSaving] = useState(false);
  const [loadingSource, setLoadingSource] = useState(false);
  const [imgError, setImgError] = useState('');
  const [naturalSize, setNaturalSize] = useState<{ w: number; h: number }>({ w: 4, h: 3 });

  const [pageNum, setPageNum] = useState(1);
  const [numPages, setNumPages] = useState(1);
  const [sourceUrl, setSourceUrl] = useState('');
  const [croppedPreviewUrl, setCroppedPreviewUrl] = useState('');

  const [draft, setDraft] = useState<CropBox>({ x: 0, y: 0, w: 100, h: 100 });
  const [rotacion, setRotacion] = useState(0);
  const [editLivePreviewUrl, setEditLivePreviewUrl] = useState('');
  const [previewSize, setPreviewSize] = useState('md');
  const stageRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<DragMode | null>(null);

  const isPdf = isPdfDocument(activeDoc?.mime_type, activeDoc?.archivo_url);

  useEffect(() => {
    setIsEditingCrop(false);
    setShowFullUnclipped(false);
    setImgError('');
    if (activeDoc) {
      setDraft({
        x: Number(activeDoc.crop_x ?? 0),
        y: Number(activeDoc.crop_y ?? 0),
        w: Math.max(4, Number(activeDoc.crop_w ?? 100)),
        h: Math.max(4, Number(activeDoc.crop_h ?? 100)),
      });
      setRotacion(normalizeRotationDeg(Number(activeDoc.rotacion ?? 0)));
      setPageNum(Number(activeDoc.pagina_pdf ?? 1));
      setPreviewSize(
        activeDoc.preview_size ||
          (activeDoc.tipo === 'Pasaporte' ? 'passport' : activeDoc.tipo === 'DNI' ? 'card' : 'md')
      );
    }
  }, [activeDoc?.id]);

  // Mantener sincronizado el ángulo/recorte si se actualiza desde fuera mientras no se edita
  useEffect(() => {
    if (activeDoc && !isEditingCrop) {
      setRotacion(normalizeRotationDeg(Number(activeDoc.rotacion ?? 0)));
      setDraft({
        x: Number(activeDoc.crop_x ?? 0),
        y: Number(activeDoc.crop_y ?? 0),
        w: Math.max(4, Number(activeDoc.crop_w ?? 100)),
        h: Math.max(4, Number(activeDoc.crop_h ?? 100)),
      });
    }
  }, [activeDoc?.rotacion, activeDoc?.crop_x, activeDoc?.crop_y, activeDoc?.crop_w, activeDoc?.crop_h, isEditingCrop]);

  // Permitir abrir el modo edición desde el Lightbox
  useEffect(() => {
    if (startEditSignal && startEditSignal > 0 && activeDoc && canEdit) {
      setDraft({
        x: Number(activeDoc.crop_x ?? 0),
        y: Number(activeDoc.crop_y ?? 0),
        w: Math.max(4, Number(activeDoc.crop_w ?? 100)),
        h: Math.max(4, Number(activeDoc.crop_h ?? 100)),
      });
      setRotacion(normalizeRotationDeg(Number(activeDoc.rotacion ?? 0)));
      setShowFullUnclipped(false);
      setIsEditingCrop(true);
    }
  }, [startEditSignal]);

  // Cargar imagen o página PDF rasterizada
  useEffect(() => {
    if (!activeDoc) {
      setSourceUrl('');
      setCroppedPreviewUrl('');
      return;
    }
    let cancelled = false;
    setLoadingSource(true);
    setImgError('');

    async function load() {
      if (!activeDoc) return;
      try {
        if (isPdf) {
          const rendered = await renderPdfPageToDataUrl(activeDoc.archivo_url, pageNum, 2.0);
          if (cancelled) return;
          setNumPages(rendered.numPages);
          setNaturalSize({ w: rendered.width, h: rendered.height });
          setSourceUrl(rendered.dataUrl);
        } else {
          const blobUrl = await fetchAuthenticatedBlobUrl(activeDoc.archivo_url);
          if (cancelled) return;
          setNumPages(1);
          setSourceUrl(blobUrl);
        }
      } catch (err) {
        if (!cancelled) {
          setImgError(err instanceof Error ? err.message : 'No se pudo cargar el archivo.');
        }
      } finally {
        if (!cancelled) setLoadingSource(false);
      }
    }

    load();
    return () => {
      cancelled = true;
    };
  }, [activeDoc?.id, activeDoc?.archivo_url, isPdf, pageNum]);

  const activeCrop = showFullUnclipped
    ? { x: 0, y: 0, w: 100, h: 100 }
    : {
        x: Number(activeDoc?.crop_x ?? 0),
        y: Number(activeDoc?.crop_y ?? 0),
        w: Math.max(4, Number(activeDoc?.crop_w ?? 100)),
        h: Math.max(4, Number(activeDoc?.crop_h ?? 100)),
      };

  // Generar vista previa recortada y limpia (sin bordes blancos)
  useEffect(() => {
    if (!sourceUrl || isEditingCrop) return;
    let cancelled = false;

    renderCroppedDataUrl(sourceUrl, {
      ...activeCrop,
      rotacion: normalizeRotationDeg(Number(activeDoc?.rotacion ?? 0)),
    })
      .then((res) => {
        if (!cancelled) {
          setCroppedPreviewUrl(res.dataUrl);
        }
      })
      .catch(() => {
        if (!cancelled) setCroppedPreviewUrl(sourceUrl);
      });

    return () => {
      cancelled = true;
    };
  }, [
    sourceUrl,
    isEditingCrop,
    activeCrop.x,
    activeCrop.y,
    activeCrop.w,
    activeCrop.h,
    activeDoc?.rotacion,
  ]);

  // Vista en vivo del resultado mientras se gira o recorta
  useEffect(() => {
    if (!sourceUrl || !isEditingCrop) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      renderCroppedDataUrl(sourceUrl, { ...draft, rotacion })
        .then((res) => {
          if (!cancelled) setEditLivePreviewUrl(res.dataUrl);
        })
        .catch(() => {
          // ignore
        });
    }, 60);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [sourceUrl, isEditingCrop, draft.x, draft.y, draft.w, draft.h, rotacion]);

  const getPointerPct = (clientX: number, clientY: number) => {
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return { px: 0, py: 0 };
    const px = Math.max(0, Math.min(100, ((clientX - rect.left) / rect.width) * 100));
    const py = Math.max(0, Math.min(100, ((clientY - rect.top) / rect.height) * 100));
    return { px, py };
  };

  useEffect(() => {
    if (!isEditingCrop) return;

    const handleMove = (e: PointerEvent) => {
      const mode = dragRef.current;
      if (!mode) return;
      const { px, py } = getPointerPct(e.clientX, e.clientY);

      if (mode.type === 'draw') {
        const x = Math.min(mode.startX, px);
        const y = Math.min(mode.startY, py);
        const w = Math.max(4, Math.abs(px - mode.startX));
        const h = Math.max(4, Math.abs(py - mode.startY));
        setDraft({
          x,
          y,
          w: Math.min(100 - x, w),
          h: Math.min(100 - y, h),
        });
      } else if (mode.type === 'move') {
        const dx = px - mode.startX;
        const dy = py - mode.startY;
        const nx = Math.max(0, Math.min(100 - mode.orig.w, mode.orig.x + dx));
        const ny = Math.max(0, Math.min(100 - mode.orig.h, mode.orig.y + dy));
        setDraft({ ...mode.orig, x: nx, y: ny });
      } else if (mode.type === 'resize') {
        const { orig, corner } = mode;
        let x1 = orig.x;
        let y1 = orig.y;
        let x2 = orig.x + orig.w;
        let y2 = orig.y + orig.h;

        if (corner.includes('w')) x1 = Math.min(x2 - 4, Math.max(0, px));
        if (corner.includes('e')) x2 = Math.max(x1 + 4, Math.min(100, px));
        if (corner.includes('n')) y1 = Math.min(y2 - 4, Math.max(0, py));
        if (corner.includes('s')) y2 = Math.max(y1 + 4, Math.min(100, py));

        setDraft({ x: x1, y: y1, w: x2 - x1, h: y2 - y1 });
      }
    };

    const handleUp = () => {
      dragRef.current = null;
    };

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
    };
  }, [isEditingCrop]);

  const applyPresetRatio = (targetAspect: number | null) => {
    if (targetAspect === null) {
      setDraft({ x: 0, y: 0, w: 100, h: 100 });
      return;
    }
    const imgAspect = naturalSize.w / Math.max(1, naturalSize.h);
    const w = 74;
    const h = Math.min(90, Math.max(15, (w * imgAspect) / targetAspect));
    const finalW = h >= 90 ? (90 * targetAspect) / imgAspect : w;
    setDraft({
      x: Math.max(0, (100 - finalW) / 2),
      y: Math.max(0, (100 - h) / 2),
      w: Math.min(100, finalW),
      h: Math.min(100, h),
    });
  };

  const handleAutoTrim = async () => {
    if (!sourceUrl) return;
    const trimmed = await autoTrimWhiteBorders(sourceUrl);
    setDraft(trimmed);
  };

  const handleSave = async () => {
    if (!activeDoc) return;
    setSaving(true);
    try {
      await onSaveCrop(activeDoc.id, {
        crop_x: Number(draft.x.toFixed(2)),
        crop_y: Number(draft.y.toFixed(2)),
        crop_w: Number(draft.w.toFixed(2)),
        crop_h: Number(draft.h.toFixed(2)),
        rotacion,
        pagina_pdf: pageNum,
        preview_size: previewSize,
      });
      setIsEditingCrop(false);
    } finally {
      setSaving(false);
    }
  };

  const handleDownloadCropped = () => {
    if (!activeDoc || !croppedPreviewUrl) return;
    const link = document.createElement('a');
    link.download = `recorte_${activeDoc.titulo.replace(/\s+/g, '_').toLowerCase()}.png`;
    link.href = croppedPreviewUrl;
    link.click();
  };

  return (
    <div className="bg-[#121216] border border-white/[0.08] rounded-xl overflow-hidden sticky top-6">
      {/* Cabecera del visor */}
      <div className="px-5 py-4 border-b border-white/[0.08] flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-white">Visor de Documentos</h2>
          {activeDoc && (
            <p className="text-xs text-zinc-400 mt-0.5">
              {activeDoc.tipo}
              {activeDoc.es_principal_dni === 1 ? ' · Principal' : ''}
              {activeDoc.fecha_documento ? ` · ${activeDoc.fecha_documento}` : ''}
            </p>
          )}
        </div>

        {documentos.length > 0 && (
          <select
            aria-label="Seleccionar documento a visualizar"
            value={activeDoc?.id ?? ''}
            onChange={(e) => onSelectDoc(Number(e.target.value))}
            className="max-w-[230px] bg-[#09090B] border border-white/10 rounded-lg px-3 py-1.5 text-xs text-zinc-100 focus:outline-none focus:border-red-500"
          >
            {documentos.map((doc) => (
              <option key={doc.id} value={doc.id}>
                {doc.tipo}: {doc.titulo}
              </option>
            ))}
          </select>
        )}
      </div>

      {/* Área de visualización */}
      <div className="p-5">
        {!activeDoc ? (
          <div className="h-72 rounded-lg border border-dashed border-white/10 bg-[#09090B] flex flex-col items-center justify-center p-6 text-center">
            <FileText className="w-8 h-8 text-zinc-600 mb-3" />
            <p className="text-sm font-medium text-zinc-300">Sin DNI, pasaporte ni documentos</p>
            <p className="text-xs text-zinc-500 mt-1 max-w-xs">
              Sube fotos o PDFs de DNI, pasaporte, declaraciones o permisos para previsualizarlos sin márgenes blancos.
            </p>
            {canEdit && (
              <button
                onClick={onUploadClick}
                className="mt-4 px-4 py-2 rounded-lg bg-red-600 hover:bg-red-500 text-xs font-medium text-white transition-colors whitespace-nowrap shrink-0"
              >
                Subir Primer Documento
              </button>
            )}
          </div>
        ) : imgError ? (
          <div className="h-72 rounded-lg border border-white/10 bg-[#09090B] flex flex-col items-center justify-center p-6 text-center">
            <FileText className="w-8 h-8 text-red-500/70 mb-2" />
            <p className="text-sm text-zinc-300">{activeDoc.titulo}</p>
            <p className="text-xs text-zinc-500 mt-1">{imgError}</p>
          </div>
        ) : !isEditingCrop ? (
          /* MODO VISTA RECORTADA LIMPIA (CLICABLE PARA AMPLIAR A TAMAÑO ELEGIDO) */
          <div className="space-y-4">
            <div
              onClick={() => onOpenLightbox(activeDoc)}
              title="Haz clic para abrir el documento sin bordes blancos y elegir el tamaño"
              className="group relative rounded-lg overflow-hidden border border-white/10 hover:border-red-500/60 bg-[#09090B] cursor-pointer transition-colors flex items-center justify-center min-h-[160px]"
            >
              {loadingSource && !croppedPreviewUrl ? (
                <span className="text-xs text-zinc-500 py-14">Procesando vista limpia...</span>
              ) : (
                <img
                  src={croppedPreviewUrl || sourceUrl}
                  alt={activeDoc.titulo}
                  referrerPolicy="no-referrer"
                  className="w-full h-auto block select-none"
                />
              )}
              <div className="absolute bottom-2.5 right-2.5 px-2.5 py-1 rounded-md bg-black/75 border border-white/15 text-xs text-zinc-200 opacity-0 group-hover:opacity-100 transition-opacity inline-flex items-center gap-1.5">
                <Expand className="w-3 h-3 text-red-400" /> Abrir y elegir tamaño
              </div>
            </div>

            {isPdf && numPages > 1 && (
              <div className="flex items-center justify-between text-xs text-zinc-400 bg-[#09090B] border border-white/10 rounded-lg px-3 py-1.5">
                <span>Página del PDF</span>
                <div className="inline-flex items-center gap-2">
                  <button
                    type="button"
                    disabled={pageNum <= 1}
                    onClick={() => setPageNum((p) => Math.max(1, p - 1))}
                    className="p-1 text-zinc-300 hover:text-white disabled:opacity-30"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </button>
                  <span className="font-mono tabular-nums">
                    {pageNum} / {numPages}
                  </span>
                  <button
                    type="button"
                    disabled={pageNum >= numPages}
                    onClick={() => setPageNum((p) => Math.min(numPages, p + 1))}
                    className="p-1 text-zinc-300 hover:text-white disabled:opacity-30"
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}

            {/* Controles del visor */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => onOpenLightbox(activeDoc)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-red-600 hover:bg-red-500 text-xs font-medium text-white transition-colors whitespace-nowrap shrink-0"
                >
                  <Expand className="w-3.5 h-3.5" />
                  Previsualizar
                </button>

                {canEdit && (
                  <button
                    type="button"
                    onClick={() => {
                      setDraft({
                        x: Number(activeDoc.crop_x ?? 0),
                        y: Number(activeDoc.crop_y ?? 0),
                        w: Math.max(4, Number(activeDoc.crop_w ?? 100)),
                        h: Math.max(4, Number(activeDoc.crop_h ?? 100)),
                      });
                      setShowFullUnclipped(false);
                      setIsEditingCrop(true);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-white/10 bg-[#09090B] hover:bg-white/5 text-xs font-medium text-zinc-200 transition-colors whitespace-nowrap shrink-0"
                  >
                    <Crop className="w-3.5 h-3.5 text-red-400" />
                    Recortar
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setShowFullUnclipped((v) => !v)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-white/10 bg-[#09090B] hover:bg-white/5 text-xs font-medium text-zinc-300 transition-colors whitespace-nowrap shrink-0"
                >
                  <Maximize2 className="w-3.5 h-3.5" />
                  {showFullUnclipped ? 'Ver recorte' : 'Original'}
                </button>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    downloadAuthenticatedFile(
                      activeDoc.archivo_url,
                      activeDoc.nombre_archivo || activeDoc.titulo
                    )
                  }
                  title="Descargar archivo original (PDF o imagen)"
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-white/10 bg-[#09090B] hover:bg-white/5 text-xs text-zinc-200 transition-colors whitespace-nowrap shrink-0"
                >
                  <Download className="w-3.5 h-3.5 text-red-400" />
                  Archivo
                </button>
                <button
                  type="button"
                  onClick={handleDownloadCropped}
                  title="Descargar imagen recortada PNG"
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-white/10 bg-[#09090B] hover:bg-white/5 text-xs text-zinc-300 transition-colors whitespace-nowrap shrink-0"
                >
                  <Download className="w-3.5 h-3.5" />
                  PNG
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between text-xs text-zinc-500 border-t border-white/[0.06] pt-3">
              <span className="truncate">{activeDoc.titulo}</span>
              <span className="font-mono tabular-nums shrink-0 ml-2">
                {Math.round(activeCrop.w)}% × {Math.round(activeCrop.h)}%
              </span>
            </div>
          </div>
        ) : (
          /* MODO EDITOR DE RECORTE INTERACTIVO (SOPORTA IMÁGENES Y PDFs) */
          <div className="space-y-3">
            <div className="flex items-center justify-between text-xs text-zinc-300">
              <span>Arrastra sobre el documento o usa Quitar blanco</span>
              <span className="font-mono tabular-nums text-red-400">
                {Math.round(draft.w)}×{Math.round(draft.h)}%
              </span>
            </div>

            <div
              ref={stageRef}
              onPointerDown={(e) => {
                if ((e.target as HTMLElement).dataset.handle) return;
                const { px, py } = getPointerPct(e.clientX, e.clientY);
                dragRef.current = { type: 'draw', startX: px, startY: py };
                setDraft({ x: px, y: py, w: 4, h: 4 });
              }}
              className="relative w-full rounded-lg overflow-hidden border border-red-500/60 bg-black select-none cursor-crosshair touch-none"
            >
              <img
                src={sourceUrl}
                alt={activeDoc.titulo}
                referrerPolicy="no-referrer"
                onLoad={(e) => {
                  const target = e.currentTarget;
                  if (target.naturalWidth && target.naturalHeight) {
                    setNaturalSize({ w: target.naturalWidth, h: target.naturalHeight });
                  }
                }}
                className="w-full block pointer-events-none opacity-45"
                style={{ transform: `rotate(${rotacion}deg)` }}
              />

              <div
                data-handle="move"
                onPointerDown={(e) => {
                  e.stopPropagation();
                  const { px, py } = getPointerPct(e.clientX, e.clientY);
                  dragRef.current = { type: 'move', startX: px, startY: py, orig: { ...draft } };
                }}
                className="absolute border-2 border-red-500 shadow-[0_0_0_9999px_rgba(0,0,0,0.55)] cursor-move"
                style={{
                  left: `${draft.x}%`,
                  top: `${draft.y}%`,
                  width: `${draft.w}%`,
                  height: `${draft.h}%`,
                }}
              >
                <div className="absolute inset-0 pointer-events-none grid grid-cols-3 grid-rows-3 opacity-35">
                  <div className="border-r border-b border-white/40" />
                  <div className="border-r border-b border-white/40" />
                  <div className="border-b border-white/40" />
                  <div className="border-r border-b border-white/40" />
                  <div className="border-r border-b border-white/40" />
                  <div className="border-b border-white/40" />
                  <div className="border-r border-white/40" />
                  <div className="border-r border-white/40" />
                  <div />
                </div>

                {(['nw', 'ne', 'sw', 'se'] as const).map((corner) => {
                  const posClass =
                    corner === 'nw'
                      ? '-top-1.5 -left-1.5 cursor-nwse-resize'
                      : corner === 'ne'
                        ? '-top-1.5 -right-1.5 cursor-nesw-resize'
                        : corner === 'sw'
                          ? '-bottom-1.5 -left-1.5 cursor-nesw-resize'
                          : '-bottom-1.5 -right-1.5 cursor-nwse-resize';

                  return (
                    <div
                      key={corner}
                      data-handle={corner}
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        const { px, py } = getPointerPct(e.clientX, e.clientY);
                        dragRef.current = {
                          type: 'resize',
                          corner,
                          startX: px,
                          startY: py,
                          orig: { ...draft },
                        };
                      }}
                      className={`absolute w-3.5 h-3.5 rounded-sm bg-red-600 border border-white ${posClass}`}
                    />
                  );
                })}
              </div>
            </div>

            {isPdf && numPages > 1 && (
              <div className="flex items-center justify-between text-xs text-zinc-400">
                <span>Seleccionar página del PDF:</span>
                <div className="inline-flex items-center gap-2">
                  <button
                    type="button"
                    disabled={pageNum <= 1}
                    onClick={() => setPageNum((p) => Math.max(1, p - 1))}
                    className="px-2 py-1 rounded border border-white/10 disabled:opacity-30"
                  >
                    Anterior
                  </button>
                  <span className="font-mono">
                    {pageNum}/{numPages}
                  </span>
                  <button
                    type="button"
                    disabled={pageNum >= numPages}
                    onClick={() => setPageNum((p) => Math.min(numPages, p + 1))}
                    className="px-2 py-1 rounded border border-white/10 disabled:opacity-30"
                  >
                    Siguiente
                  </button>
                </div>
              </div>
            )}

            {/* Presets rápidos de proporción + Quitar blanco automático */}
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={handleAutoTrim}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-red-950/50 border border-red-500/50 hover:bg-red-950 text-xs font-medium text-red-200 whitespace-nowrap shrink-0"
              >
                <Scissors className="w-3 h-3" /> Quitar blanco (Auto)
              </button>
              <button
                type="button"
                onClick={() => applyPresetRatio(1.42)}
                className="px-2.5 py-1 rounded-md bg-[#09090B] border border-white/10 hover:border-red-500/50 text-xs text-zinc-300 whitespace-nowrap shrink-0"
              >
                Pasaporte
              </button>
              <button
                type="button"
                onClick={() => applyPresetRatio(1.58)}
                className="px-2.5 py-1 rounded-md bg-[#09090B] border border-white/10 hover:border-red-500/50 text-xs text-zinc-300 whitespace-nowrap shrink-0"
              >
                Tarjeta DNI
              </button>
              <button
                type="button"
                onClick={() => applyPresetRatio(1)}
                className="px-2.5 py-1 rounded-md bg-[#09090B] border border-white/10 hover:border-red-500/50 text-xs text-zinc-300 whitespace-nowrap shrink-0"
              >
                Foto 1:1
              </button>
              <button
                type="button"
                onClick={() => applyPresetRatio(0.71)}
                className="px-2.5 py-1 rounded-md bg-[#09090B] border border-white/10 hover:border-red-500/50 text-xs text-zinc-300 whitespace-nowrap shrink-0"
              >
                Folio A4
              </button>
              <button
                type="button"
                onClick={() => setRotacion((r) => normalizeRotationDeg(r + 90))}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#09090B] border border-white/10 hover:border-red-500/50 text-xs text-zinc-300 whitespace-nowrap shrink-0"
              >
                <RotateCw className="w-3 h-3" /> +90°
              </button>
              <button
                type="button"
                onClick={() => {
                  setRotacion(0);
                  applyPresetRatio(null);
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#09090B] border border-white/10 hover:border-red-500/50 text-xs text-zinc-400 whitespace-nowrap shrink-0"
              >
                <RotateCcw className="w-3 h-3" /> Todo
              </button>
            </div>

            {/* Ajuste fino de inclinación en grados para documentos escaneados torcidos */}
            <div className="p-2.5 rounded-lg bg-[#09090B] border border-white/10 space-y-2">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="text-zinc-300 font-medium">Enderezar inclinación</span>
                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    step={0.5}
                    min={-180}
                    max={180}
                    aria-label="Ángulo de rotación en grados"
                    value={rotacion}
                    onChange={(e) => setRotacion(normalizeRotationDeg(Number(e.target.value)))}
                    className="w-16 bg-[#121216] border border-white/15 rounded px-1.5 py-0.5 text-right text-xs font-mono text-white focus:outline-none focus:border-red-500"
                  />
                  <span className="text-zinc-400 font-mono">°</span>
                  {rotacion !== 0 && (
                    <button
                      type="button"
                      onClick={() => setRotacion(0)}
                      className="text-[11px] text-red-400 hover:text-red-300 ml-1"
                    >
                      0°
                    </button>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2">
                <input
                  type="range"
                  min={-45}
                  max={45}
                  step={0.5}
                  value={Math.max(-45, Math.min(45, rotacion))}
                  aria-label="Deslizador de inclinación"
                  onChange={(e) => setRotacion(normalizeRotationDeg(Number(e.target.value)))}
                  className="flex-1 accent-red-600 cursor-pointer"
                />
              </div>

              <div className="flex flex-wrap items-center gap-1">
                {[-5, -1, -0.5, 0.5, 1, 5].map((delta) => (
                  <button
                    key={delta}
                    type="button"
                    onClick={() => setRotacion((r) => normalizeRotationDeg(r + delta))}
                    className="px-2 py-0.5 rounded bg-[#121216] border border-white/10 hover:border-red-500/50 text-[11px] font-mono text-zinc-300"
                  >
                    {delta > 0 ? `+${delta}°` : `${delta}°`}
                  </button>
                ))}
              </div>

              {editLivePreviewUrl && (
                <div className="pt-1.5 border-t border-white/[0.06] flex items-center gap-3">
                  <div className="w-24 h-16 rounded border border-white/10 bg-[#121216] flex items-center justify-center overflow-hidden shrink-0">
                    <img
                      src={editLivePreviewUrl}
                      alt="Vista resultado"
                      className="max-w-full max-h-full object-contain"
                    />
                  </div>
                  <div className="text-[11px] text-zinc-400 leading-relaxed">
                    Vista previa del resultado con recorte e inclinación ({rotacion}°).
                  </div>
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-white/[0.06]">
              <button
                type="button"
                onClick={() => setIsEditingCrop(false)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-white/10 text-xs font-medium text-zinc-300 hover:bg-white/5 whitespace-nowrap shrink-0"
              >
                <X className="w-3.5 h-3.5" /> Cancelar
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={handleSave}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-red-600 hover:bg-red-500 disabled:opacity-50 text-xs font-medium text-white transition-colors whitespace-nowrap shrink-0"
              >
                <Check className="w-3.5 h-3.5" />
                {saving ? 'Guardando...' : 'Guardar recorte'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
