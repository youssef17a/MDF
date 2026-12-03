import React, { useState } from 'react';
import {
  ArrowLeft,
  Bell,
  BellOff,
  Car,
  Check,
  CheckCircle2,
  Copy,
  Download,
  Edit3,
  Expand,
  FileText,
  HeartPulse,
  Mail,
  MapPin,
  Phone,
  Plus,
  ReceiptText,
  Send,
  Trash2,
  Upload,
} from 'lucide-react';
import { apiFetch, downloadAuthenticatedFile } from '../lib/api';
import { getExpirationStatus } from '../lib/utils';
import type {
  Documento,
  EstadoMulta,
  Multa,
  Persona,
  PersonaDetalle,
  Vehiculo,
} from '../types';
import { DocumentCropViewer } from './DocumentCropViewer';
import { DocumentLightboxModal } from './DocumentLightboxModal';
import {
  DocumentoEditModal,
  DocumentoUploadModal,
  MultaModal,
  PersonaModal,
  SendPersonaEmailModal,
  VehiculoModal,
} from './Modals';
import { VehiculoDocumentsModal } from './VehiculoDocumentsModal';

interface Props {
  persona: PersonaDetalle;
  allPersonas: Persona[];
  allVehiculos: Vehiculo[];
  silencedKeys?: Set<string>;
  canEdit: boolean;
  onBack: () => void;
  onRefresh: () => Promise<void>;
  onDeletePersona: (id: number) => Promise<void>;
}

