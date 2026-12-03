import React, { useEffect, useState } from 'react';
import { RotateCw, Upload, X } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { autoTrimWhiteBorders, normalizeRotationDeg, renderPdfPageToDataUrl } from '../lib/docImage';
import { PREVIEW_SIZE_PRESETS } from '../lib/utils';
import type {
  Documento,
  EstadoMulta,
  EstadoVehiculo,
  Multa,
  Persona,
  TipoDocumento,
  Vehiculo,
} from '../types';

const TIPOS_DOC: TipoDocumento[] = [
  'DNI',
  'Pasaporte',
  'Carnet Conducir',
  'Tarjeta Sanitaria',
  'Libro Familia',
  'Declaración',
  'Hacienda',
  'Generalitat',
  'Ministerio del Interior',
  'Aduanas',
  'Permiso Circulación',
  'ITV / Ficha Técnica',
  'Seguro',
  'Factura / Garantía',
  'Contrato',
  'Multa PDF',
  'Otro',
];

const ESTADOS_VEHICULO: EstadoVehiculo[] = ['Activo', 'Baja temporal', 'Vendido'];
const ESTADOS_MULTA: EstadoMulta[] = ['Pendiente', 'Gestionada', 'Pagada', 'Recurrida'];

function ModalShell({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl bg-[#121216] border border-white/10 rounded-xl shadow-2xl overflow-hidden max-h-[90vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 border-b border-white/[0.08] flex items-center justify-between">
          <h3 className="text-base font-semibold text-white">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar ventana"
            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/5 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-6 overflow-y-auto">{children}</div>
      </div>
    </div>
  );
}

const inputCls =
  'w-full bg-[#09090B] border border-white/10 rounded-lg px-3 py-2 text-sm text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-red-500 transition-colors';
const labelCls = 'block text-xs font-medium text-zinc-400 mb-1.5';

export function PersonaModal({
  initial,
  onClose,
  onSaved,
}: {
  initial?: Persona | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [form, setForm] = useState({
    nombre: initial?.nombre || '',
    apellidos: initial?.apellidos || '',
    parentesco: initial?.parentesco || '',
    dni: initial?.dni || '',
    num_soporte: initial?.num_soporte || '',
    fecha_nacimiento: initial?.fecha_nacimiento || '',
    fecha_validez: initial?.fecha_validez || '',
    pasaporte_num: initial?.pasaporte_num || '',
    pasaporte_validez: initial?.pasaporte_validez || '',
    carnet_validez: initial?.carnet_validez || '',
    seguridad_social: initial?.seguridad_social || '',
    seguro_medico: initial?.seguro_medico || '',
    grupo_sanguineo: initial?.grupo_sanguineo || '',
    alergias: initial?.alergias || '',
    lugar_nacimiento: initial?.lugar_nacimiento || '',
    nacionalidad: initial?.nacionalidad || '',
    sexo: initial?.sexo || '',
    telefono: initial?.telefono || '',
    email: initial?.email || '',
    direccion: initial?.direccion || '',
    ciudad: initial?.ciudad || '',
    codigo_postal: initial?.codigo_postal || '',
    notas: initial?.notas || '',
  });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSaving(true);
    try {
      const url = initial ? `/api/personas/${initial.id}` : '/api/personas';
      const res = await apiFetch(url, {
        method: initial ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Error guardando persona');
      onSaved();
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Error inesperado');
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalShell title={initial ? 'Editar Persona / Familiar' : 'Nueva Persona / Familiar'} onClose={onClose}>
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <div className="p-3 rounded-lg bg-red-950/50 border border-red-500/40 text-xs text-red-200">
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className={labelCls}>Nombre *</label>
            <input
              required
              className={inputCls}
              value={form.nombre}
              onChange={(e) => setForm({ ...form, nombre: e.target.value })}
              placeholder="Ej. María Ángela"
            />
          </div>
          <div>
            <label className={labelCls}>Apellidos *</label>
            <input
              required
              className={inputCls}
              value={form.apellidos}
              onChange={(e) => setForm({ ...form, apellidos: e.target.value })}
              placeholder="Ej. Martínez García"
            />
          </div>
          <div>
            <label className={labelCls}>Parentesco / Rol familiar</label>
            <input
              list="mdf-parentescos"
              className={inputCls}
              value={form.parentesco}
              onChange={(e) => setForm({ ...form, parentesco: e.target.value })}
              placeholder="Padre, Madre, Hijo/a..."
            />
            <datalist id="mdf-parentescos">
              <option value="Titular" />
              <option value="Cónyuge / Pareja" />
              <option value="Padre" />
              <option value="Madre" />
              <option value="Hijo / Hija" />
              <option value="Hermano / Hermana" />
              <option value="Abuelo / Abuela" />
            </datalist>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className={labelCls}>Número DNI / NIE *</label>
            <input
              required
              className={`${inputCls} font-mono uppercase`}
              value={form.dni}
              onChange={(e) => setForm({ ...form, dni: e.target.value.toUpperCase() })}
              placeholder="34567891A"
            />
          </div>
          <div>
            <label className={labelCls}>Nº Soporte (IDES)</label>
            <input
              className={`${inputCls} font-mono uppercase`}
              value={form.num_soporte}
              onChange={(e) => setForm({ ...form, num_soporte: e.target.value.toUpperCase() })}
              placeholder="CAN743128"
            />
          </div>
          <div>
            <label className={labelCls}>Sexo</label>
            <select
              className={inputCls}
              value={form.sexo}
              onChange={(e) => setForm({ ...form, sexo: e.target.value })}
            >
              <option value="">Sin especificar</option>
              <option value="H">H (Hombre)</option>
              <option value="M">M (Mujer)</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className={labelCls}>Fecha de nacimiento</label>
            <input
              type="date"
              className={`${inputCls} font-mono`}
              value={form.fecha_nacimiento}
              onChange={(e) => setForm({ ...form, fecha_nacimiento: e.target.value })}
            />
          </div>
          <div>
            <label className={labelCls}>Caducidad DNI</label>
            <input
              type="date"
              className={`${inputCls} font-mono`}
              value={form.fecha_validez}
              onChange={(e) => setForm({ ...form, fecha_validez: e.target.value })}
            />
          </div>
          <div>
            <label className={labelCls}>Nacionalidad</label>
            <input
              className={inputCls}
              value={form.nacionalidad}
              onChange={(e) => setForm({ ...form, nacionalidad: e.target.value })}
              placeholder="Española"
            />
          </div>
        </div>

        {/* Pasaporte y Carnet de Conducir (con alertas automáticas de caducidad) */}
        <div className="pt-3 border-t border-white/[0.06] space-y-3">
          <div className="text-xs font-semibold text-red-400">
            Pasaporte y Carnet de Conducir (con recordatorio automático antes de caducar)
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className={labelCls}>Nº Pasaporte</label>
              <input
                className={`${inputCls} font-mono uppercase`}
                value={form.pasaporte_num}
                onChange={(e) => setForm({ ...form, pasaporte_num: e.target.value.toUpperCase() })}
                placeholder="PAD123456"
              />
            </div>
            <div>
              <label className={labelCls}>Caducidad Pasaporte</label>
              <input
                type="date"
                className={`${inputCls} font-mono`}
                value={form.pasaporte_validez}
                onChange={(e) => setForm({ ...form, pasaporte_validez: e.target.value })}
              />
            </div>
            <div>
              <label className={labelCls}>Caducidad Carnet Conducir</label>
              <input
                type="date"
                className={`${inputCls} font-mono`}
                value={form.carnet_validez}
                onChange={(e) => setForm({ ...form, carnet_validez: e.target.value })}
              />
            </div>
          </div>
        </div>

        {/* Salud y emergencias */}
        <div className="pt-3 border-t border-white/[0.06] space-y-3">
          <div className="text-xs font-semibold text-zinc-300">Datos Médicos y Emergencias</div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className={labelCls}>Nº Seguridad Social</label>
              <input
                className={`${inputCls} font-mono uppercase`}
                value={form.seguridad_social}
                onChange={(e) => setForm({ ...form, seguridad_social: e.target.value.toUpperCase() })}
                placeholder="28/12345678/90"
              />
            </div>
            <div>
              <label className={labelCls}>Número TSI</label>
              <input
                className={`${inputCls} font-mono uppercase`}
                value={form.seguro_medico}
                onChange={(e) => setForm({ ...form, seguro_medico: e.target.value.toUpperCase() })}
                placeholder="Número Tarjeta Sanitaria Individual"
              />
            </div>
            <div>
              <label className={labelCls}>Grupo sanguíneo</label>
              <input
                className={`${inputCls} font-mono uppercase`}
                value={form.grupo_sanguineo}
                onChange={(e) => setForm({ ...form, grupo_sanguineo: e.target.value.toUpperCase() })}
                placeholder="0+, A-, B+..."
              />
            </div>
          </div>
          <div>
            <label className={labelCls}>Alergias / Avisos médicos importantes</label>
            <input
              className={inputCls}
              value={form.alergias}
              onChange={(e) => setForm({ ...form, alergias: e.target.value })}
              placeholder="Penicilina, frutos secos, ninguna conocida..."
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-3 border-t border-white/[0.06]">
          <div className="sm:col-span-1">
            <label className={labelCls}>Lugar de nacimiento</label>
            <input
              className={inputCls}
              value={form.lugar_nacimiento}
              onChange={(e) => setForm({ ...form, lugar_nacimiento: e.target.value })}
              placeholder="Madrid (Madrid)"
            />
          </div>
          <div>
            <label className={labelCls}>Teléfono</label>
            <input
              className={`${inputCls} font-mono`}
              value={form.telefono}
              onChange={(e) => setForm({ ...form, telefono: e.target.value })}
              placeholder="+34 600 000 000"
            />
          </div>
          <div>
            <label className={labelCls}>Correo electrónico</label>
            <input
              type="email"
              className={inputCls}
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
              placeholder="nombre@correo.es"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
          <div className="sm:col-span-2">
            <label className={labelCls}>Domicilio</label>
            <input
              className={inputCls}
              value={form.direccion}
              onChange={(e) => setForm({ ...form, direccion: e.target.value })}
              placeholder="Calle, número, piso..."
            />
          </div>
          <div>
            <label className={labelCls}>Ciudad</label>
            <input
              className={inputCls}
              value={form.ciudad}
              onChange={(e) => setForm({ ...form, ciudad: e.target.value })}
              placeholder="Madrid"
            />
          </div>
          <div>
            <label className={labelCls}>Código Postal</label>
            <input
              className={`${inputCls} font-mono`}
              value={form.codigo_postal}
              onChange={(e) => setForm({ ...form, codigo_postal: e.target.value })}
              placeholder="28001"
            />
          </div>
        </div>

        <div>
          <label className={labelCls}>Notas internas</label>
          <textarea
            rows={2}
            className={inputCls}
            value={form.notas}
            onChange={(e) => setForm({ ...form, notas: e.target.value })}
            placeholder="Observaciones relevantes..."
          />
        </div>

        <div className="flex justify-end gap-3 pt-2 border-t border-white/[0.06]">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg border border-white/10 text-sm text-zinc-300 hover:bg-white/5 whitespace-nowrap shrink-0"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={saving}
            className="px-5 py-2 rounded-lg bg-red-600 hover:bg-red-500 disabled:opacity-50 text-sm font-medium text-white transition-colors whitespace-nowrap shrink-0"
          >
            {saving ? 'Guardando...' : initial ? 'Guardar Cambios' : 'Registrar Persona'}
          </button>
        </div>
      </form>
    </ModalShell>
  );
}

export function DocumentoUploadModal({
  personas,
  vehiculos = [],
  defaultPersonaId,
  defaultVehiculoId,
  onClose,
  onUploaded,
}: {
  personas: Persona[];
  vehiculos?: Vehiculo[];
  defaultPersonaId?: number;
  defaultVehiculoId?: number;
  onClose: () => void;
  onUploaded: (docId?: number) => void;
}) {
  const defaultVeh = defaultVehiculoId ? vehiculos.find((v) => v.id === defaultVehiculoId) : undefined;
  const initialPersonaId =
    defaultPersonaId ?? (defaultVeh ? defaultVeh.persona_id || 0 : personas[0]?.id || 0);

  const [personaId, setPersonaId] = useState<number>(initialPersonaId);
  const [vehiculoId, setVehiculoId] = useState<number>(defaultVehiculoId || 0);
  const [titulo, setTitulo] = useState('');
  const [tipo, setTipo] = useState<TipoDocumento>(
    defaultVehiculoId ? 'Permiso Circulación' : 'DNI'
  );
  const [esPrincipal, setEsPrincipal] = useState(!defaultVehiculoId && initialPersonaId > 0);
  const [autoTrim, setAutoTrim] = useState(true);
  const [avisoSilenciado, setAvisoSilenciado] = useState(false);
  const [previewSize, setPreviewSize] = useState<string>(defaultVehiculoId ? 'md' : 'card');
  const [fechaDocumento, setFechaDocumento] = useState('');
  const [fechaCaducidad, setFechaCaducidad] = useState('');
  const [notas, setNotas] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState('');
  const [uploading, setUploading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!personaId && !vehiculoId) {
      setError('Selecciona una persona o un vehículo para asociar el documento.');
      return;
    }
    if (!file) {
      setError('Selecciona una imagen (JPG, PNG, WEBP) o un archivo PDF.');
      return;
    }
    setError('');
    setUploading(true);
    try {
      let autoCrop = { x: 0, y: 0, w: 100, h: 100 };
      if (autoTrim) {
        const objUrl = URL.createObjectURL(file);
        try {
          if (file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')) {
            const page = await renderPdfPageToDataUrl(objUrl, 1, 1.6);
            autoCrop = await autoTrimWhiteBorders(page.dataUrl);
          } else {
            autoCrop = await autoTrimWhiteBorders(objUrl);
          }
        } catch {
          // fallback silencioso a documento completo
        } finally {
          URL.revokeObjectURL(objUrl);
        }
      }

      const fd = new FormData();
      if (personaId > 0) fd.append('persona_id', String(personaId));
      if (vehiculoId > 0) fd.append('vehiculo_id', String(vehiculoId));
      fd.append('titulo', titulo.trim() || file.name);
      fd.append('tipo', tipo);
      fd.append('es_principal_dni', personaId > 0 && esPrincipal ? '1' : '0');
      fd.append('crop_x', String(autoCrop.x));
      fd.append('crop_y', String(autoCrop.y));
      fd.append('crop_w', String(autoCrop.w));
      fd.append('crop_h', String(autoCrop.h));
      fd.append('preview_size', previewSize);
      fd.append('aviso_silenciado', avisoSilenciado ? '1' : '0');
      if (fechaDocumento) fd.append('fecha_documento', fechaDocumento);
      if (fechaCaducidad) fd.append('fecha_caducidad', fechaCaducidad);
      if (notas) fd.append('notas', notas);
      fd.append('archivo', file);

      const res = await apiFetch('/api/documentos', { method: 'POST', body: fd });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Error subiendo documento');
      onUploaded(data.id);
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Error al subir');
    } finally {
      setUploading(false);
    }
  };

  return (
    <ModalShell
      title={
        defaultVeh
          ? `Subir Documento — ${defaultVeh.matricula} (${defaultVeh.marca} ${defaultVeh.modelo})`
          : 'Subir Documento / Pasaporte / DNI'
      }
      onClose={onClose}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <div className="p-3 rounded-lg bg-red-950/50 border border-red-500/40 text-xs text-red-200">
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {!defaultPersonaId && (
            <div className={!vehiculos.length && !defaultVehiculoId ? 'sm:col-span-2' : ''}>
              <label className={labelCls}>
                Persona asociada {vehiculoId > 0 ? '(opcional)' : '*'}
              </label>
              <select
                required={vehiculoId === 0}
                className={inputCls}
                value={personaId}
                onChange={(e) => {
                  const next = Number(e.target.value);
                  setPersonaId(next);
                  if (next === 0) setEsPrincipal(false);
                }}
              >
                {vehiculoId > 0 && <option value={0}>Sin titular (solo vehículo)</option>}
                {personas.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.apellidos}, {p.nombre} ({p.dni})
                  </option>
                ))}
              </select>
            </div>
          )}

          {defaultVehiculoId && defaultVeh ? (
            <div className={defaultPersonaId ? 'sm:col-span-2' : ''}>
              <label className={labelCls}>Vehículo asociado</label>
              <div className="w-full bg-[#09090B] border border-red-500/30 rounded-lg px-3 py-2 text-sm text-zinc-200 font-mono">
                {defaultVeh.matricula} — <span className="font-sans">{defaultVeh.marca} {defaultVeh.modelo}</span>
              </div>
            </div>
          ) : (
            vehiculos.length > 0 && (
              <div className={defaultPersonaId ? 'sm:col-span-2' : ''}>
                <label className={labelCls}>Vehículo asociado (opcional)</label>
                <select
                  className={inputCls}
                  value={vehiculoId}
                  onChange={(e) => setVehiculoId(Number(e.target.value))}
                >
                  <option value={0}>Ninguno (solo persona)</option>
                  {vehiculos.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.matricula} — {v.marca} {v.modelo}
                    </option>
                  ))}
                </select>
              </div>
            )
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div>
            <label className={labelCls}>Tipo de documento *</label>
            <select
              className={inputCls}
              value={tipo}
              onChange={(e) => {
                const next = e.target.value as TipoDocumento;
                setTipo(next);
                setEsPrincipal(personaId > 0 && (next === 'DNI' || next === 'Pasaporte'));
                setPreviewSize(
                  next === 'Pasaporte' ? 'passport' : next === 'DNI' ? 'card' : 'md'
                );
              }}
            >
              {TIPOS_DOC.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className={labelCls}>Tamaño de vista previa</label>
            <select
              className={inputCls}
              value={previewSize}
              onChange={(e) => setPreviewSize(e.target.value)}
            >
              {PREVIEW_SIZE_PRESETS.map((p) => (
                <option key={p.key} value={p.key}>
                  {p.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className={labelCls}>Fecha documento</label>
            <input
              type="date"
              className={`${inputCls} font-mono`}
              value={fechaDocumento}
              onChange={(e) => setFechaDocumento(e.target.value)}
            />
          </div>
          <div>
            <label className={labelCls}>Fecha caducidad (aviso)</label>
            <input
              type="date"
              className={`${inputCls} font-mono`}
              value={fechaCaducidad}
              onChange={(e) => setFechaCaducidad(e.target.value)}
            />
          </div>
        </div>

        <div>
          <label className={labelCls}>Título descriptivo *</label>
          <input
            required
            className={inputCls}
            value={titulo}
            onChange={(e) => setTitulo(e.target.value)}
            placeholder={
              defaultVehiculoId
                ? 'Ej. Permiso de Circulación, Tarjeta ITV, Póliza Seguro...'
                : 'Ej. Pasaporte 2026, DNI Anverso o Declaración Renta'
            }
          />
        </div>

        <div className="space-y-2">
          <label className="flex items-center gap-2.5 text-xs text-zinc-300 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={autoTrim}
              onChange={(e) => setAutoTrim(e.target.checked)}
              className="rounded border-white/20 bg-[#09090B] accent-red-600"
            />
            Recortar automáticamente bordes blancos del escáner al subir (ideal para Pasaporte/DNI/PDF)
          </label>
          {personaId > 0 && (
            <label className="flex items-center gap-2.5 text-xs text-zinc-300 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={esPrincipal}
                onChange={(e) => setEsPrincipal(e.target.checked)}
                className="rounded border-white/20 bg-[#09090B] accent-red-600"
              />
              Mostrar como documento principal al abrir la ficha
            </label>
          )}
          {fechaCaducidad && (
            <label className="flex items-center gap-2.5 text-xs text-zinc-300 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={avisoSilenciado}
                onChange={(e) => setAvisoSilenciado(e.target.checked)}
                className="rounded border-white/20 bg-[#09090B] accent-red-600"
              />
              Silenciar alerta de caducidad (archivo histórico o ya renovado)
            </label>
          )}
        </div>

        <div>
          <label className={labelCls}>Archivo (JPG, PNG, WEBP o PDF — máx 15 MB) *</label>
          <label className="flex flex-col items-center justify-center w-full h-32 rounded-lg border border-dashed border-white/15 bg-[#09090B] hover:border-red-500/50 cursor-pointer transition-colors px-4 text-center">
            <Upload className="w-6 h-6 text-red-500 mb-2" />
            <span className="text-xs font-medium text-zinc-200">
              {file ? file.name : 'Haz clic para seleccionar imagen o PDF'}
            </span>
            <span className="text-xs text-zinc-500 mt-0.5">
              Se ajustará al tamaño del documento sin mostrar márgenes blancos
            </span>
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp,application/pdf"
              className="hidden"
              onChange={(e) => {
                const picked = e.target.files?.[0] || null;
                setFile(picked);
                if (picked && !titulo) {
                  setTitulo(picked.name.replace(/\.[^.]+$/, ''));
                }
              }}
            />
          </label>
        </div>

        <div>
          <label className={labelCls}>Notas</label>
          <input
            className={inputCls}
            value={notas}
            onChange={(e) => setNotas(e.target.value)}
            placeholder="Anotaciones sobre vigencia o contenido..."
          />
        </div>

        <div className="flex justify-end gap-3 pt-2 border-t border-white/[0.06]">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg border border-white/10 text-sm text-zinc-300 hover:bg-white/5 whitespace-nowrap shrink-0"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={uploading}
            className="px-5 py-2 rounded-lg bg-red-600 hover:bg-red-500 disabled:opacity-50 text-sm font-medium text-white transition-colors whitespace-nowrap shrink-0"
          >
            {uploading ? 'Procesando y subiendo...' : 'Guardar Documento'}
          </button>
        </div>
      </form>
    </ModalShell>
  );
}

export function DocumentoEditModal({
  doc,
  personas = [],
  vehiculos = [],
  onClose,
  onSaved,
}: {
  doc: Documento;
  personas?: Persona[];
  vehiculos?: Vehiculo[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [titulo, setTitulo] = useState(doc.titulo);
  const [tipo, setTipo] = useState<TipoDocumento>(doc.tipo);
  const [personaId, setPersonaId] = useState<number>(doc.persona_id || 0);
  const [vehiculoId, setVehiculoId] = useState<number>(doc.vehiculo_id || 0);
  const [esPrincipal, setEsPrincipal] = useState(doc.es_principal_dni === 1);
  const [previewSize, setPreviewSize] = useState<string>(
    doc.preview_size || (doc.tipo === 'Pasaporte' ? 'passport' : doc.tipo === 'DNI' ? 'card' : 'md')
  );
  const [rotacion, setRotacion] = useState<number>(normalizeRotationDeg(Number(doc.rotacion ?? 0)));
  const [fechaDocumento, setFechaDocumento] = useState(doc.fecha_documento || '');
  const [fechaCaducidad, setFechaCaducidad] = useState(doc.fecha_caducidad || '');
  const [avisoSilenciado, setAvisoSilenciado] = useState(Number(doc.aviso_silenciado ?? 0) === 1);
  const [notas, setNotas] = useState(doc.notas || '');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (personaId === 0 && vehiculoId === 0) {
      setError('El documento debe estar asignado al menos a una persona o a un vehículo.');
      return;
    }
    setError('');
    setSaving(true);
    try {
      const res = await apiFetch(`/api/documentos/${doc.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          persona_id: personaId > 0 ? personaId : null,
          vehiculo_id: vehiculoId > 0 ? vehiculoId : null,
          titulo,
          tipo,
          es_principal_dni: personaId > 0 ? esPrincipal : false,
          preview_size: previewSize,
          rotacion: normalizeRotationDeg(rotacion),
          fecha_documento: fechaDocumento,
          fecha_caducidad: fechaCaducidad,
          aviso_silenciado: avisoSilenciado,
          notas,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No se pudo actualizar el documento');
      onSaved();
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Error guardando parámetros');
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalShell title="Editar Parámetros del Documento" onClose={onClose}>
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <div className="p-3 rounded-lg bg-red-950/50 border border-red-500/40 text-xs text-red-200">
            {error}
          </div>
        )}

        <div>
          <label className={labelCls}>Título *</label>
          <input
            required
            className={inputCls}
            value={titulo}
            onChange={(e) => setTitulo(e.target.value)}
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div>
            <label className={labelCls}>Tipo</label>
            <select
              className={inputCls}
              value={tipo}
              onChange={(e) => setTipo(e.target.value as TipoDocumento)}
            >
              {TIPOS_DOC.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className={labelCls}>Tamaño vista previa</label>
            <select
              className={inputCls}
              value={previewSize}
              onChange={(e) => setPreviewSize(e.target.value)}
            >
              {PREVIEW_SIZE_PRESETS.map((p) => (
                <option key={p.key} value={p.key}>
                  {p.label}
                </option>
              ))}
              {!PREVIEW_SIZE_PRESETS.some((p) => p.key === previewSize) && previewSize && (
                <option value={previewSize}>Personalizado ({previewSize})</option>
              )}
            </select>
          </div>
          <div>
            <label className={labelCls}>Fecha del documento</label>
            <input
              type="date"
              className={`${inputCls} font-mono`}
              value={fechaDocumento}
              onChange={(e) => setFechaDocumento(e.target.value)}
            />
          </div>
          <div>
            <label className={labelCls}>Fecha caducidad (aviso)</label>
            <input
              type="date"
              className={`${inputCls} font-mono`}
              value={fechaCaducidad}
              onChange={(e) => setFechaCaducidad(e.target.value)}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {personas.length > 0 && (
            <div>
              <label className={labelCls}>Persona asociada</label>
              <select
                className={inputCls}
                value={personaId}
                onChange={(e) => {
                  const next = Number(e.target.value);
                  setPersonaId(next);
                  if (next === 0) setEsPrincipal(false);
                }}
              >
                <option value={0}>Ninguna (solo vehículo)</option>
                {personas.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.apellidos}, {p.nombre} ({p.dni})
                  </option>
                ))}
              </select>
            </div>
          )}

          {vehiculos.length > 0 && (
            <div>
              <label className={labelCls}>Vehículo asociado (opcional)</label>
              <select
                className={inputCls}
                value={vehiculoId}
                onChange={(e) => setVehiculoId(Number(e.target.value))}
              >
                <option value={0}>Ninguno</option>
                {vehiculos.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.matricula} — {v.marca} {v.modelo}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        <div>
          <label className={labelCls}>Rotación / Enderezado (grados)</label>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="number"
              step={0.5}
              min={-180}
              max={180}
              className="w-24 bg-[#09090B] border border-white/10 rounded-lg px-3 py-1.5 text-sm font-mono text-zinc-100 focus:outline-none focus:border-red-500"
              value={rotacion}
              onChange={(e) => setRotacion(normalizeRotationDeg(Number(e.target.value)))}
            />
            {[-5, -1, -0.5, 0.5, 1, 5].map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setRotacion((r) => normalizeRotationDeg(r + d))}
                className="px-2 py-1 rounded bg-[#09090B] border border-white/10 hover:border-red-500/40 text-xs font-mono text-zinc-300"
              >
                {d > 0 ? `+${d}°` : `${d}°`}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setRotacion((r) => normalizeRotationDeg(r + 90))}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#09090B] border border-white/10 hover:border-red-500/40 text-xs font-mono text-zinc-200"
            >
              <RotateCw className="w-3 h-3" /> +90°
            </button>
            {rotacion !== 0 && (
              <button
                type="button"
                onClick={() => setRotacion(0)}
                className="text-xs text-red-400 hover:text-red-300 ml-1"
              >
                0°
              </button>
            )}
          </div>
        </div>

        <div className="space-y-2 pt-1">
          {personaId > 0 && (
            <label className="flex items-center gap-2.5 text-xs text-zinc-300 cursor-pointer">
              <input
                type="checkbox"
                checked={esPrincipal}
                onChange={(e) => setEsPrincipal(e.target.checked)}
                className="accent-red-600"
              />
              Marcar como DNI / documento principal de esta persona
            </label>
          )}
          <label className="flex items-center gap-2.5 text-xs text-zinc-300 cursor-pointer">
            <input
              type="checkbox"
              checked={avisoSilenciado}
              onChange={(e) => setAvisoSilenciado(e.target.checked)}
              className="accent-red-600"
            />
            Ya lo sé / Silenciar aviso de caducidad (ya renovado o archivo histórico)
          </label>
        </div>

        <div>
          <label className={labelCls}>Notas</label>
          <textarea
            rows={2}
            className={inputCls}
            value={notas}
            onChange={(e) => setNotas(e.target.value)}
          />
        </div>
        <div className="flex justify-end gap-3 pt-2 border-t border-white/[0.06]">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg border border-white/10 text-sm text-zinc-300 hover:bg-white/5"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={saving}
            className="px-5 py-2 rounded-lg bg-red-600 hover:bg-red-500 disabled:opacity-50 text-sm font-medium text-white"
          >
            {saving ? 'Guardando...' : 'Actualizar parámetros'}
          </button>
        </div>
      </form>
    </ModalShell>
  );
}

export function SendPersonaEmailModal({
  persona,
  onClose,
}: {
  persona: Persona;
  onClose: () => void;
}) {
  const [toEmails, setToEmails] = useState(persona.email || '');
  const [includePersonal, setIncludePersonal] = useState(true);
  const [includeExpirations, setIncludeExpirations] = useState(true);
  const [includeMedical, setIncludeMedical] = useState(true);
  const [includeVehicles, setIncludeVehicles] = useState(true);
  const [customMessage, setCustomMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccessMsg('');
    setSending(true);
    try {
      const res = await apiFetch(`/api/personas/${persona.id}/send-email`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          to_emails: toEmails.trim() || undefined,
          include_personal: includePersonal,
          include_expirations: includeExpirations,
          include_medical: includeMedical,
          include_vehicles: includeVehicles,
          custom_message: customMessage.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No se pudo enviar el correo');
      setSuccessMsg(data.message || 'Ficha enviada correctamente.');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Error enviando correo');
    } finally {
      setSending(false);
    }
  };

  return (
    <ModalShell
      title={`Enviar ficha completa — ${persona.nombre} ${persona.apellidos}`}
      onClose={onClose}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <div className="p-3 rounded-lg bg-red-950/50 border border-red-500/40 text-xs text-red-200">
            {error}
          </div>
        )}
        {successMsg && (
          <div className="p-3 rounded-lg bg-emerald-950/50 border border-emerald-500/40 text-xs text-emerald-200">
            {successMsg}
          </div>
        )}

        <div>
          <label className={labelCls}>Destinatarios (separados por comas)</label>
          <input
            className={inputCls}
            value={toEmails}
            onChange={(e) => setToEmails(e.target.value)}
            placeholder="ejemplo@correo.com, otro@correo.com (si se deja vacío usa los de alertas SMTP)"
          />
          <p className="text-[11px] text-zinc-500 mt-1">
            Utiliza la configuración SMTP guardada en Administración.
          </p>
        </div>

        <div className="p-3.5 rounded-lg bg-[#09090B] border border-white/10 space-y-2">
          <div className="text-xs font-medium text-zinc-300 mb-1">Información a incluir</div>
          <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
            <input
              type="checkbox"
              checked={includePersonal}
              onChange={(e) => setIncludePersonal(e.target.checked)}
              className="accent-red-600"
            />
            Datos personales, contacto, DNI, soporte y pasaporte
          </label>
          <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
            <input
              type="checkbox"
              checked={includeExpirations}
              onChange={(e) => setIncludeExpirations(e.target.checked)}
              className="accent-red-600"
            />
            Todas las fechas de caducidad (DNI, pasaporte, carnet, documentos e ITV/seguro)
          </label>
          <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
            <input
              type="checkbox"
              checked={includeMedical}
              onChange={(e) => setIncludeMedical(e.target.checked)}
              className="accent-red-600"
            />
            Datos médicos (Nº Seguridad Social, Número TSI, grupo sanguíneo y alergias)
          </label>
          <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
            <input
              type="checkbox"
              checked={includeVehicles}
              onChange={(e) => setIncludeVehicles(e.target.checked)}
              className="accent-red-600"
            />
            Vehículos asignados (matrícula, póliza e ITV)
          </label>
        </div>

        <div>
          <label className={labelCls}>Mensaje adicional (opcional)</label>
          <textarea
            rows={2}
            className={inputCls}
            value={customMessage}
            onChange={(e) => setCustomMessage(e.target.value)}
            placeholder="Nota personal para incluir en la cabecera del correo..."
          />
        </div>

        <div className="flex justify-end gap-3 pt-2 border-t border-white/[0.06]">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg border border-white/10 text-sm text-zinc-300 hover:bg-white/5"
          >
            Cerrar
          </button>
          <button
            type="submit"
            disabled={sending}
            className="px-5 py-2 rounded-lg bg-red-600 hover:bg-red-500 disabled:opacity-50 text-sm font-medium text-white"
          >
            {sending ? 'Enviando...' : 'Enviar ficha por correo'}
          </button>
        </div>
      </form>
    </ModalShell>
  );
}

export function VehiculoModal({
  personas,
  initial,
  defaultPersonaId,
  onClose,
  onSaved,
}: {
  personas: Persona[];
  initial?: Vehiculo | null;
  defaultPersonaId?: number;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [form, setForm] = useState({
    persona_id: initial?.persona_id ?? defaultPersonaId ?? '',
    matricula: initial?.matricula || '',
    marca: initial?.marca || '',
    modelo: initial?.modelo || '',
    anio: initial?.anio ? String(initial.anio) : '',
    color: initial?.color || '',
    bastidor: initial?.bastidor || '',
    fecha_itv: initial?.fecha_itv || '',
    fecha_seguro: initial?.fecha_seguro || '',
    seguro_compania: initial?.seguro_compania || '',
    num_poliza: initial?.num_poliza || '',
    estado: (initial?.estado || 'Activo') as EstadoVehiculo,
    notas: initial?.notas || '',
  });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSaving(true);
    try {
      const url = initial ? `/api/vehiculos/${initial.id}` : '/api/vehiculos';
      const res = await apiFetch(url, {
        method: initial ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...form,
          persona_id: form.persona_id ? Number(form.persona_id) : null,
          anio: form.anio ? Number(form.anio) : null,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Error guardando vehículo');
      onSaved();
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Error inesperado');
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalShell title={initial ? 'Editar Vehículo' : 'Nuevo Vehículo'} onClose={onClose}>
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <div className="p-3 rounded-lg bg-red-950/50 border border-red-500/40 text-xs text-red-200">
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className={labelCls}>Persona asignada</label>
            <select
              className={inputCls}
              value={form.persona_id}
              onChange={(e) => setForm({ ...form, persona_id: e.target.value })}
            >
              <option value="">Sin asignar</option>
              {personas.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.apellidos}, {p.nombre} ({p.dni})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className={labelCls}>Matrícula *</label>
            <input
              required
              className={`${inputCls} font-mono uppercase`}
              value={form.matricula}
              onChange={(e) => setForm({ ...form, matricula: e.target.value.toUpperCase() })}
              placeholder="4567LMN"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className={labelCls}>Marca *</label>
            <input
              required
              className={inputCls}
              value={form.marca}
              onChange={(e) => setForm({ ...form, marca: e.target.value })}
              placeholder="Toyota"
            />
          </div>
          <div>
            <label className={labelCls}>Modelo *</label>
            <input
              required
              className={inputCls}
              value={form.modelo}
              onChange={(e) => setForm({ ...form, modelo: e.target.value })}
              placeholder="Corolla"
            />
          </div>
          <div>
            <label className={labelCls}>Año</label>
            <input
              type="number"
              className={`${inputCls} font-mono`}
              value={form.anio}
              onChange={(e) => setForm({ ...form, anio: e.target.value })}
              placeholder="2023"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className={labelCls}>Bastidor (VIN)</label>
            <input
              className={`${inputCls} font-mono uppercase`}
              value={form.bastidor}
              onChange={(e) => setForm({ ...form, bastidor: e.target.value.toUpperCase() })}
              placeholder="1FADP5CU3FL123456"
            />
          </div>
          <div>
            <label className={labelCls}>Color</label>
            <input
              className={inputCls}
              value={form.color}
              onChange={(e) => setForm({ ...form, color: e.target.value })}
              placeholder="Negro"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className={labelCls}>Próxima ITV (con aviso)</label>
            <input
              type="date"
              className={`${inputCls} font-mono`}
              value={form.fecha_itv}
              onChange={(e) => setForm({ ...form, fecha_itv: e.target.value })}
            />
          </div>
          <div>
            <label className={labelCls}>Vencimiento Seguro (aviso)</label>
            <input
              type="date"
              className={`${inputCls} font-mono`}
              value={form.fecha_seguro}
              onChange={(e) => setForm({ ...form, fecha_seguro: e.target.value })}
            />
          </div>
          <div>
            <label className={labelCls}>Estado</label>
            <select
              className={inputCls}
              value={form.estado}
              onChange={(e) => setForm({ ...form, estado: e.target.value as EstadoVehiculo })}
            >
              {ESTADOS_VEHICULO.map((est) => (
                <option key={est} value={est}>
                  {est}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className={labelCls}>Aseguradora</label>
            <input
              className={inputCls}
              value={form.seguro_compania}
              onChange={(e) => setForm({ ...form, seguro_compania: e.target.value })}
              placeholder="Mapfre, Mutua, Allianz..."
            />
          </div>
          <div>
            <label className={labelCls}>Nº de Póliza</label>
            <input
              className={`${inputCls} font-mono uppercase`}
              value={form.num_poliza}
              onChange={(e) => setForm({ ...form, num_poliza: e.target.value.toUpperCase() })}
              placeholder="POL-994821"
            />
          </div>
        </div>

        <div>
          <label className={labelCls}>Notas</label>
          <textarea
            rows={2}
            className={inputCls}
            value={form.notas}
            onChange={(e) => setForm({ ...form, notas: e.target.value })}
          />
        </div>

        <div className="flex justify-end gap-3 pt-2 border-t border-white/[0.06]">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg border border-white/10 text-sm text-zinc-300 hover:bg-white/5"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={saving}
            className="px-5 py-2 rounded-lg bg-red-600 hover:bg-red-500 text-sm font-medium text-white"
          >
            {saving ? 'Guardando...' : initial ? 'Guardar Cambios' : 'Registrar Vehículo'}
          </button>
        </div>
      </form>
    </ModalShell>
  );
}

export function MultaModal({
  personas,
  vehiculos,
  initial,
  defaultPersonaId,
  onClose,
  onSaved,
}: {
  personas: Persona[];
  vehiculos: Vehiculo[];
  initial?: Multa | null;
  defaultPersonaId?: number;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [form, setForm] = useState({
    persona_id: initial?.persona_id ?? defaultPersonaId ?? personas[0]?.id ?? 0,
    vehiculo_id: initial?.vehiculo_id ?? '',
    numero_expediente: initial?.numero_expediente || `EXP-${new Date().getFullYear()}-`,
    concepto: initial?.concepto || '',
    fecha_infraccion: initial?.fecha_infraccion || new Date().toISOString().slice(0, 10),
    lugar: initial?.lugar || '',
    estado: (initial?.estado || 'Pendiente') as EstadoMulta,
    notas: initial?.notas || '',
  });
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!form.persona_id && personas[0]?.id) {
      setForm((f) => ({ ...f, persona_id: personas[0].id }));
    }
  }, [personas, form.persona_id]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSaving(true);
    try {
      const fd = new FormData();
      fd.append('persona_id', String(form.persona_id));
      if (form.vehiculo_id) fd.append('vehiculo_id', String(form.vehiculo_id));
      fd.append('numero_expediente', form.numero_expediente);
      fd.append('concepto', form.concepto);
      fd.append('fecha_infraccion', form.fecha_infraccion);
      fd.append('lugar', form.lugar);
      fd.append('estado', form.estado);
      fd.append('notas', form.notas);
      if (file) fd.append('archivo', file);

      const url = initial ? `/api/multas/${initial.id}` : '/api/multas';
      const res = await apiFetch(url, {
        method: initial ? 'PUT' : 'POST',
        body: fd,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Error guardando multa');
      onSaved();
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Error inesperado');
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalShell title={initial ? 'Editar Multa' : 'Subir y Asociar Multa'} onClose={onClose}>
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <div className="p-3 rounded-lg bg-red-950/50 border border-red-500/40 text-xs text-red-200">
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className={labelCls}>Persona asociada *</label>
            <select
              required
              className={inputCls}
              value={form.persona_id}
              onChange={(e) => setForm({ ...form, persona_id: Number(e.target.value) })}
            >
              {personas.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.apellidos}, {p.nombre} ({p.dni})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className={labelCls}>Vehículo asociado</label>
            <select
              className={inputCls}
              value={form.vehiculo_id}
              onChange={(e) => setForm({ ...form, vehiculo_id: e.target.value })}
            >
              <option value="">Sin vehículo asociado</option>
              {vehiculos.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.matricula} — {v.marca} {v.modelo}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className={labelCls}>Nº Expediente *</label>
            <input
              required
              className={`${inputCls} font-mono uppercase`}
              value={form.numero_expediente}
              onChange={(e) => setForm({ ...form, numero_expediente: e.target.value.toUpperCase() })}
            />
          </div>
          <div>
            <label className={labelCls}>Fecha *</label>
            <input
              type="date"
              required
              className={`${inputCls} font-mono`}
              value={form.fecha_infraccion}
              onChange={(e) => setForm({ ...form, fecha_infraccion: e.target.value })}
            />
          </div>
          <div>
            <label className={labelCls}>Estado</label>
            <select
              className={inputCls}
              value={form.estado}
              onChange={(e) => setForm({ ...form, estado: e.target.value as EstadoMulta })}
            >
              {ESTADOS_MULTA.map((est) => (
                <option key={est} value={est}>
                  {est}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <label className={labelCls}>Concepto / Motivo de la multa *</label>
          <input
            required
            className={inputCls}
            value={form.concepto}
            onChange={(e) => setForm({ ...form, concepto: e.target.value })}
            placeholder="Ej. Radar A-6, Zona Bajas Emisiones..."
          />
        </div>

        <div>
          <label className={labelCls}>Lugar / Organismo</label>
          <input
            className={inputCls}
            value={form.lugar}
            onChange={(e) => setForm({ ...form, lugar: e.target.value })}
            placeholder="Ej. DGT / Ayuntamiento de Madrid"
          />
        </div>

        <div>
          <label className={labelCls}>
            Archivo de la multa (PDF o foto JPG/PNG/WEBP){initial?.nombre_archivo ? ` — actual: ${initial.nombre_archivo}` : ''}
          </label>
          <label className="flex flex-col items-center justify-center w-full h-28 rounded-lg border border-dashed border-white/15 bg-[#09090B] hover:border-red-500/50 cursor-pointer transition-colors px-4 text-center">
            <Upload className="w-5 h-5 text-red-500 mb-1.5" />
            <span className="text-xs font-medium text-zinc-200">
              {file ? file.name : 'Haz clic para adjuntar documento de la multa (opcional)'}
            </span>
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp,application/pdf"
              className="hidden"
              onChange={(e) => setFile(e.target.files?.[0] || null)}
            />
          </label>
        </div>

        <div>
          <label className={labelCls}>Notas</label>
          <textarea
            rows={2}
            className={inputCls}
            value={form.notas}
            onChange={(e) => setForm({ ...form, notas: e.target.value })}
          />
        </div>

        <div className="flex justify-end gap-3 pt-2 border-t border-white/[0.06]">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg border border-white/10 text-sm text-zinc-300 hover:bg-white/5"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={saving}
            className="px-5 py-2 rounded-lg bg-red-600 hover:bg-red-500 text-sm font-medium text-white"
          >
            {saving ? 'Guardando...' : initial ? 'Guardar Cambios' : 'Guardar Multa'}
          </button>
        </div>
      </form>
    </ModalShell>
  );
}

export function ChangePasswordModal({ onClose }: { onClose: () => void }) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (newPassword !== confirmPassword) {
      setError('Las contraseñas nuevas no coinciden.');
      return;
    }
    setSaving(true);
    try {
      const res = await apiFetch('/api/auth/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          current_password: currentPassword,
          new_password: newPassword,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No se pudo cambiar la contraseña');
      setSuccess(true);
      setTimeout(() => onClose(), 1000);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Error inesperado');
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalShell title="Cambiar Mi Contraseña" onClose={onClose}>
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <div className="p-3 rounded-lg bg-red-950/50 border border-red-500/40 text-xs text-red-200">
            {error}
          </div>
        )}
        {success && (
          <div className="p-3 rounded-lg bg-emerald-950/50 border border-emerald-500/40 text-xs text-emerald-200">
            Contraseña actualizada correctamente.
          </div>
        )}

        <div>
          <label className={labelCls}>Contraseña actual *</label>
          <input
            required
            type="password"
            className={inputCls}
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
          />
        </div>
        <div>
          <label className={labelCls}>Nueva contraseña (mínimo 6 caracteres) *</label>
          <input
            required
            minLength={6}
            type="password"
            className={inputCls}
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
          />
        </div>
        <div>
          <label className={labelCls}>Confirmar nueva contraseña *</label>
          <input
            required
            minLength={6}
            type="password"
            className={inputCls}
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
          />
        </div>

        <div className="flex justify-end gap-3 pt-2 border-t border-white/[0.06]">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg border border-white/10 text-sm text-zinc-300 hover:bg-white/5"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={saving}
            className="px-5 py-2 rounded-lg bg-red-600 hover:bg-red-500 text-sm font-medium text-white"
          >
            {saving ? 'Actualizando...' : 'Actualizar Contraseña'}
          </button>
        </div>
      </form>
    </ModalShell>
  );
}
