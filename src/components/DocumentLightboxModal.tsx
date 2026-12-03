import React, { useEffect, useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Crop,
  Download,
  Edit3,
  ExternalLink,
  Printer,
  RotateCcw,
  RotateCw,
  Scissors,
  Sparkles,
  User,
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
import { PREVIEW_SIZE_PRESETS, getPreviewWidthPx } from '../lib/utils';
import type { Documento } from '../types';

type EnhancePreset = 'original' | 'crisp' | 'bw';

interface Props {
  documento: Documento;
  allDocs?: Documento[];
  canEdit: boolean;
  onClose: () => void;
  onSelectDoc?: (doc: Documento) => void;
  onOpenCrop?: (doc: Documento) => void;
  onEditDoc?: (doc: Documento) => void;
  onOpenPersona?: (personaId: number) => void;
  onSaveCropAndSize?: (
    docId: number,
    payload: {
      crop_x: number;
      crop_y: number;
      crop_w: number;
      crop_h: number;
      rotacion: number;
      pagina_pdf?: number;
      preview_size?: string;
    }
  ) => Promise<void>;
}

export function DocumentLightboxModal({
  documento,
  allDocs,
  canEdit,
  onClose,
  onSelectDoc,
  onOpenCrop,
  onEditDoc,
  onOpenPersona,
  onSaveCropAndSize,
}: Props) {
  const isPdf = isPdfDocument(documento.mime_type, documento.archivo_url);
  const hasSavedCrop =
    Number(documento.crop_x) > 0.5 ||
    Number(documento.crop_y) > 0.5 ||
    Number(documento.crop_w) < 99.5 ||
    Number(documento.crop_h) < 99.5;

  const [pageNum, setPageNum] = useState<number>(documento.pagina_pdf || 1);
  const [numPages, setNumPages] = useState<number>(1);
  const [sourceUrl, setSourceUrl] = useState<string>('');
  const [renderedUrl, setRenderedUrl] = useState<string>('');
  const [renderedDims, setRenderedDims] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [autoTrimActive, setAutoTrimActive] = useState(!hasSavedCrop);
  const [activeCrop, setActiveCrop] = useState({
    x: Number(documento.crop_x ?? 0),
    y: Number(documento.crop_y ?? 0),
    w: Math.max(4, Number(documento.crop_w ?? 100)),
    h: Math.max(4, Number(documento.crop_h ?? 100)),
  });
  const [rotacion, setRotacion] = useState<number>(normalizeRotationDeg(Number(documento.rotacion ?? 0)));
  const [enhance, setEnhance] = useState<EnhancePreset>('original');

  const defaultSize =
    documento.preview_size ||
    (documento.tipo === 'Pasaporte' ? 'passport' : documento.tipo === 'DNI' ? 'card' : 'md');
  const [sizeKey, setSizeKey] = useState<string>(defaultSize);
  const [savingPref, setSavingPref] = useState(false);
  const [savedNotice, setSavedNotice] = useState('');

  useEffect(() => {
    const saved =
      Number(documento.crop_x) > 0.5 ||
      Number(documento.crop_y) > 0.5 ||
      Number(documento.crop_w) < 99.5 ||
      Number(documento.crop_h) < 99.5;
    setPageNum(documento.pagina_pdf || 1);
    setRotacion(normalizeRotationDeg(Number(documento.rotacion ?? 0)));
    setAutoTrimActive(!saved);
    setActiveCrop({
      x: Number(documento.crop_x ?? 0),
      y: Number(documento.crop_y ?? 0),
      w: Math.max(4, Number(documento.crop_w ?? 100)),
      h: Math.max(4, Number(documento.crop_h ?? 100)),
    });
    setSizeKey(
      documento.preview_size ||
        (documento.tipo === 'Pasaporte' ? 'passport' : documento.tipo === 'DNI' ? 'card' : 'md')
    );
    setEnhance('original');
    setSavedNotice('');
  }, [documento.id]);

  // Teclado: Escape para cerrar, flechas para cambiar de documento
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      } else if (allDocs && allDocs.length > 1 && onSelectDoc) {
        const idx = allDocs.findIndex((d) => d.id === documento.id);
        if (idx === -1) return;
        if (e.key === 'ArrowRight') {
          onSelectDoc(allDocs[(idx + 1) % allDocs.length]);
        } else if (e.key === 'ArrowLeft') {
          onSelectDoc(allDocs[(idx - 1 + allDocs.length) % allDocs.length]);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [allDocs, documento.id, onClose, onSelectDoc]);

  // 1. Cargar origen (imagen directa o página rasterizada del PDF)
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');

    async function loadSource() {
      try {
        if (isPdf) {
          const pdfPage = await renderPdfPageToDataUrl(documento.archivo_url, pageNum, 2.2);
          if (cancelled) return;
          setNumPages(pdfPage.numPages);
          setSourceUrl(pdfPage.dataUrl);
        } else {
          const blobUrl = await fetchAuthenticatedBlobUrl(documento.archivo_url);
          if (cancelled) return;
          setNumPages(1);
          setSourceUrl(blobUrl);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'No se pudo cargar el documento.');
          setLoading(false);
        }
      }
    }

    loadSource();
    return () => {
      cancelled = true;
    };
  }, [documento.archivo_url, isPdf, pageNum]);

  // 2. Si está activo el recorte automático de márgenes blancos, detectarlo sobre sourceUrl
  useEffect(() => {
    if (!sourceUrl) return;
    let cancelled = false;

    async function computeCrop() {
      if (autoTrimActive) {
        try {
          const detected = await autoTrimWhiteBorders(sourceUrl);
          if (!cancelled) {
            setActiveCrop(detected);
          }
        } catch {
          // fallback silencioso al recorte guardado
        }
      } else {
        setActiveCrop({
          x: Number(documento.crop_x ?? 0),
          y: Number(documento.crop_y ?? 0),
          w: Math.max(4, Number(documento.crop_w ?? 100)),
          h: Math.max(4, Number(documento.crop_h ?? 100)),
        });
      }
    }

    computeCrop();
    return () => {
      cancelled = true;
    };
  }, [sourceUrl, autoTrimActive, documento.crop_x, documento.crop_y, documento.crop_w, documento.crop_h]);

  // 3. Renderizar SOLO el documento recortado (sin ningún borde blanco)
  useEffect(() => {
    if (!sourceUrl) return;
    let cancelled = false;
    if (!renderedUrl) setLoading(true);

    const filters =
      enhance === 'crisp'
        ? { brightness: 105, contrast: 128, grayscale: false }
        : enhance === 'bw'
          ? { brightness: 108, contrast: 155, grayscale: true }
          : undefined;

    renderCroppedDataUrl(sourceUrl, { ...activeCrop, rotacion }, filters)
      .then((res) => {
        if (cancelled) return;
        setRenderedUrl(res.dataUrl);
        setRenderedDims({ w: res.width, h: res.height });
        setLoading(false);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Error al procesar la vista.');
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [sourceUrl, activeCrop, rotacion, enhance]);

  const widthPx = useMemo(() => getPreviewWidthPx(sizeKey), [sizeKey]);
  const sliderVal = widthPx ?? 1040;

  const persistPreferences = async (nextSize = sizeKey, nextCrop = activeCrop, nextRot = rotacion) => {
    if (!canEdit || !onSaveCropAndSize || documento.id <= 0) return;
    setSavingPref(true);
    setSavedNotice('');
    try {
      await onSaveCropAndSize(documento.id, {
        crop_x: Number(nextCrop.x.toFixed(2)),
        crop_y: Number(nextCrop.y.toFixed(2)),
        crop_w: Number(nextCrop.w.toFixed(2)),
        crop_h: Number(nextCrop.h.toFixed(2)),
        rotacion: normalizeRotationDeg(nextRot),
        pagina_pdf: pageNum,
        preview_size: nextSize,
      });
      setSavedNotice('Tamaño, giro y recorte guardados');
      setTimeout(() => setSavedNotice(''), 2200);
    } finally {
      setSavingPref(false);
    }
  };

  const handleDownloadCropped = () => {
    if (!renderedUrl) return;
    const link = document.createElement('a');
    link.download = `${documento.titulo.replace(/\s+/g, '_').toLowerCase()}_recorte.png`;
    link.href = renderedUrl;
    link.click();
  };

  const handlePrintCropped = () => {
    if (!renderedUrl) return;
    document.body.classList.add('printing-document');
    window.print();
    setTimeout(() => {
      document.body.classList.remove('printing-document');
    }, 500);
  };

  const docIndex = allDocs ? allDocs.findIndex((d) => d.id === documento.id) : -1;

  return (
    <div
      className="print-document-portal fixed inset-0 z-50 flex flex-col bg-black/88 backdrop-blur-md"
      onClick={onClose}
    >
      {/* Barra superior: título, navegación y cierre */}
      <div
        className="print-hide px-4 sm:px-6 py-3.5 border-b border-white/10 bg-[#0B0B0E]/95 flex flex-wrap items-center justify-between gap-3"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="min-w-0 flex items-center gap-3">
          <div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-medium text-red-400">{documento.tipo}</span>
              {documento.persona_nombre && (
                <>
                  <span className="text-zinc-600">·</span>
                  <span className="text-xs text-zinc-400 truncate">{documento.persona_nombre}</span>
                </>
              )}
              {documento.vehiculo_matricula && (
                <>
                  <span className="text-zinc-600">·</span>
                  <span className="text-xs font-mono text-zinc-300 truncate">{documento.vehiculo_matricula}</span>
                </>
              )}
              {renderedDims.w > 0 && (
                <>
                  <span className="text-zinc-600">·</span>
                  <span className="text-xs font-mono tabular-nums text-zinc-500">
                    {renderedDims.w}×{renderedDims.h}px
                  </span>
                </>
              )}
            </div>
            <h3 className="text-sm sm:text-base font-semibold text-white truncate">
              {documento.titulo}
            </h3>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {allDocs && allDocs.length > 1 && onSelectDoc && docIndex >= 0 && (
            <div className="inline-flex items-center rounded-lg border border-white/10 bg-[#121216]">
              <button
                type="button"
                onClick={() => onSelectDoc(allDocs[(docIndex - 1 + allDocs.length) % allDocs.length])}
                title="Documento anterior"
                className="p-2 text-zinc-300 hover:text-white hover:bg-white/5 rounded-l-lg"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="px-2 text-xs font-mono tabular-nums text-zinc-400">
                {docIndex + 1}/{allDocs.length}
              </span>
              <button
                type="button"
                onClick={() => onSelectDoc(allDocs[(docIndex + 1) % allDocs.length])}
                title="Siguiente documento"
                className="p-2 text-zinc-300 hover:text-white hover:bg-white/5 rounded-r-lg"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          )}

          {onOpenPersona && documento.persona_id && documento.persona_id > 0 ? (
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenPersona(documento.persona_id!);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-white/10 bg-[#121216] hover:bg-white/5 text-xs text-zinc-200 whitespace-nowrap"
            >
              <User className="w-3.5 h-3.5 text-red-400" />
              Ver ficha
            </button>
          ) : null}

          <button
            type="button"
            onClick={() =>
              downloadAuthenticatedFile(
                documento.archivo_url,
                documento.nombre_archivo || documento.titulo
              )
            }
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-white/10 bg-[#121216] hover:bg-white/5 text-xs text-zinc-200 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5 text-red-400" />
            Descargar original
          </button>

          {canEdit && onEditDoc && documento.id > 0 && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onEditDoc(documento);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-white/10 bg-[#121216] hover:bg-white/5 text-xs text-zinc-200 whitespace-nowrap"
            >
              <Edit3 className="w-3.5 h-3.5 text-red-400" />
              Editar datos
            </button>
          )}

          {canEdit && onOpenCrop && documento.id > 0 && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenCrop(documento);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-500 text-xs font-medium text-white whitespace-nowrap"
            >
              <Crop className="w-3.5 h-3.5" />
              Ajustar recorte
            </button>
          )}

          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar vista previa"
            className="p-2 rounded-lg border border-white/10 text-zinc-300 hover:text-white hover:bg-white/5"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Barra de controles: Selector de tamaño + Quitar blanco + Realce + PDF */}
      <div
        className="print-hide px-4 sm:px-6 py-2.5 border-b border-white/[0.08] bg-[#121216]/95 flex flex-wrap items-center justify-between gap-3"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Selector de tamaño */}
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-zinc-400 whitespace-nowrap">Tamaño:</span>
          <div className="inline-flex flex-wrap items-center gap-1 p-0.5 rounded-lg bg-[#09090B] border border-white/10">
            {PREVIEW_SIZE_PRESETS.map((preset) => {
              const active = sizeKey === preset.key;
              return (
                <button
                  key={preset.key}
                  type="button"
                  onClick={() => setSizeKey(preset.key)}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                    active ? 'bg-red-600 text-white' : 'text-zinc-400 hover:text-zinc-100'
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>

          <div className="hidden sm:flex items-center gap-2 ml-1">
            <input
              type="range"
              min={240}
              max={1100}
              step={10}
              value={sliderVal}
              aria-label="Ajustar ancho en píxeles"
              onChange={(e) => setSizeKey(`px:${e.target.value}`)}
              className="w-28 accent-red-600 cursor-pointer"
            />
            <span className="text-xs font-mono tabular-nums text-zinc-400 w-14">
              {widthPx ? `${widthPx}px` : '100%'}
            </span>
          </div>
        </div>

        {/* Herramientas útiles de documento */}
        <div className="flex flex-wrap items-center gap-2">
          {isPdf && numPages > 1 && (
            <div className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-[#09090B] px-1.5 py-1">
              <button
                type="button"
                disabled={pageNum <= 1}
                onClick={() => setPageNum((p) => Math.max(1, p - 1))}
                className="p-0.5 text-zinc-300 hover:text-white disabled:opacity-30"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <span className="text-xs font-mono tabular-nums text-zinc-300 px-1">
                Pág {pageNum}/{numPages}
              </span>
              <button
                type="button"
                disabled={pageNum >= numPages}
                onClick={() => setPageNum((p) => Math.min(numPages, p + 1))}
                className="p-0.5 text-zinc-300 hover:text-white disabled:opacity-30"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={() => setAutoTrimActive((v) => !v)}
            title="Recortar automáticamente bordes blancos del escáner"
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap ${
              autoTrimActive
                ? 'border-red-500/60 bg-red-950/40 text-red-300'
                : 'border-white/10 bg-[#09090B] text-zinc-300 hover:bg-white/5'
            }`}
          >
            <Scissors className="w-3.5 h-3.5" />
            {autoTrimActive ? 'Sin blanco (Auto)' : 'Quitar blanco'}
          </button>

          <button
            type="button"
            onClick={() =>
              setEnhance((prev) =>
                prev === 'original' ? 'crisp' : prev === 'crisp' ? 'bw' : 'original'
              )
            }
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap ${
              enhance !== 'original'
                ? 'border-red-500/50 bg-red-950/30 text-red-300'
                : 'border-white/10 bg-[#09090B] text-zinc-300 hover:bg-white/5'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            {enhance === 'original'
              ? 'Realce: Original'
              : enhance === 'crisp'
                ? 'Realce: Nítido'
                : 'Realce: B/N'}
          </button>

          <div className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-[#09090B] px-1.5 py-1">
            <button
              type="button"
              onClick={() => setRotacion((r) => normalizeRotationDeg(r - 1))}
              title="Girar -1 grado"
              className="px-1.5 py-0.5 rounded hover:bg-white/10 text-[11px] font-mono text-zinc-300"
            >
              -1°
            </button>
            <button
              type="button"
              onClick={() => setRotacion((r) => normalizeRotationDeg(r - 0.5))}
              title="Girar -0.5 grados"
              className="px-1.5 py-0.5 rounded hover:bg-white/10 text-[11px] font-mono text-zinc-400 hidden md:inline"
            >
              -0.5°
            </button>
            <input
              type="number"
              step={0.5}
              min={-180}
              max={180}
              value={rotacion}
              aria-label="Ángulo en grados"
              onChange={(e) => setRotacion(normalizeRotationDeg(Number(e.target.value)))}
              className="w-14 bg-[#121216] border border-white/15 rounded px-1 py-0.5 text-center text-xs font-mono text-white focus:outline-none focus:border-red-500"
            />
            <span className="text-[11px] text-zinc-500 font-mono">°</span>
            <button
              type="button"
              onClick={() => setRotacion((r) => normalizeRotationDeg(r + 0.5))}
              title="Girar +0.5 grados"
              className="px-1.5 py-0.5 rounded hover:bg-white/10 text-[11px] font-mono text-zinc-400 hidden md:inline"
            >
              +0.5°
            </button>
            <button
              type="button"
              onClick={() => setRotacion((r) => normalizeRotationDeg(r + 1))}
              title="Girar +1 grado"
              className="px-1.5 py-0.5 rounded hover:bg-white/10 text-[11px] font-mono text-zinc-300"
            >
              +1°
            </button>
            <button
              type="button"
              onClick={() => setRotacion((r) => normalizeRotationDeg(r + 90))}
              title="Girar +90 grados"
              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded hover:bg-white/10 text-[11px] font-mono text-zinc-200 border-l border-white/10 ml-0.5 pl-2"
            >
              <RotateCw className="w-3 h-3" />
              90°
            </button>
            {rotacion !== 0 && (
              <button
                type="button"
                onClick={() => setRotacion(0)}
                title="Restablecer ángulo a 0°"
                className="p-0.5 rounded hover:bg-white/10 text-red-400"
              >
                <RotateCcw className="w-3 h-3" />
              </button>
            )}
          </div>

          {canEdit && onSaveCropAndSize && documento.id > 0 && (
            <button
              type="button"
              disabled={savingPref}
              onClick={() => persistPreferences()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-600/90 hover:bg-red-500 disabled:opacity-50 text-xs font-medium text-white whitespace-nowrap"
            >
              {savingPref ? 'Guardando...' : 'Fijar vista y giro'}
            </button>
          )}
        </div>
      </div>

      {/* Área central: SOLO el documento recortado a tamaño exacto, sin bordes blancos */}
      <div
        className="flex-1 overflow-auto flex flex-col items-center justify-center p-4 sm:p-8"
        onClick={onClose}
      >
        <div
          className="relative flex flex-col items-center justify-center max-w-full"
          onClick={(e) => e.stopPropagation()}
        >
          {savedNotice && (
            <div className="print-hide mb-3 px-3 py-1 rounded-md bg-emerald-950/80 border border-emerald-500/40 text-xs text-emerald-200">
              {savedNotice}
            </div>
          )}

          {loading ? (
            <div className="w-72 h-48 rounded-xl border border-white/10 bg-[#121216] flex items-center justify-center text-xs text-zinc-400">
              Recortando márgenes y optimizando vista...
            </div>
          ) : error ? (
            <div className="p-6 rounded-xl border border-red-500/30 bg-[#121216] text-center space-y-3">
              <p className="text-sm text-red-300">{error}</p>
              <button
                type="button"
                onClick={() =>
                  downloadAuthenticatedFile(
                    documento.archivo_url,
                    documento.nombre_archivo || documento.titulo
                  )
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-600 text-xs text-white"
              >
                <ExternalLink className="w-3.5 h-3.5" /> Descargar original
              </button>
            </div>
          ) : (
            <div
              className="rounded-lg overflow-hidden shadow-[0_24px_70px_rgba(0,0,0,0.85)] border border-white/15 bg-transparent transition-all duration-150"
              style={{
                width: widthPx ? `min(${widthPx}px, 92vw)` : 'min(1150px, 94vw)',
              }}
            >
              <img
                src={renderedUrl}
                alt={documento.titulo}
                className="print-only-canvas w-full h-auto block select-none"
              />
            </div>
          )}
        </div>
      </div>

      {/* Pie de acciones rápidas */}
      <div
        className="print-hide px-4 sm:px-6 py-3 border-t border-white/10 bg-[#0B0B0E]/95 flex flex-wrap items-center justify-between gap-3 text-xs text-zinc-400"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="truncate">
          {documento.nombre_archivo || documento.titulo}
          {documento.fecha_documento ? ` · Doc: ${documento.fecha_documento}` : ''}
          {documento.fecha_caducidad ? ` · Caduca: ${documento.fecha_caducidad}` : ''}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={!renderedUrl}
            onClick={handlePrintCropped}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-white/10 bg-[#121216] hover:bg-white/5 text-zinc-200 disabled:opacity-40 whitespace-nowrap"
          >
            <Printer className="w-3.5 h-3.5" /> Imprimir solo recorte
          </button>
          <button
            type="button"
            disabled={!renderedUrl}
            onClick={handleDownloadCropped}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-white/10 bg-[#121216] hover:bg-white/5 text-zinc-200 disabled:opacity-40 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" /> Descargar PNG limpio
          </button>
          <button
            type="button"
            onClick={() =>
              downloadAuthenticatedFile(
                documento.archivo_url,
                documento.nombre_archivo || documento.titulo
              )
            }
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-600/90 hover:bg-red-500 text-white font-medium whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" /> Descargar original
          </button>
        </div>
      </div>
    </div>
  );
}
