import React, { useState } from 'react';
import {
  AlertTriangle,
  Bell,
  BellOff,
  Cake,
  Calendar,
  Check,
  CheckCircle2,
  Edit3,
  Plus,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import type {
  ExpirationItem,
  Persona,
  Recordatorio,
  RecurrenceType,
  Vehiculo,
  VencimientosResponse,
} from '../types';

const CATEGORIAS = [
  'Hogar',
  'Salud',
  'Impuestos',
  'Seguros',
  'Documentación',
  'Vehículo',
  'Familia',
  'Otro',
];

interface Props {
  vencimientos: VencimientosResponse | null;
  recordatorios: Recordatorio[];
  personas: Persona[];
  vehiculos: Vehiculo[];
  canEdit: boolean;
  onRefresh: () => Promise<void>;
  onOpenPersona: (personaId: number) => void;
  onOpenVehiculos: () => void;
}

export function VencimientosView({
  vencimientos,
  recordatorios,
  personas,
  vehiculos,
  canEdit,
  onRefresh,
  onOpenPersona,
  onOpenVehiculos,
}: Props) {
  const [filter, setFilter] = useState<
    'todos' | 'urgentes' | 'proximos' | 'silenciados' | 'recordatorios'
  >('todos');
  const [busyKey, setBusyKey] = useState<string>('');
  const [modalOpen, setModalOpen] = useState<{ open: boolean; item?: Recordatorio | null }>({
    open: false,
  });

  const items = vencimientos?.items || [];
  const silencedItems = vencimientos?.silenced || [];
  const birthdays = vencimientos?.birthdays || [];
  const counts = vencimientos?.counts || {
    expired: 0,
    urgent7: 0,
    soon30: 0,
    totalUrgent: 0,
    silenced: 0,
  };

  const filteredItems =
    filter === 'silenciados'
      ? silencedItems
      : items.filter((it) => {
          if (filter === 'urgentes') return it.dias_restantes <= 7;
          if (filter === 'proximos') return it.dias_restantes >= 0 && it.dias_restantes <= 30;
          return true;
        });

  const handleToggleRec = async (id: number, advanceCycle = false) => {
    await apiFetch(`/api/recordatorios/${id}/toggle`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(advanceCycle ? { advance_cycle: true } : {}),
    });
    await onRefresh();
  };

  const handleDeleteRec = async (id: number) => {
    await apiFetch(`/api/recordatorios/${id}`, { method: 'DELETE' });
    await onRefresh();
  };

  const handleSilence = async (it: ExpirationItem) => {
    setBusyKey(it.key);
    try {
      await apiFetch('/api/vencimientos/silence', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          key: it.key,
          target_date: it.fecha_objetivo,
          motivo: 'Ya renovado / aviso silenciado',
        }),
      });
      await onRefresh();
    } finally {
      setBusyKey('');
    }
  };

  const handleUnsilence = async (it: ExpirationItem) => {
    setBusyKey(it.key);
    try {
      await apiFetch('/api/vencimientos/unsilence', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          key: it.key,
          target_date: it.fecha_objetivo,
        }),
      });
      await onRefresh();
    } finally {
      setBusyKey('');
    }
  };

  const handleNavigate = (it: ExpirationItem) => {
    if (it.persona_id) {
      onOpenPersona(it.persona_id);
    } else if (it.vehiculo_id) {
      onOpenVehiculos();
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-white tracking-tight">
            Vencimientos y Recordatorios Familiares
          </h1>
          <p className="text-sm text-zinc-400 mt-1">
            Agenda centralizada de caducidades (DNI, pasaportes, carnets, ITV, seguros, documentos) y avisos del hogar.
          </p>
        </div>

        {canEdit && (
          <button
            onClick={() => setModalOpen({ open: true, item: null })}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-red-600 hover:bg-red-500 text-xs font-medium text-white transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" /> Nuevo Recordatorio
          </button>
        )}
      </div>

      {/* Tarjetas de resumen de vencimientos */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-[#121216] border border-red-500/25 rounded-xl p-4">
          <div className="text-xs text-zinc-400">Caducados</div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-red-400 mt-1">
            {counts.expired}
          </div>
          <div className="text-xs text-zinc-500 mt-0.5">Requieren renovación</div>
        </div>
        <div className="bg-[#121216] border border-amber-500/25 rounded-xl p-4">
          <div className="text-xs text-zinc-400">Próximos 7 días</div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-amber-400 mt-1">
            {counts.urgent7}
          </div>
          <div className="text-xs text-zinc-500 mt-0.5">Ventana de aviso por correo</div>
        </div>
        <div className="bg-[#121216] border border-white/[0.08] rounded-xl p-4">
          <div className="text-xs text-zinc-400">Entre 8 y 30 días</div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-white mt-1">
            {counts.soon30}
          </div>
          <div className="text-xs text-zinc-500 mt-0.5">Próximos vencimientos</div>
        </div>
        <div className="bg-[#121216] border border-white/[0.08] rounded-xl p-4">
          <div className="text-xs text-zinc-400">Cumpleaños (45d)</div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-emerald-400 mt-1">
            {birthdays.length}
          </div>
          <div className="text-xs text-zinc-500 mt-0.5">Celebraciones familiares</div>
        </div>
      </div>

      {/* Próximos cumpleaños familiares */}
      {birthdays.length > 0 && (
        <div className="bg-[#121216] border border-white/[0.08] rounded-xl p-5 space-y-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-white">
            <Cake className="w-4 h-4 text-red-400" />
            Próximos cumpleaños de la familia
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {birthdays.map((b) => (
              <button
                key={b.persona_id}
                onClick={() => onOpenPersona(b.persona_id)}
                className="text-left p-3 rounded-lg bg-[#09090B] border border-white/10 hover:border-red-500/40 flex items-center justify-between gap-2 transition-colors"
              >
                <div className="min-w-0">
                  <div className="text-xs font-medium text-white truncate">
                    {b.persona_nombre}
                    {b.parentesco ? ` (${b.parentesco})` : ''}
                  </div>
                  <div className="text-[11px] font-mono text-zinc-500 mt-0.5">
                    {b.fecha} · Cumple {b.cumple_anios} años
                  </div>
                </div>
                <span className="text-xs font-mono text-emerald-400 shrink-0">
                  {b.dias_restantes === 0 ? '¡Hoy!' : `en ${b.dias_restantes}d`}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Filtros de vista */}
      <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-lg bg-[#121216] border border-white/[0.08]">
        {[
          { id: 'todos', label: `Todos los vencimientos (${items.length})` },
          { id: 'urgentes', label: `Urgentes ≤ 7d (${counts.totalUrgent})` },
          { id: 'proximos', label: 'Próximos 30 días' },
          { id: 'silenciados', label: `Silenciados (${silencedItems.length})` },
          { id: 'recordatorios', label: `Mis recordatorios (${recordatorios.length})` },
        ].map((f) => (
          <button
            key={f.id}
            onClick={() => setFilter(f.id as typeof filter)}
            className={`px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              filter === f.id ? 'bg-red-600 text-white' : 'text-zinc-400 hover:text-zinc-100'
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      {filter === 'recordatorios' ? (
        <div className="bg-[#121216] border border-white/[0.08] rounded-xl divide-y divide-white/[0.06]">
          {recordatorios.length === 0 ? (
            <div className="p-10 text-center">
              <Bell className="w-8 h-8 text-zinc-600 mx-auto mb-2" />
              <p className="text-sm text-zinc-300">No tienes recordatorios personalizados</p>
              <p className="text-xs text-zinc-500 mt-1">
                Crea avisos para seguro del hogar, IBI, citas médicas, revisiones o cualquier fecha importante.
              </p>
            </div>
          ) : (
            recordatorios.map((r) => (
              <div key={r.id} className="p-4 flex flex-wrap items-center justify-between gap-4">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-medium text-red-400">{r.categoria}</span>
                    {r.recurrente !== 'ninguno' && (
                      <span className="text-[11px] font-mono text-zinc-400">
                        · {r.recurrente === 'mensual' ? 'Mensual' : 'Anual'}
                      </span>
                    )}
                    {r.completado === 1 && (
                      <span className="text-[11px] text-emerald-400 font-medium">· Completado</span>
                    )}
                  </div>
                  <div
                    className={`text-sm font-medium mt-0.5 ${
                      r.completado === 1 ? 'line-through text-zinc-500' : 'text-white'
                    }`}
                  >
                    {r.titulo}
                  </div>
                  <div className="text-xs text-zinc-400 mt-1 flex flex-wrap items-center gap-x-2 font-mono">
                    <span>Vence: {r.fecha_vencimiento}</span>
                    <span>· Aviso {r.avisar_dias_antes}d antes</span>
                    {r.persona_nombre && <span className="font-sans">· {r.persona_nombre}</span>}
                    {r.vehiculo_matricula && <span>· {r.vehiculo_matricula}</span>}
                  </div>
                </div>

                {canEdit && (
                  <div className="flex items-center gap-1.5 shrink-0">
                    {r.recurrente !== 'ninguno' && (
                      <button
                        type="button"
                        onClick={() => handleToggleRec(r.id, true)}
                        title={`Renovar al siguiente ciclo (${r.recurrente})`}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-white/10 bg-[#09090B] hover:border-emerald-500/40 text-xs text-emerald-300"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        {r.recurrente === 'mensual' ? '+1 mes' : '+1 año'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleToggleRec(r.id, false)}
                      title={r.completado === 1 ? 'Reabrir' : 'Marcar completado'}
                      className={`p-2 rounded-lg border border-white/10 ${
                        r.completado === 1
                          ? 'text-zinc-400 hover:text-white'
                          : 'text-emerald-400 hover:bg-emerald-950/30'
                      }`}
                    >
                      <CheckCircle2 className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setModalOpen({ open: true, item: r })}
                      className="p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-white/5"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteRec(r.id)}
                      className="p-2 rounded-lg text-zinc-400 hover:text-red-400 hover:bg-red-950/30"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      ) : (
        <div className="bg-[#121216] border border-white/[0.08] rounded-xl divide-y divide-white/[0.06]">
          {filteredItems.length === 0 ? (
            <div className="p-10 text-center">
              <Calendar className="w-8 h-8 text-zinc-600 mx-auto mb-2" />
              <p className="text-sm text-zinc-300">No hay vencimientos en esta vista</p>
            </div>
          ) : (
            filteredItems.map((it) => {
              const d = it.dias_restantes;
              const badgeCls =
                d < 0
                  ? 'text-red-400 bg-red-950/50 border-red-500/40'
                  : d <= 7
                    ? 'text-amber-300 bg-amber-950/50 border-amber-500/40'
                    : d <= 30
                      ? 'text-zinc-200 bg-white/5 border-white/15'
                      : 'text-zinc-400 bg-[#09090B] border-white/10';
              const statusTxt =
                d < 0
                  ? `Caducado hace ${Math.abs(d)}d`
                  : d === 0
                    ? 'Caduca hoy'
                    : `En ${d} días`;

              return (
                <div
                  key={it.key}
                  onClick={() => handleNavigate(it)}
                  className="p-4 flex flex-wrap items-center justify-between gap-4 hover:bg-white/[0.02] cursor-pointer transition-colors"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      {filter !== 'silenciados' && d <= 7 && (
                        <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                      )}
                      {filter === 'silenciados' && (
                        <BellOff className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                      )}
                      <span className="text-xs font-medium text-red-400">{it.tipo}</span>
                      <span className="text-zinc-600">·</span>
                      <span className="text-xs font-mono text-zinc-400">{it.fecha_objetivo}</span>
                    </div>
                    <div className="text-sm font-medium text-white mt-0.5 truncate">{it.titulo}</div>
                    {filter === 'silenciados' && it.motivo_silencio && (
                      <div className="text-xs text-zinc-500 mt-0.5">{it.motivo_silencio}</div>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0" onClick={(e) => e.stopPropagation()}>
                    <span className={`px-2.5 py-1 rounded-md border text-xs font-mono ${badgeCls}`}>
                      {statusTxt}
                    </span>

                    {canEdit && filter === 'silenciados' ? (
                      <button
                        type="button"
                        disabled={busyKey === it.key}
                        onClick={() => handleUnsilence(it)}
                        title="Volver a activar la notificación de caducidad"
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-white/10 bg-[#09090B] hover:border-emerald-500/40 text-xs text-zinc-200 disabled:opacity-50 whitespace-nowrap"
                      >
                        <Bell className="w-3.5 h-3.5 text-emerald-400" />
                        Reactivar
                      </button>
                    ) : (
                      canEdit && (
                        <button
                          type="button"
                          disabled={busyKey === it.key}
                          onClick={() => handleSilence(it)}
                          title="Ya lo sé / Ya tengo otro renovado — dejar de avisar"
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-white/10 bg-[#09090B] hover:border-amber-500/40 text-xs text-zinc-300 hover:text-white disabled:opacity-50 whitespace-nowrap"
                        >
                          <BellOff className="w-3.5 h-3.5 text-amber-400" />
                          Ya lo sé
                        </button>
                      )
                    )}

                    {canEdit && it.recordatorio_id && filter !== 'silenciados' && (
                      <button
                        type="button"
                        onClick={() => handleToggleRec(it.recordatorio_id!, false)}
                        title="Marcar completado"
                        className="p-1.5 rounded-lg border border-white/10 text-emerald-400 hover:bg-emerald-950/30"
                      >
                        <Check className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {canEdit && modalOpen.open && (
        <RecordatorioModal
          personas={personas}
          vehiculos={vehiculos}
          initial={modalOpen.item}
          onClose={() => setModalOpen({ open: false })}
          onSaved={onRefresh}
        />
      )}
    </div>
  );
}

function RecordatorioModal({
  personas,
  vehiculos,
  initial,
  onClose,
  onSaved,
}: {
  personas: Persona[];
  vehiculos: Vehiculo[];
  initial?: Recordatorio | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [form, setForm] = useState({
    titulo: initial?.titulo || '',
    categoria: initial?.categoria || 'Hogar',
    persona_id: initial?.persona_id ?? '',
    vehiculo_id: initial?.vehiculo_id ?? '',
    fecha_vencimiento: initial?.fecha_vencimiento || new Date().toISOString().slice(0, 10),
    avisar_dias_antes: initial?.avisar_dias_antes ?? 7,
    recurrente: (initial?.recurrente || 'ninguno') as RecurrenceType,
    notas: initial?.notas || '',
  });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const inputCls =
    'w-full bg-[#09090B] border border-white/10 rounded-lg px-3 py-2 text-sm text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-red-500';
  const labelCls = 'block text-xs font-medium text-zinc-400 mb-1.5';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSaving(true);
    try {
      const url = initial ? `/api/recordatorios/${initial.id}` : '/api/recordatorios';
      const res = await apiFetch(url, {
        method: initial ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...form,
          persona_id: form.persona_id ? Number(form.persona_id) : null,
          vehiculo_id: form.vehiculo_id ? Number(form.vehiculo_id) : null,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No se pudo guardar el recordatorio.');
      await onSaved();
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Error guardando recordatorio.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl bg-[#121216] border border-white/10 rounded-xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 border-b border-white/[0.08] flex items-center justify-between">
          <h3 className="text-base font-semibold text-white">
            {initial ? 'Editar Recordatorio' : 'Nuevo Recordatorio Familiar'}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/5"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {error && (
            <div className="p-3 rounded-lg bg-red-950/50 border border-red-500/40 text-xs text-red-200">
              {error}
            </div>
          )}

          <div>
            <label className={labelCls}>Concepto / Título *</label>
            <input
              required
              className={inputCls}
              value={form.titulo}
              onChange={(e) => setForm({ ...form, titulo: e.target.value })}
              placeholder="Ej. Seguro del hogar, IBI anual, Revisión caldera..."
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className={labelCls}>Categoría</label>
              <select
                className={inputCls}
                value={form.categoria}
                onChange={(e) => setForm({ ...form, categoria: e.target.value })}
              >
                {CATEGORIAS.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelCls}>Fecha límite *</label>
              <input
                type="date"
                required
                className={`${inputCls} font-mono`}
                value={form.fecha_vencimiento}
                onChange={(e) => setForm({ ...form, fecha_vencimiento: e.target.value })}
              />
            </div>
            <div>
              <label className={labelCls}>Avisar días antes</label>
              <input
                type="number"
                min={1}
                max={90}
                className={`${inputCls} font-mono`}
                value={form.avisar_dias_antes}
                onChange={(e) =>
                  setForm({ ...form, avisar_dias_antes: Math.max(1, Number(e.target.value) || 7) })
                }
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className={labelCls}>Persona (opcional)</label>
              <select
                className={inputCls}
                value={form.persona_id}
                onChange={(e) => setForm({ ...form, persona_id: e.target.value })}
              >
                <option value="">General / Toda la familia</option>
                {personas.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.nombre} {p.apellidos}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelCls}>Vehículo (opcional)</label>
              <select
                className={inputCls}
                value={form.vehiculo_id}
                onChange={(e) => setForm({ ...form, vehiculo_id: e.target.value })}
              >
                <option value="">Ninguno</option>
                {vehiculos.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.matricula} ({v.marca})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelCls}>Repetición</label>
              <select
                className={inputCls}
                value={form.recurrente}
                onChange={(e) => setForm({ ...form, recurrente: e.target.value as RecurrenceType })}
              >
                <option value="ninguno">Una sola vez</option>
                <option value="mensual">Mensual</option>
                <option value="anual">Anual</option>
              </select>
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
              {saving ? 'Guardando...' : 'Guardar Recordatorio'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