export function PersonaDetailView({
  persona,
  allPersonas,
  allVehiculos,
  silencedKeys,
  canEdit,
  onBack,
  onRefresh,
  onDeletePersona,
}: Props) {
  const [activeSubTab, setActiveSubTab] = useState<'documentos' | 'vehiculos' | 'multas'>('documentos');
  const [selectedDocId, setSelectedDocId] = useState<number | null>(() => {
    const dni =
      persona.documentos.find((d) => d.es_principal_dni === 1) ||
      persona.documentos.find((d) => d.tipo === 'DNI' || d.tipo === 'Pasaporte') ||
      persona.documentos[0];
    return dni ? dni.id : null;
  });

  const [lightboxDoc, setLightboxDoc] = useState<Documento | null>(null);
  const [startEditSignal, setStartEditSignal] = useState(0);
  const [copiedKey, setCopiedKey] = useState<string>('');

  const [editingPersona, setEditingPersona] = useState(false);
  const [sendEmailOpen, setSendEmailOpen] = useState(false);
  const [uploadingDoc, setUploadingDoc] = useState(false);
  const [uploadVehiculoId, setUploadVehiculoId] = useState<number | undefined>(undefined);
  const [docsVehiculo, setDocsVehiculo] = useState<Vehiculo | null>(null);
  const [editingDoc, setEditingDoc] = useState<Documento | null>(null);
  const [vehiculoModal, setVehiculoModal] = useState<{ open: boolean; item?: Vehiculo | null }>({
    open: false,
  });
  const [multaModal, setMultaModal] = useState<{ open: boolean; item?: Multa | null }>({
    open: false,
  });

  const copyText = async (key: string, value?: string | null) => {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((prev) => (prev === key ? '' : prev)), 1500);
    } catch {
      // ignore clipboard permission errors
    }
  };

  const handleSaveCrop = async (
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
  ) => {
    await apiFetch(`/api/documentos/${docId}/crop`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(crop),
    });
    await onRefresh();
  };

  const handleDeleteDoc = async (docId: number) => {
    await apiFetch(`/api/documentos/${docId}`, { method: 'DELETE' });
    if (selectedDocId === docId) setSelectedDocId(null);
    await onRefresh();
  };

  const handleDeleteVehiculo = async (id: number) => {
    await apiFetch(`/api/vehiculos/${id}`, { method: 'DELETE' });
    await onRefresh();
  };

  const handleDeleteMulta = async (id: number) => {
    await apiFetch(`/api/multas/${id}`, { method: 'DELETE' });
    await onRefresh();
  };

  const handleMultaEstado = async (id: number, estado: EstadoMulta) => {
    await apiFetch(`/api/multas/${id}/estado`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ estado }),
    });
    await onRefresh();
  };

  const handleToggleSilence = async (
    key: string,
    targetDate: string,
    currentlySilenced: boolean
  ) => {
    await apiFetch(currentlySilenced ? '/api/vencimientos/unsilence' : '/api/vencimientos/silence', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        key,
        target_date: targetDate,
        motivo: 'Ya renovado / confirmado desde ficha familiar',
      }),
    });
    await onRefresh();
  };

  const dniExp = getExpirationStatus(persona.fecha_validez);
  const passExp = getExpirationStatus(persona.pasaporte_validez);
  const carnetExp = getExpirationStatus(persona.carnet_validez);
  const dniSilenced = silencedKeys?.has(`persona-dni:${persona.id}`) ?? false;
  const passSilenced = silencedKeys?.has(`persona-pasaporte:${persona.id}`) ?? false;
  const carnetSilenced = silencedKeys?.has(`persona-carnet:${persona.id}`) ?? false;
  const hasMedical = Boolean(
    persona.seguridad_social ||
      persona.seguro_medico ||
      persona.grupo_sanguineo ||
      persona.alergias
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <button
          onClick={onBack}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-white/10 bg-[#121216] hover:bg-white/5 text-sm text-zinc-200 transition-colors whitespace-nowrap shrink-0"
        >
          <ArrowLeft className="w-4 h-4 text-red-500" />
          Volver al directorio
        </button>

        {canEdit && (
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => setSendEmailOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-white/10 bg-[#121216] hover:border-red-500/40 hover:bg-white/5 text-xs font-medium text-zinc-200 transition-colors whitespace-nowrap shrink-0"
            >
              <Send className="w-3.5 h-3.5 text-red-400" /> Enviar ficha por correo
            </button>
            <button
              onClick={() => setEditingPersona(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-white/10 bg-[#121216] hover:bg-white/5 text-xs font-medium text-zinc-200 transition-colors whitespace-nowrap shrink-0"
            >
              <Edit3 className="w-3.5 h-3.5" /> Editar Ficha
            </button>
            <button
              onClick={() => onDeletePersona(persona.id)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-red-500/30 bg-red-950/30 hover:bg-red-950/60 text-xs font-medium text-red-300 transition-colors whitespace-nowrap shrink-0"
            >
              <Trash2 className="w-3.5 h-3.5" /> Eliminar Persona
            </button>
          </div>
        )}
      </div>

      {/* Layout Split 2 Columnas: Izquierda Ficha Completa + Registros | Derecha Visor + Recorte */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 space-y-6">
          <div className="bg-[#121216] border border-white/[0.08] rounded-xl p-6">
            <div className="flex flex-wrap items-start justify-between gap-4 pb-5 border-b border-white/[0.06]">
              <div>
                <p className="text-xs font-medium text-red-400">
                  Ficha familiar{persona.parentesco ? ` · ${persona.parentesco}` : ''}
                </p>
                <h1 className="text-2xl sm:text-3xl font-semibold text-white mt-1 tracking-tight">
                  {persona.nombre} {persona.apellidos}
                </h1>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-400 mt-2 font-mono tabular-nums">
                  <button
                    type="button"
                    onClick={() => copyText('dni', persona.dni)}
                    title="Copiar DNI"
                    className="inline-flex items-center gap-1 text-zinc-200 hover:text-red-400 font-medium transition-colors"
                  >
                    <span>DNI {persona.dni}</span>
                    {copiedKey === 'dni' ? (
                      <Check className="w-3 h-3 text-emerald-400" />
                    ) : (
                      <Copy className="w-3 h-3 text-zinc-500" />
                    )}
                  </button>
                  {persona.num_soporte && (
                    <>
                      <span aria-hidden="true">·</span>
                      <button
                        type="button"
                        onClick={() => copyText('soporte', persona.num_soporte)}
                        title="Copiar número de soporte"
                        className="inline-flex items-center gap-1 hover:text-red-400 transition-colors"
                      >
                        <span>Soporte {persona.num_soporte}</span>
                        {copiedKey === 'soporte' ? (
                          <Check className="w-3 h-3 text-emerald-400" />
                        ) : (
                          <Copy className="w-3 h-3 text-zinc-500" />
                        )}
                      </button>
                    </>
                  )}
                  {persona.pasaporte_num && (
                    <>
                      <span aria-hidden="true">·</span>
                      <button
                        type="button"
                        onClick={() => copyText('pasaporte', persona.pasaporte_num)}
                        title="Copiar número de pasaporte"
                        className="inline-flex items-center gap-1 hover:text-red-400 transition-colors"
                      >
                        <span>Pasap. {persona.pasaporte_num}</span>
                        {copiedKey === 'pasaporte' ? (
                          <Check className="w-3 h-3 text-emerald-400" />
                        ) : (
                          <Copy className="w-3 h-3 text-zinc-500" />
                        )}
                      </button>
                    </>
                  )}
                  {persona.nacionalidad && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-sans">{persona.nacionalidad}</span>
                    </>
                  )}
                  {persona.sexo && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>Sexo {persona.sexo}</span>
                    </>
                  )}
                </div>
              </div>

              <div className="text-right space-y-1">
                <div>
                  <div className="text-xs text-zinc-400">Validez DNI</div>
                  <div className="text-sm font-semibold font-mono tabular-nums text-zinc-100">
                    {persona.fecha_validez || 'Sin fecha'}
                  </div>
                  {(dniExp.status === 'expired' || dniExp.status === 'soon') && (
                    <div className="flex items-center justify-end gap-2 mt-0.5">
                      <span
                        className={`text-xs font-medium ${
                          dniSilenced
                            ? 'text-zinc-500 line-through'
                            : dniExp.status === 'expired'
                              ? 'text-red-400'
                              : 'text-amber-400'
                        }`}
                      >
                        {dniExp.label}
                      </span>
                      {canEdit && persona.fecha_validez && (
                        <button
                          type="button"
                          onClick={() =>
                            handleToggleSilence(`persona-dni:${persona.id}`, persona.fecha_validez!, dniSilenced)
                          }
                          className="text-[11px] text-zinc-400 hover:text-white underline underline-offset-2"
                        >
                          {dniSilenced ? 'Reactivar' : 'Ya lo sé'}
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Datos de filiación, pasaporte y carnet */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-5 pb-5 border-b border-white/[0.06] text-sm">
              <div>
                <div className="text-xs text-zinc-500">Fecha de nacimiento</div>
                <div className="font-mono tabular-nums text-zinc-200 mt-0.5">
                  {persona.fecha_nacimiento || '—'}
                </div>
              </div>
              <div>
                <div className="text-xs text-zinc-500">Lugar de nacimiento</div>
                <div className="text-zinc-200 mt-0.5">{persona.lugar_nacimiento || '—'}</div>
              </div>
              <div>
                <div className="text-xs text-zinc-500">Número de soporte</div>
                <div className="font-mono tabular-nums text-zinc-200 mt-0.5">
                  {persona.num_soporte || '—'}
                </div>
              </div>
              <div>
                <div className="text-xs text-zinc-500">Pasaporte / Validez</div>
                <div className="font-mono tabular-nums text-zinc-200 mt-0.5">
                  {persona.pasaporte_num || '—'}
                  {persona.pasaporte_validez ? ` · ${persona.pasaporte_validez}` : ''}
                </div>
                {(passExp.status === 'expired' || passExp.status === 'soon') && (
                  <div className="flex items-center gap-2 mt-0.5">
                    <span
                      className={`text-xs font-medium ${
                        passSilenced
                          ? 'text-zinc-500 line-through'
                          : passExp.status === 'expired'
                            ? 'text-red-400'
                            : 'text-amber-400'
                      }`}
                    >
                      {passExp.label}
                    </span>
                    {canEdit && persona.pasaporte_validez && (
                      <button
                        type="button"
                        onClick={() =>
                          handleToggleSilence(
                            `persona-pasaporte:${persona.id}`,
                            persona.pasaporte_validez!,
                            passSilenced
                          )
                        }
                        className="text-[11px] text-zinc-400 hover:text-white underline underline-offset-2"
                      >
                        {passSilenced ? 'Reactivar' : 'Ya lo sé'}
                      </button>
                    )}
                  </div>
                )}
              </div>
              <div>
                <div className="text-xs text-zinc-500">Carnet de conducir</div>
                <div className="font-mono tabular-nums text-zinc-200 mt-0.5">
                  {persona.carnet_validez || '—'}
                </div>
                {(carnetExp.status === 'expired' || carnetExp.status === 'soon') && (
                  <div className="flex items-center gap-2 mt-0.5">
                    <span
                      className={`text-xs font-medium ${
                        carnetSilenced
                          ? 'text-zinc-500 line-through'
                          : carnetExp.status === 'expired'
                            ? 'text-red-400'
                            : 'text-amber-400'
                      }`}
                    >
                      {carnetExp.label}
                    </span>
                    {canEdit && persona.carnet_validez && (
                      <button
                        type="button"
                        onClick={() =>
                          handleToggleSilence(
                            `persona-carnet:${persona.id}`,
                            persona.carnet_validez!,
                            carnetSilenced
                          )
                        }
                        className="text-[11px] text-zinc-400 hover:text-white underline underline-offset-2"
                      >
                        {carnetSilenced ? 'Reactivar' : 'Ya lo sé'}
                      </button>
                    )}
                  </div>
                )}
              </div>
              <div>
                <div className="text-xs text-zinc-500">Parentesco</div>
                <div className="text-zinc-200 mt-0.5">{persona.parentesco || '—'}</div>
              </div>
            </div>

            {hasMedical && (
              <div className="py-4 border-b border-white/[0.06] space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-red-400">
                  <HeartPulse className="w-3.5 h-3.5" /> Salud y Emergencias
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                  <div>
                    <span className="text-zinc-500 block">Nº Seguridad Social</span>
                    <span className="font-mono text-zinc-200">{persona.seguridad_social || '—'}</span>
                  </div>
                  <div>
                    <span className="text-zinc-500 block">Número TSI</span>
                    <span className="font-mono text-zinc-200">{persona.seguro_medico || '—'}</span>
                  </div>
                  <div>
                    <span className="text-zinc-500 block">Grupo sanguíneo</span>
                    <span className="font-mono font-semibold text-red-300">
                      {persona.grupo_sanguineo || '—'}
                    </span>
                  </div>
                </div>
                {persona.alergias && (
                  <div className="text-xs text-amber-300 bg-amber-950/25 border border-amber-500/20 rounded-lg px-3 py-2">
                    <span className="font-semibold">Alergias / Avisos:</span> {persona.alergias}
                  </div>
                )}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-5 text-sm">
              <div className="flex items-start gap-2.5 text-zinc-300">
                <Phone className="w-4 h-4 text-zinc-500 mt-0.5 shrink-0" />
                <div>
                  <div className="text-xs text-zinc-500">Teléfono</div>
                  <div className="font-mono tabular-nums mt-0.5">{persona.telefono || 'No indicado'}</div>
                </div>
              </div>

              <div className="flex items-start gap-2.5 text-zinc-300">
                <Mail className="w-4 h-4 text-zinc-500 mt-0.5 shrink-0" />
                <div>
                  <div className="text-xs text-zinc-500">Correo electrónico</div>
                  <div className="mt-0.5 break-all">{persona.email || 'No indicado'}</div>
                </div>
              </div>

              <div className="flex items-start gap-2.5 text-zinc-300 sm:col-span-2">
                <MapPin className="w-4 h-4 text-zinc-500 mt-0.5 shrink-0" />
                <div>
                  <div className="text-xs text-zinc-500">Domicilio</div>
                  <div className="mt-0.5">
                    {[persona.direccion, persona.codigo_postal, persona.ciudad].filter(Boolean).join(', ') ||
                      'No indicado'}
                  </div>
                </div>
              </div>
            </div>

            {persona.notas && (
              <div className="mt-4 pt-4 border-t border-white/[0.06] text-xs text-zinc-400 leading-relaxed">
                {persona.notas}
              </div>
            )}
          </div>

          {/* Sub-navegación de secciones vinculadas */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-[#121216] border border-white/[0.08]">
              <button
                onClick={() => setActiveSubTab('documentos')}
                className={`px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  activeSubTab === 'documentos'
                    ? 'bg-red-600 text-white'
                    : 'text-zinc-400 hover:text-zinc-100'
                }`}
              >
                Documentos ({persona.documentos.length})
              </button>
              <button
                onClick={() => setActiveSubTab('vehiculos')}
                className={`px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  activeSubTab === 'vehiculos'
                    ? 'bg-red-600 text-white'
                    : 'text-zinc-400 hover:text-zinc-100'
                }`}
              >
                Vehículos ({persona.vehiculos.length})
              </button>
              <button
                onClick={() => setActiveSubTab('multas')}
                className={`px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  activeSubTab === 'multas'
                    ? 'bg-red-600 text-white'
                    : 'text-zinc-400 hover:text-zinc-100'
                }`}
              >
                Multas ({persona.multas.length})
              </button>
            </div>

            {canEdit && activeSubTab === 'documentos' && (
              <button
                onClick={() => {
                  setUploadVehiculoId(undefined);
                  setUploadingDoc(true);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-red-600 hover:bg-red-500 text-xs font-medium text-white transition-colors whitespace-nowrap shrink-0"
              >
                <Upload className="w-3.5 h-3.5" /> Subir Documento
              </button>
            )}
            {canEdit && activeSubTab === 'vehiculos' && (
              <button
                onClick={() => setVehiculoModal({ open: true, item: null })}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-red-600 hover:bg-red-500 text-xs font-medium text-white transition-colors whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" /> Asignar Vehículo
              </button>
            )}
            {canEdit && activeSubTab === 'multas' && (
              <button
                onClick={() => setMultaModal({ open: true, item: null })}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-red-600 hover:bg-red-500 text-xs font-medium text-white transition-colors whitespace-nowrap shrink-0"
              >
                <Upload className="w-3.5 h-3.5" /> Subir Multa
              </button>
            )}
          </div>

          {activeSubTab === 'documentos' && (
            <div className="bg-[#121216] border border-white/[0.08] rounded-xl divide-y divide-white/[0.06]">
              {persona.documentos.length === 0 ? (
                <div className="p-8 text-center">
                  <FileText className="w-7 h-7 text-zinc-600 mx-auto mb-2" />
                  <p className="text-sm text-zinc-300">No hay documentos registrados</p>
                  <p className="text-xs text-zinc-500 mt-1">
                    Aquí aparecerán su DNI, pasaporte, declaraciones y cualquier archivo asociado.
                  </p>
                </div>
              ) : (
                persona.documentos.map((doc) => {
                  const isActive = selectedDocId === doc.id;
                  const docExp = getExpirationStatus(doc.fecha_caducidad);
                  const isDocSilenced =
                    Number(doc.aviso_silenciado ?? 0) === 1 ||
                    (silencedKeys?.has(`documento:${doc.id}`) ?? false);
                  return (
                    <div
                      key={doc.id}
                      onClick={() => {
                        setSelectedDocId(doc.id);
                        setLightboxDoc(doc);
                      }}
                      className={`p-4 flex items-center justify-between gap-4 cursor-pointer transition-colors ${
                        isActive ? 'bg-red-950/20' : 'hover:bg-white/[0.02]'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-medium text-white truncate">{doc.titulo}</span>
                          {isActive && (
                            <span className="text-xs font-medium text-red-400 shrink-0">· En visor</span>
                          )}
                        </div>
                        <div className="text-xs text-zinc-400 mt-1 flex flex-wrap items-center gap-x-2">
                          <span>{doc.tipo}</span>
                          {doc.vehiculo_matricula && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono text-zinc-300">{doc.vehiculo_matricula}</span>
                            </>
                          )}
                          {doc.es_principal_dni === 1 && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-red-400 font-medium">Principal</span>
                            </>
                          )}
                          {doc.fecha_documento && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono tabular-nums">{doc.fecha_documento}</span>
                            </>
                          )}
                          {doc.fecha_caducidad && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span
                                className={`font-mono tabular-nums ${
                                  isDocSilenced
                                    ? 'text-zinc-500 line-through'
                                    : docExp.status === 'expired'
                                      ? 'text-red-400'
                                      : 'text-amber-300'
                                }`}
                              >
                                Caduca: {doc.fecha_caducidad}
                              </span>
                              {isDocSilenced && (
                                <span className="text-zinc-500">(Silenciado)</span>
                              )}
                            </>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                        <button
                          onClick={() => {
                            setSelectedDocId(doc.id);
                            setLightboxDoc(doc);
                          }}
                          title="Previsualizar sin bordes blancos"
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-white/10 text-xs text-zinc-200 hover:bg-white/5"
                        >
                          <Expand className="w-3.5 h-3.5 text-red-400" />
                          Ver
                        </button>
                        {canEdit &&
                          doc.fecha_caducidad &&
                          (isDocSilenced || docExp.status !== 'ok') && (
                            <button
                              type="button"
                              onClick={() =>
                                handleToggleSilence(
                                  `documento:${doc.id}`,
                                  doc.fecha_caducidad!,
                                  isDocSilenced
                                )
                              }
                              title={
                                isDocSilenced
                                  ? 'Reactivar aviso de caducidad'
                                  : 'Ya lo sé / Silenciar aviso (ya renovado)'
                              }
                              className={`p-2 rounded-lg border border-white/10 ${
                                isDocSilenced
                                  ? 'text-emerald-400 hover:bg-emerald-950/30'
                                  : 'text-amber-400 hover:bg-amber-950/30'
                              }`}
                            >
                              {isDocSilenced ? (
                                <Bell className="w-3.5 h-3.5" />
                              ) : (
                                <BellOff className="w-3.5 h-3.5" />
                              )}
                            </button>
                          )}
                        <button
                          onClick={() =>
                            downloadAuthenticatedFile(
                              doc.archivo_url,
                              doc.nombre_archivo || doc.titulo
                            )
                          }
                          title="Descargar archivo original"
                          className="p-2 rounded-lg border border-white/10 text-zinc-300 hover:text-white hover:bg-white/5"
                        >
                          <Download className="w-3.5 h-3.5" />
                        </button>
                        {canEdit && (
                          <>
                            <button
                              onClick={() => setEditingDoc(doc)}
                              title="Editar parámetros del documento"
                              className="p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-white/5"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() => handleDeleteDoc(doc.id)}
                              title="Eliminar documento"
                              className="p-2 rounded-lg text-zinc-400 hover:text-red-400 hover:bg-red-950/30"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}

          {activeSubTab === 'vehiculos' && (
            <div className="bg-[#121216] border border-white/[0.08] rounded-xl divide-y divide-white/[0.06]">
              {persona.vehiculos.length === 0 ? (
                <div className="p-8 text-center">
                  <Car className="w-7 h-7 text-zinc-600 mx-auto mb-2" />
                  <p className="text-sm text-zinc-300">Sin vehículos asignados</p>
                </div>
              ) : (
                persona.vehiculos.map((v) => {
                  const itvExp = getExpirationStatus(v.fecha_itv);
                  return (
                    <div key={v.id} className="p-4 flex items-center justify-between gap-4">
                      <div>
                        <div className="flex items-center gap-3">
                          <button
                            type="button"
                            onClick={() => copyText(`veh-${v.id}`, v.matricula)}
                            title="Copiar matrícula"
                            className="inline-flex items-center gap-1 font-mono tabular-nums text-sm font-semibold text-red-400 hover:text-red-300"
                          >
                            <span>{v.matricula}</span>
                            {copiedKey === `veh-${v.id}` ? (
                              <Check className="w-3 h-3 text-emerald-400" />
                            ) : (
                              <Copy className="w-3 h-3 text-zinc-500" />
                            )}
                          </button>
                          <span className="text-sm font-medium text-white">
                            {v.marca} {v.modelo}
                          </span>
                        </div>
                        <div className="text-xs text-zinc-400 mt-1 flex flex-wrap items-center gap-x-2 font-mono tabular-nums">
                          <span>{v.estado}</span>
                          {v.anio && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>Año {v.anio}</span>
                            </>
                          )}
                          {v.fecha_itv && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span
                                className={
                                  itvExp.status === 'expired'
                                    ? 'text-red-400'
                                    : itvExp.status === 'soon'
                                      ? 'text-amber-400'
                                      : ''
                                }
                              >
                                ITV {v.fecha_itv}
                                {itvExp.status === 'expired' || itvExp.status === 'soon'
                                  ? ` (${itvExp.label})`
                                  : ''}
                              </span>
                            </>
                          )}
                          {v.fecha_seguro && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>Seg. {v.fecha_seguro}</span>
                            </>
                          )}
                          {v.seguro_compania && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-sans">
                                {v.seguro_compania}
                                {v.num_poliza ? ` (${v.num_poliza})` : ''}
                              </span>
                            </>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => setDocsVehiculo(v)}
                          title="Ver y subir documentos del vehículo"
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-white/10 bg-[#09090B] hover:border-red-500/40 text-xs text-zinc-200 transition-colors"
                        >
                          <FileText className="w-3.5 h-3.5 text-red-400" />
                          <span>Docs ({v.total_documentos ?? 0})</span>
                        </button>
                        {canEdit && (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setUploadVehiculoId(v.id);
                                setUploadingDoc(true);
                              }}
                              title="Subir documento al vehículo"
                              className="p-2 rounded-lg text-zinc-300 hover:text-red-400 hover:bg-red-950/30"
                            >
                              <Upload className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() => setVehiculoModal({ open: true, item: v })}
                              className="p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-white/5"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() => handleDeleteVehiculo(v.id)}
                              className="p-2 rounded-lg text-zinc-400 hover:text-red-400 hover:bg-red-950/30"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}

          {activeSubTab === 'multas' && (
            <div className="bg-[#121216] border border-white/[0.08] rounded-xl divide-y divide-white/[0.06]">
              {persona.multas.length === 0 ? (
                <div className="p-8 text-center">
                  <ReceiptText className="w-7 h-7 text-zinc-600 mx-auto mb-2" />
                  <p className="text-sm text-zinc-300">No hay multas asociadas</p>
                </div>
              ) : (
                persona.multas.map((m) => (
                  <div key={m.id} className="p-4 flex flex-wrap items-center justify-between gap-4">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono tabular-nums text-xs text-zinc-400">
                          {m.numero_expediente}
                        </span>
                        <span aria-hidden="true" className="text-zinc-600">·</span>
                        <span
                          className={`text-xs font-medium ${
                            m.estado === 'Pagada' || m.estado === 'Gestionada'
                              ? 'text-emerald-400'
                              : m.estado === 'Recurrida'
                                ? 'text-amber-400'
                                : 'text-red-400'
                          }`}
                        >
                          {m.estado}
                        </span>
                        {m.vehiculo_matricula && (
                          <>
                            <span aria-hidden="true" className="text-zinc-600">·</span>
                            <span className="font-mono text-xs text-zinc-200">{m.vehiculo_matricula}</span>
                          </>
                        )}
                      </div>
                      <div className="text-sm font-medium text-white mt-1">{m.concepto}</div>
                      <div className="text-xs text-zinc-400 mt-1 font-mono tabular-nums">
                        {m.fecha_infraccion}
                        {m.lugar ? ` · ${m.lugar}` : ''}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {m.archivo_url && (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              setLightboxDoc({
                                id: -m.id,
                                persona_id: persona.id,
                                titulo: `Multa ${m.numero_expediente} — ${m.concepto}`,
                                tipo: 'Multa PDF',
                                es_principal_dni: 0,
                                archivo_url: m.archivo_url!,
                                nombre_archivo: m.nombre_archivo,
                                mime_type: m.mime_type,
                                crop_x: 0,
                                crop_y: 0,
                                crop_w: 100,
                                crop_h: 100,
                                rotacion: 0,
                                preview_size: 'lg',
                                fecha_documento: m.fecha_infraccion,
                                notas: m.notas,
                                persona_nombre: `${persona.nombre} ${persona.apellidos}`,
                              })
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-white/10 text-xs text-zinc-200 hover:bg-white/5"
                          >
                            <Expand className="w-3.5 h-3.5 text-red-400" />
                            Ver multa
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              downloadAuthenticatedFile(
                                m.archivo_url!,
                                m.nombre_archivo || `multa_${m.numero_expediente}`
                              )
                            }
                            title="Descargar archivo de la multa"
                            className="p-1.5 rounded-lg border border-white/10 text-zinc-300 hover:text-white hover:bg-white/5"
                          >
                            <Download className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}
                      {canEdit && (
                        <>
                          {m.estado === 'Pendiente' && (
                            <button
                              onClick={() => handleMultaEstado(m.id, 'Gestionada')}
                              title="Marcar como gestionada"
                              className="p-2 rounded-lg text-emerald-400 hover:bg-emerald-950/30"
                            >
                              <CheckCircle2 className="w-4 h-4" />
                            </button>
                          )}
                          <button
                            onClick={() => setMultaModal({ open: true, item: m })}
                            className="p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-white/5"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => handleDeleteMulta(m.id)}
                            className="p-2 rounded-lg text-zinc-400 hover:text-red-400 hover:bg-red-950/30"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </div>

        {/* Columna derecha: Visor de documentos y selector de recorte interactivo */}
        <div className="lg:col-span-5">
          <DocumentCropViewer
            documentos={persona.documentos}
            selectedDocId={selectedDocId}
            canEdit={canEdit}
            startEditSignal={startEditSignal}
            onSelectDoc={(id) => setSelectedDocId(id)}
            onSaveCrop={handleSaveCrop}
            onUploadClick={() => {
              setUploadVehiculoId(undefined);
              setUploadingDoc(true);
            }}
            onOpenLightbox={(doc) => setLightboxDoc(doc)}
          />
        </div>
      </div>

      {lightboxDoc && (
        <DocumentLightboxModal
          documento={lightboxDoc}
          allDocs={lightboxDoc.id > 0 ? persona.documentos : undefined}
          canEdit={canEdit}
          onClose={() => setLightboxDoc(null)}
          onSelectDoc={(next) => {
            setSelectedDocId(next.id);
            setLightboxDoc(next);
          }}
          onOpenCrop={(doc) => {
            setSelectedDocId(doc.id);
            setStartEditSignal((s) => s + 1);
          }}
          onEditDoc={canEdit ? (doc) => setEditingDoc(doc) : undefined}
          onSaveCropAndSize={handleSaveCrop}
        />
      )}

      {canEdit && editingPersona && (
        <PersonaModal
          initial={persona}
          onClose={() => setEditingPersona(false)}
          onSaved={onRefresh}
        />
      )}

      {canEdit && sendEmailOpen && (
        <SendPersonaEmailModal
          persona={persona}
          onClose={() => setSendEmailOpen(false)}
        />
      )}

      {canEdit && uploadingDoc && (
        <DocumentoUploadModal
          personas={allPersonas}
          vehiculos={allVehiculos}
          defaultPersonaId={persona.id}
          defaultVehiculoId={uploadVehiculoId}
          onClose={() => {
            setUploadingDoc(false);
            setUploadVehiculoId(undefined);
          }}
          onUploaded={async (newDocId) => {
            await onRefresh();
            if (newDocId) setSelectedDocId(newDocId);
            setActiveSubTab('documentos');
          }}
        />
      )}

      {docsVehiculo && (
        <VehiculoDocumentsModal
          vehiculo={docsVehiculo}
          personas={allPersonas}
          vehiculos={allVehiculos}
          canEdit={canEdit}
          onClose={() => setDocsVehiculo(null)}
          onUpdated={onRefresh}
        />
      )}

      {canEdit && editingDoc && (
        <DocumentoEditModal
          doc={editingDoc}
          personas={allPersonas}
          vehiculos={allVehiculos}
          onClose={() => setEditingDoc(null)}
          onSaved={onRefresh}
        />
      )}

      {canEdit && vehiculoModal.open && (
        <VehiculoModal
          personas={allPersonas}
          initial={vehiculoModal.item}
          defaultPersonaId={persona.id}
          onClose={() => setVehiculoModal({ open: false })}
          onSaved={onRefresh}
        />
      )}

      {canEdit && multaModal.open && (
        <MultaModal
          personas={allPersonas}
          vehiculos={allVehiculos}
          initial={multaModal.item}
          defaultPersonaId={persona.id}
          onClose={() => setMultaModal({ open: false })}
          onSaved={onRefresh}
        />
      )}
    </div>
  );
}
