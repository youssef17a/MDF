import React, { useCallback, useEffect, useState } from 'react';
import { BellRing, CheckCircle2, Clock, Lock, Mail, Play, Save, Send, Server } from 'lucide-react';
import { apiFetch, apiJson } from '../lib/api';
import type { SmtpConfig } from '../types';

export function SmtpConfigView() {
  const [form, setForm] = useState({
    enabled: false,
    host: '',
    port: 587,
    encryption: 'tls' as 'tls' | 'ssl' | 'none',
    username: '',
    password: '',
    clear_password: false,
    from_email: '',
    from_name: 'MDF — Archivo Familiar',
    recipients: '',
    days_before: 7,
    send_on_expiry_day: true,
    notify_affected_person: true,
    notify_birthdays: true,
  });
  const [meta, setMeta] = useState<{
    has_password: boolean;
    last_run_at: string | null;
    last_status: string | null;
    last_message: string | null;
    pending_due_count: number;
  }>({
    has_password: false,
    last_run_at: null,
    last_status: null,
    last_message: null,
    pending_due_count: 0,
  });

  const [testEmail, setTestEmail] = useState('');
  const [forceRun, setForceRun] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [running, setRunning] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const loadConfig = useCallback(async () => {
    setLoading(true);
    try {
      const cfg = await apiJson<SmtpConfig>('/api/admin/smtp');
      setForm((prev) => ({
        ...prev,
        enabled: cfg.enabled,
        host: cfg.host || '',
        port: cfg.port || 587,
        encryption: cfg.encryption || 'tls',
        username: cfg.username || '',
        password: '',
        clear_password: false,
        from_email: cfg.from_email || '',
        from_name: cfg.from_name || 'MDF — Archivo Familiar',
        recipients: cfg.recipients || '',
        days_before: cfg.days_before || 7,
        send_on_expiry_day: cfg.send_on_expiry_day ?? true,
        notify_affected_person: cfg.notify_affected_person ?? true,
        notify_birthdays: cfg.notify_birthdays ?? true,
      }));
      setMeta({
        has_password: cfg.has_password,
        last_run_at: cfg.last_run_at,
        last_status: cfg.last_status,
        last_message: cfg.last_message,
        pending_due_count: cfg.pending_due_count,
      });
    } catch (err: unknown) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Error cargando configuración SMTP.',
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadConfig();
  }, [loadConfig]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setSaving(true);
    try {
      const res = await apiFetch('/api/admin/smtp', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No se pudo guardar la configuración SMTP.');
      setForm((prev) => ({ ...prev, password: '', clear_password: false }));
      setMeta({
        has_password: Boolean(data.has_password),
        last_run_at: data.last_run_at || null,
        last_status: data.last_status || null,
        last_message: data.last_message || null,
        pending_due_count: Number(data.pending_due_count || 0),
      });
      setFeedback({ type: 'ok', text: 'Configuración SMTP guardada y cifrada correctamente.' });
    } catch (err: unknown) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Error guardando configuración SMTP.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleTest = async () => {
    setFeedback(null);
    setTesting(true);
    try {
      const res = await apiFetch('/api/admin/smtp/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...form, test_email: testEmail.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Fallo al enviar correo de prueba.');
      setFeedback({ type: 'ok', text: data.message || 'Correo de prueba enviado correctamente.' });
    } catch (err: unknown) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'No se pudo enviar el correo de prueba.',
      });
    } finally {
      setTesting(false);
    }
  };

  const handleRunReminders = async () => {
    setFeedback(null);
    setRunning(true);
    try {
      const res = await apiFetch('/api/admin/smtp/run-reminders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ force: forceRun }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No se pudieron procesar los recordatorios.');
      if (data.skipped) {
        setFeedback({ type: 'err', text: `Omitido: ${data.reason || 'SMTP desactivado'}` });
      } else if (data.sentCount > 0) {
        const expCount = Array.isArray(data.itemsSent) ? data.itemsSent.length : data.sentCount;
        const bCount = Array.isArray(data.birthdaysSent) ? data.birthdaysSent.length : 0;
        const persCount = Array.isArray(data.personalEmailsSent) ? data.personalEmailsSent.length : 0;
        setFeedback({
          type: 'ok',
          text: `Enviado resumen general (${expCount} vencimientos${bCount > 0 ? `, ${bCount} cumpleaños` : ''})${persCount > 0 ? ` + ${persCount} correo(s) individual(es) a personas afectadas` : ''}.`,
        });
      } else {
        setFeedback({
          type: 'ok',
          text: 'Comprobación completada: no hay nuevos vencimientos ni cumpleaños pendientes en este ciclo.',
        });
      }
      await loadConfig();
    } catch (err: unknown) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Error enviando recordatorios.',
      });
      await loadConfig();
    } finally {
      setRunning(false);
    }
  };

  const applyPreset = (host: string, port: number, encryption: 'tls' | 'ssl' | 'none') => {
    setForm((prev) => ({ ...prev, host, port, encryption }));
  };

  if (loading) {
    return (
      <div className="bg-[#121216] border border-white/[0.08] rounded-xl p-8 text-sm text-zinc-400">
        Cargando configuración SMTP y alertas...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Estado actual del servicio de avisos */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-[#121216] border border-white/[0.08] rounded-xl p-4">
          <div className="flex items-center gap-2 text-xs text-zinc-400">
            <BellRing className="w-4 h-4 text-red-400" /> Alertas activas en ventana ({form.days_before}d)
          </div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-white mt-1.5">
            {meta.pending_due_count}
          </div>
          <div className="text-xs text-zinc-500 mt-0.5">
            DNI, pasaportes, carnets, ITV, seguros, documentos, recordatorios y cumpleaños
          </div>
        </div>

        <div className="bg-[#121216] border border-white/[0.08] rounded-xl p-4">
          <div className="flex items-center gap-2 text-xs text-zinc-400">
            <Clock className="w-4 h-4 text-red-400" /> Última ejecución automática
          </div>
          <div className="text-sm font-mono text-zinc-100 mt-2">
            {meta.last_run_at || 'Aún no ejecutado'}
          </div>
          {meta.last_message && (
            <div
              className={`text-xs mt-1 line-clamp-2 ${
                meta.last_status === 'error' ? 'text-red-400' : 'text-emerald-400'
              }`}
            >
              {meta.last_message}
            </div>
          )}
        </div>

        <div className="bg-[#121216] border border-white/[0.08] rounded-xl p-4">
          <div className="flex items-center gap-2 text-xs text-zinc-400">
            <Server className="w-4 h-4 text-red-400" /> Programación en Ubuntu Server
          </div>
          <div className="text-xs text-zinc-300 mt-2 leading-relaxed">
            Cron diario instalado automáticamente en{' '}
            <span className="font-mono text-white">/etc/cron.d/mdf-reminders</span> a las{' '}
            <span className="font-mono text-white">08:30</span> cada día sin duplicar envíos.
          </div>
        </div>
      </div>

      {feedback && (
        <div
          className={`p-3.5 rounded-lg border text-xs flex items-center gap-2 ${
            feedback.type === 'ok'
              ? 'bg-emerald-950/40 border-emerald-500/40 text-emerald-200'
              : 'bg-red-950/50 border-red-500/40 text-red-200'
          }`}
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{feedback.text}</span>
        </div>
      )}

      <form
        onSubmit={handleSave}
        className="bg-[#121216] border border-white/[0.08] rounded-xl p-6 space-y-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-white/[0.08]">
          <div>
            <h2 className="text-base font-semibold text-white">
              Credenciales SMTP y Reglas de Recordatorio
            </h2>
            <p className="text-xs text-zinc-400 mt-0.5">
              Envía todo a los destinatarios generales y, además, avisa directamente al correo de cada familiar cuando le caduque algo.
            </p>
          </div>

          <label className="inline-flex items-center gap-2.5 px-3.5 py-2 rounded-lg border border-white/10 bg-[#09090B] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={form.enabled}
              onChange={(e) => setForm({ ...form, enabled: e.target.checked })}
              className="accent-red-600 w-4 h-4"
            />
            <span className="text-xs font-medium text-white">
              {form.enabled ? 'Avisos SMTP activados' : 'Avisos SMTP desactivados'}
            </span>
          </label>
        </div>

        {/* Presets rápidos de proveedor */}
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-zinc-400">Plantillas rápidas:</span>
          <button
            type="button"
            onClick={() => applyPreset('smtp.gmail.com', 587, 'tls')}
            className="px-2.5 py-1 rounded-md border border-white/10 bg-[#09090B] hover:border-red-500/40 text-zinc-300"
          >
            Gmail (587 STARTTLS)
          </button>
          <button
            type="button"
            onClick={() => applyPreset('smtp.gmail.com', 465, 'ssl')}
            className="px-2.5 py-1 rounded-md border border-white/10 bg-[#09090B] hover:border-red-500/40 text-zinc-300"
          >
            Gmail SSL (465)
          </button>
          <button
            type="button"
            onClick={() => applyPreset('smtp.office365.com', 587, 'tls')}
            className="px-2.5 py-1 rounded-md border border-white/10 bg-[#09090B] hover:border-red-500/40 text-zinc-300"
          >
            Outlook / M365 (587)
          </button>
          <button
            type="button"
            onClick={() => applyPreset('127.0.0.1', 25, 'none')}
            className="px-2.5 py-1 rounded-md border border-white/10 bg-[#09090B] hover:border-red-500/40 text-zinc-300"
          >
            Postfix Local (25)
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-zinc-400 mb-1.5">Servidor SMTP *</label>
            <input
              value={form.host}
              onChange={(e) => setForm({ ...form, host: e.target.value })}
              placeholder="smtp.gmail.com"
              className="w-full bg-[#09090B] border border-white/10 rounded-lg px-3 py-2 text-sm text-zinc-100 focus:outline-none focus:border-red-500"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-zinc-400 mb-1.5">Puerto *</label>
            <input
              type="number"
              min={1}
              max={65535}
              value={form.port}
              onChange={(e) => setForm({ ...form, port: Number(e.target.value) || 587 })}
              className="w-full bg-[#09090B] border border-white/10 rounded-lg px-3 py-2 text-sm font-mono text-zinc-100 focus:outline-none focus:border-red-500"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-zinc-400 mb-1.5">Cifrado</label>
            <select
              value={form.encryption}
              onChange={(e) =>
                setForm({ ...form, encryption: e.target.value as 'tls' | 'ssl' | 'none' })
              }
              className="w-full bg-[#09090B] border border-white/10 rounded-lg px-3 py-2 text-sm text-zinc-100 focus:outline-none focus:border-red-500"
            >
              <option value="tls">STARTTLS (587)</option>
              <option value="ssl">SSL / TLS implícito (465)</option>
              <option value="none">Sin cifrado (red local)</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-zinc-400 mb-1.5">
              Usuario SMTP (correo o cuenta)
            </label>
            <input
              value={form.username}
              onChange={(e) => setForm({ ...form, username: e.target.value })}
              placeholder="tu.correo@gmail.com"
              className="w-full bg-[#09090B] border border-white/10 rounded-lg px-3 py-2 text-sm text-zinc-100 focus:outline-none focus:border-red-500"
            />
          </div>
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="block text-xs font-medium text-zinc-400">
                Contraseña / Clave de aplicación
              </label>
              {meta.has_password && (
                <span className="inline-flex items-center gap-1 text-[11px] text-emerald-400">
                  <Lock className="w-3 h-3" /> Guardada cifrada
                </span>
              )}
            </div>
            <input
              type="password"
              value={form.password}
              onChange={(e) => setForm({ ...form, password: e.target.value, clear_password: false })}
              placeholder={
                meta.has_password
                  ? 'Dejar vacío para mantener la clave actual'
                  : 'Contraseña SMTP o App Password'
              }
              className="w-full bg-[#09090B] border border-white/10 rounded-lg px-3 py-2 text-sm text-zinc-100 focus:outline-none focus:border-red-500"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-zinc-400 mb-1.5">
              Correo remitente (From) *
            </label>
            <input
              type="email"
              value={form.from_email}
              onChange={(e) => setForm({ ...form, from_email: e.target.value })}
              placeholder="alertas@familia.es"
              className="w-full bg-[#09090B] border border-white/10 rounded-lg px-3 py-2 text-sm text-zinc-100 focus:outline-none focus:border-red-500"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-zinc-400 mb-1.5">Nombre visible</label>
            <input
              value={form.from_name}
              onChange={(e) => setForm({ ...form, from_name: e.target.value })}
              placeholder="MDF — Archivo Familiar"
              className="w-full bg-[#09090B] border border-white/10 rounded-lg px-3 py-2 text-sm text-zinc-100 focus:outline-none focus:border-red-500"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-zinc-400 mb-1.5">
              Destinatarios de alertas (separados por comas) *
            </label>
            <input
              value={form.recipients}
              onChange={(e) => setForm({ ...form, recipients: e.target.value })}
              placeholder="papa@correo.es, mama@correo.es"
              className="w-full bg-[#09090B] border border-white/10 rounded-lg px-3 py-2 text-sm text-zinc-100 focus:outline-none focus:border-red-500"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-zinc-400 mb-1.5">
              Antelación del aviso (días)
            </label>
            <input
              type="number"
              min={1}
              max={90}
              value={form.days_before}
              onChange={(e) => setForm({ ...form, days_before: Math.max(1, Number(e.target.value) || 7) })}
              className="w-full bg-[#09090B] border border-white/10 rounded-lg px-3 py-2 text-sm font-mono text-zinc-100 focus:outline-none focus:border-red-500"
            />
            <p className="text-[11px] text-zinc-500 mt-1">Por defecto: 7 días (1 semana antes)</p>
          </div>
        </div>

        <div className="space-y-3 pt-2 border-t border-white/[0.06]">
          <label className="flex items-start gap-2.5 text-xs text-zinc-300 cursor-pointer">
            <input
              type="checkbox"
              checked={form.notify_affected_person}
              onChange={(e) => setForm({ ...form, notify_affected_person: e.target.checked })}
              className="accent-red-600 mt-0.5"
            />
            <span>
              <span className="font-medium text-white">
                Enviar también aviso individual al correo de la persona afectada
              </span>
              <span className="block text-[11px] text-zinc-500 mt-0.5">
                Cada persona con email en su ficha recibirá un correo privado solo con sus propios vencimientos (si su correo ya está en Destinatarios de alertas, lo recibirá en el resumen general sin duplicados).
              </span>
            </span>
          </label>

          <label className="flex items-start gap-2.5 text-xs text-zinc-300 cursor-pointer">
            <input
              type="checkbox"
              checked={form.notify_birthdays}
              onChange={(e) => setForm({ ...form, notify_birthdays: e.target.checked })}
              className="accent-red-600 mt-0.5"
            />
            <span>
              <span className="font-medium text-white">
                Avisar también cuando se acerque el cumpleaños de algún familiar
              </span>
              <span className="block text-[11px] text-zinc-500 mt-0.5">
                Incluye los próximos cumpleaños en el correo enviado a Destinatarios de alertas dentro del plazo configurado.
              </span>
            </span>
          </label>

          <div className="flex flex-wrap items-center justify-between gap-4 pt-2">
            <label className="inline-flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
              <input
                type="checkbox"
                checked={form.send_on_expiry_day}
                onChange={(e) => setForm({ ...form, send_on_expiry_day: e.target.checked })}
                className="accent-red-600"
              />
              Enviar también un recordatorio el mismo día del vencimiento o cumpleaños
            </label>

            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-red-600 hover:bg-red-500 disabled:opacity-50 text-xs font-medium text-white transition-colors"
            >
              <Save className="w-4 h-4" />
              {saving ? 'Guardando...' : 'Guardar Configuración SMTP'}
            </button>
          </div>
        </div>
      </form>

      {/* Acciones de prueba y disparo manual */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-[#121216] border border-white/[0.08] rounded-xl p-5 space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <Mail className="w-4 h-4 text-red-400" /> Probar conexión SMTP
          </div>
          <p className="text-xs text-zinc-400">
            Envía un correo de prueba inmediato usando los datos del formulario (si dejas el correo vacío se enviará a los destinatarios configurados).
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="email"
              value={testEmail}
              onChange={(e) => setTestEmail(e.target.value)}
              placeholder="correo-prueba@ejemplo.com (opcional)"
              className="flex-1 min-w-[200px] bg-[#09090B] border border-white/10 rounded-lg px-3 py-2 text-xs text-zinc-100 focus:outline-none focus:border-red-500"
            />
            <button
              type="button"
              onClick={handleTest}
              disabled={testing}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-white/15 bg-[#09090B] hover:bg-white/5 disabled:opacity-50 text-xs font-medium text-white whitespace-nowrap"
            >
              <Send className="w-3.5 h-3.5 text-red-400" />
              {testing ? 'Enviando...' : 'Enviar correo de prueba'}
            </button>
          </div>
        </div>

        <div className="bg-[#121216] border border-white/[0.08] rounded-xl p-5 space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <Play className="w-4 h-4 text-red-400" /> Comprobar y enviar recordatorios ahora
          </div>
          <p className="text-xs text-zinc-400">
            Revisa todos los DNI, pasaportes, carnets, ITV, seguros, documentos y recordatorios pendientes dentro de los próximos {form.days_before} días.
          </p>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="inline-flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
              <input
                type="checkbox"
                checked={forceRun}
                onChange={(e) => setForceRun(e.target.checked)}
                className="accent-red-600"
              />
              Forzar envío (ignorar duplicados ya enviados)
            </label>
            <button
              type="button"
              onClick={handleRunReminders}
              disabled={running}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-red-600 hover:bg-red-500 disabled:opacity-50 text-xs font-medium text-white whitespace-nowrap"
            >
              <BellRing className="w-3.5 h-3.5" />
              {running ? 'Procesando...' : 'Ejecutar comprobación ahora'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
