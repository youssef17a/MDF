import React, { useCallback, useEffect, useState } from 'react';
import { Car, Download, Edit3, Expand, FileText, Trash2, Upload, X } from 'lucide-react';
import { apiFetch, apiJson, downloadAuthenticatedFile } from '../lib/api';
import type { Documento, Persona, Vehiculo } from '../types';
import { DocCardPreview } from './DocCardPreview';
import { DocumentLightboxModal } from './DocumentLightboxModal';
import { DocumentoEditModal, DocumentoUploadModal } from './Modals';

interface Props {
  vehiculo: Vehiculo;
  personas: Persona[];
  vehiculos: Vehiculo[];
  canEdit: boolean;
  onClose: () => void;
  onUpdated: () => Promise<void>;
  onOpenPersona?: (personaId: number) => void;
}

export function VehiculoDocumentsModal({
  vehiculo,
  personas,
  vehiculos,
  canEdit,
  onClose,
  onUpdated,
  onOpenPersona,
}: Props) {
  const [docs, setDocs] = useState<Documento[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [uploadOpen, setUploadOpen] = useState(false);
  const [editingDoc, setEditingDoc] = useState<Documento | null>(null);
  const [lightboxDoc, setLightboxDoc] = useState<Documento | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);

  const loadDocs = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const list = await apiJson<Documento[]>(`/api/documentos?vehiculo_id=${vehiculo.id}`);
      setDocs(Array.isArray(list) ? list : []);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Error cargando documentos del vehículo');
    } finally {
      setLoading(false);
    }
  }, [vehiculo.id]);

  useEffect(() => {
    loadDocs();
  }, [loadDocs]);

  const handleDelete = async (docId: number) => {
    setError('');
    try {
      const res = await apiFetch(`/api/documentos/${docId}`, { method: 'DELETE' });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || 'No se pudo eliminar el documento');
      }
      setConfirmDeleteId(null);
      await loadDocs();
      await onUpdated();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Error eliminando documento');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-4xl bg-[#121216] border border-white/10 rounded-xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 border-b border-white/[0.08] flex flex-wrap items-center justify-between gap-4 bg-[#0D0D11]">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-lg bg-red-600/15 border border-red-500/30 flex items-center justify-center shrink-0">
              <Car className="w-5 h-5 text-red-400" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-sm font-semibold text-red-400">
                  {vehiculo.matricula}
                </span>
                <span className="text-zinc-600">·</span>
                <h2 className="text-base font-semibold text-white truncate">
                  {vehiculo.marca} {vehiculo.modelo}
                </h2>
              </div>
              <div className="text-xs text-zinc-400 mt-0.5 flex flex-wrap items-center gap-x-2">
                <span>
                  {vehiculo.persona_nombre ? (
                    <>
                      Titular:{' '}
                      {onOpenPersona && vehiculo.persona_id ? (
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onOpenPersona(vehiculo.persona_id!);
                          }}
                          className="text-zinc-200 hover:text-red-400 underline underline-offset-2"
                        >
                          {vehiculo.persona_nombre}
                        </button>
                      ) : (
                        vehiculo.persona_nombre
                      )}
                    </>
                  ) : (
                    'Sin titular asignado'
                  )}
                </span>
                {vehiculo.fecha_itv && (
                  <>
                    <span className="text-zinc-600">·</span>
                    <span className="font-mono">ITV: {vehiculo.fecha_itv}</span>
                  </>
                )}
                {vehiculo.seguro_compania && (
                  <>
                    <span className="text-zinc-600">·</span>
                    <span>{vehiculo.seguro_compania}</span>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {canEdit && (
              <button
                type="button"
                onClick={() => setUploadOpen(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-red-600 hover:bg-red-500 text-xs font-medium text-white transition-colors whitespace-nowrap"
              >
                <Upload className="w-3.5 h-3.5" /> Subir Documento
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-white/5"
              aria-label="Cerrar"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-6 overflow-y-auto space-y-4 flex-1">
          {error && (
            <div className="p-3 rounded-lg bg-red-950/50 border border-red-500/40 text-xs text-red-200">
              {error}
            </div>
          )}

          {loading ? (
            <div className="py-12 text-center text-sm text-zinc-400">
              Cargando documentos del vehículo...
            </div>
          ) : docs.length === 0 ? (
            <div className="py-12 px-6 text-center bg-[#09090B] border border-dashed border-white/10 rounded-xl">
              <FileText className="w-8 h-8 text-zinc-600 mx-auto mb-3" />
              <p className="text-sm font-medium text-zinc-200">
                Este vehículo todavía no tiene documentos subidos
              </p>
              <p className="text-xs text-zinc-500 mt-1 max-w-md mx-auto">
                Sube el permiso de circulación, ficha técnica / ITV, póliza de seguro o cualquier PDF/imagen asociada a{' '}
                <span className="font-mono text-zinc-300">{vehiculo.matricula}</span>.
              </p>
              {canEdit && (
                <button
                  type="button"
                  onClick={() => setUploadOpen(true)}
                  className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-red-600 hover:bg-red-500 text-xs font-medium text-white transition-colors"
                >
                  <Upload className="w-3.5 h-3.5" /> Subir primer documento
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {docs.map((doc) => (
                <div
                  key={doc.id}
                  onClick={() => setLightboxDoc(doc)}
                  className="group bg-[#09090B] border border-white/[0.08] hover:border-red-500/40 rounded-xl overflow-hidden cursor-pointer transition-colors flex flex-col"
                >
                  <div className="relative h-40 bg-black overflow-hidden border-b border-white/[0.06]">
                    <DocCardPreview doc={doc} />
                    <div className="absolute bottom-2 right-2 px-2 py-1 rounded bg-black/75 border border-white/15 text-xs text-zinc-200 opacity-0 group-hover:opacity-100 transition-opacity inline-flex items-center gap-1">
                      <Expand className="w-3 h-3 text-red-400" /> Abrir
                    </div>
                  </div>
                  <div className="p-3.5 flex-1 flex flex-col justify-between gap-2.5">
                    <div>
                      <div className="text-xs text-red-400 font-medium">{doc.tipo}</div>
                      <h3 className="text-sm font-semibold text-white mt-0.5 line-clamp-1">
                        {doc.titulo}
                      </h3>
                      <div className="text-xs text-zinc-500 font-mono mt-1 flex flex-wrap items-center gap-x-2">
                        <span>{doc.fecha_documento || 'Sin fecha'}</span>
                        {doc.fecha_caducidad && (
                          <span className={doc.aviso_silenciado === 1 ? 'text-zinc-400' : 'text-amber-400'}>
                            · Cad: {doc.fecha_caducidad}
                            {doc.aviso_silenciado === 1 ? ' (Silenciado)' : ''}
                          </span>
                        )}
                      </div>
                    </div>

                    <div
                      className="flex items-center justify-between gap-1 pt-2 border-t border-white/[0.06]"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() =>
                          downloadAuthenticatedFile(
                            doc.archivo_url,
                            doc.nombre_archivo || doc.titulo
                          )
                        }
                        title="Descargar archivo original"
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs text-zinc-300 hover:text-white hover:bg-white/5"
                      >
                        <Download className="w-3.5 h-3.5 text-red-400" /> Descargar
                      </button>

                      {canEdit && (
                        <div className="flex items-center gap-1">
                          {confirmDeleteId === doc.id ? (
                            <div className="flex items-center gap-1.5 text-xs">
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="px-2 py-1 rounded border border-white/10 text-zinc-300 hover:bg-white/5"
                              >
                                Cancelar
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDelete(doc.id)}
                                className="px-2 py-1 rounded bg-red-600 hover:bg-red-500 text-white font-medium"
                              >
                                Confirmar
                              </button>
                            </div>
                          ) : (
                            <>
                              <button
                                type="button"
                                onClick={() => setEditingDoc(doc)}
                                title="Editar parámetros del documento"
                                className="p-1.5 rounded-md text-zinc-400 hover:text-white hover:bg-white/5"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(doc.id)}
                                title="Eliminar documento"
                                className="p-1.5 rounded-md text-zinc-400 hover:text-red-400 hover:bg-red-950/30"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {canEdit && uploadOpen && (
        <DocumentoUploadModal
          personas={personas}
          vehiculos={vehiculos}
          defaultVehiculoId={vehiculo.id}
          onClose={() => setUploadOpen(false)}
          onUploaded={async () => {
            await loadDocs();
            await onUpdated();
          }}
        />
      )}

      {canEdit && editingDoc && (
        <DocumentoEditModal
          doc={editingDoc}
          personas={personas}
          vehiculos={vehiculos}
          onClose={() => setEditingDoc(null)}
          onSaved={async () => {
            await loadDocs();
            await onUpdated();
          }}
        />
      )}

      {lightboxDoc && (
        <DocumentLightboxModal
          documento={lightboxDoc}
          allDocs={docs}
          canEdit={canEdit}
          onClose={() => setLightboxDoc(null)}
          onSelectDoc={(next) => setLightboxDoc(next)}
          onEditDoc={canEdit ? (doc) => setEditingDoc(doc) : undefined}
          onOpenPersona={onOpenPersona}
          onSaveCropAndSize={async (docId, payload) => {
            await apiFetch(`/api/documentos/${docId}/crop`, {
              method: 'PATCH',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(payload),
            });
            await loadDocs();
            await onUpdated();
          }}
        />
      )}
    </div>
  );
}
