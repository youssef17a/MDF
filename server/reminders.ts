import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { sendSmtpEmail } from './smtpMailer.ts';

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getSmtpCipherKey(dataDir: string): Buffer {
  const envKey = process.env.SMTP_ENCRYPTION_KEY?.trim();
  if (envKey) {
    return crypto.createHash('sha256').update(envKey).digest();
  }
  const keyFile = path.join(dataDir, '.smtp_key');
  if (fs.existsSync(keyFile)) {
    const raw = fs.readFileSync(keyFile, 'utf8').trim();
    if (raw.length === 64) {
      return Buffer.from(raw, 'hex');
    }
  }
  const generated = crypto.randomBytes(32);
  fs.writeFileSync(keyFile, generated.toString('hex'), { mode: 0o600 });
  return generated;
}

export function encryptSmtpSecret(plaintext: string, dataDir: string): string {
  if (!plaintext) return '';
  const key = getSmtpCipherKey(dataDir);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, enc]).toString('base64');
}

export function decryptSmtpSecret(encoded: string | null | undefined, dataDir: string): string {
  if (!encoded) return '';
  const raw = Buffer.from(encoded, 'base64');
  if (raw.length <= 28) return '';
  const iv = raw.subarray(0, 12);
  const tag = raw.subarray(12, 28);
  const data = raw.subarray(28);
  try {
    const key = getSmtpCipherKey(dataDir);
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
  } catch {
    return '';
  }
}

function computeDaysDiff(dateStr: string | null | undefined): number | null {
  if (!dateStr || !String(dateStr).trim()) return null;
  const clean = String(dateStr).trim().slice(0, 10);
  const target = new Date(`${clean}T00:00:00`);
  if (Number.isNaN(target.getTime())) return null;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return Math.round((target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
}

export interface ExpirationItem {
  key: string;
  tipo: string;
  titulo: string;
  fecha_objetivo: string;
  dias_restantes: number;
  avisar_dias_antes: number;
  persona_id: number | null;
  persona_nombre: string | null;
  vehiculo_id: number | null;
  vehiculo_matricula: string | null;
  documento_id: number | null;
  recordatorio_id: number | null;
}

export function collectFamilyExpirations(db: DatabaseSync, defaultAdvanceDays = 7) {
  const items: ExpirationItem[] = [];
  const birthdays: Array<{
    persona_id: number;
    persona_nombre: string;
    parentesco: string;
    fecha: string;
    dias_restantes: number;
    cumple_anios: number;
  }> = [];

  const personas = db
    .prepare(
      'SELECT id, nombre, apellidos, parentesco, dni, fecha_nacimiento, fecha_validez, pasaporte_num, pasaporte_validez, carnet_validez FROM personas ORDER BY apellidos ASC, nombre ASC'
    )
    .all() as Array<Record<string, unknown>>;

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  for (const p of personas) {
    const pid = Number(p.id);
    const fullName = `${p.nombre || ''} ${p.apellidos || ''}`.trim();
    const checks = [
      {
        sub: 'dni',
        tipo: 'DNI',
        fecha: p.fecha_validez as string | null,
        label: `DNI (${p.dni}) — ${fullName}`,
      },
      {
        sub: 'pasaporte',
        tipo: 'Pasaporte',
        fecha: p.pasaporte_validez as string | null,
        label: `Pasaporte${p.pasaporte_num ? ` (${p.pasaporte_num})` : ''} — ${fullName}`,
      },
      {
        sub: 'carnet',
        tipo: 'Carnet Conducir',
        fecha: p.carnet_validez as string | null,
        label: `Carnet de Conducir — ${fullName}`,
      },
    ];

    for (const c of checks) {
      const days = computeDaysDiff(c.fecha);
      if (days !== null) {
        items.push({
          key: `persona-${c.sub}:${pid}`,
          tipo: c.tipo,
          titulo: c.label,
          fecha_objetivo: String(c.fecha).slice(0, 10),
          dias_restantes: days,
          avisar_dias_antes: defaultAdvanceDays,
          persona_id: pid,
          persona_nombre: fullName,
          vehiculo_id: null,
          vehiculo_matricula: null,
          documento_id: null,
          recordatorio_id: null,
        });
      }
    }

    if (p.fecha_nacimiento) {
      const dobStr = String(p.fecha_nacimiento).slice(0, 10);
      const parts = dobStr.split('-').map(Number);
      if (parts.length === 3 && parts[0] > 1900) {
        let next = new Date(today.getFullYear(), parts[1] - 1, parts[2]);
        if (next < today) {
          next = new Date(today.getFullYear() + 1, parts[1] - 1, parts[2]);
        }
        const bDays = Math.round((next.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
        if (bDays >= 0 && bDays <= 45) {
          const pad = (n: number) => String(n).padStart(2, '0');
          birthdays.push({
            persona_id: pid,
            persona_nombre: fullName,
            parentesco: String(p.parentesco || ''),
            fecha: `${next.getFullYear()}-${pad(next.getMonth() + 1)}-${pad(next.getDate())}`,
            dias_restantes: bDays,
            cumple_anios: next.getFullYear() - parts[0],
          });
        }
      }
    }
  }

  const vehiculos = db
    .prepare(`
      SELECT v.id, v.persona_id, v.matricula, v.marca, v.modelo, v.fecha_itv, v.fecha_seguro, v.seguro_compania, v.estado,
             p.nombre || ' ' || p.apellidos AS persona_nombre
      FROM vehiculos v
      LEFT JOIN personas p ON p.id = v.persona_id
      WHERE v.estado != 'Vendido'
    `)
    .all() as Array<Record<string, unknown>>;

  for (const v of vehiculos) {
    const vid = Number(v.id);
    const pid = v.persona_id !== null ? Number(v.persona_id) : null;
    const vehDesc = `${v.matricula} (${v.marca} ${v.modelo})`.trim();

    const itvDays = computeDaysDiff(v.fecha_itv as string | null);
    if (itvDays !== null) {
      items.push({
        key: `vehiculo-itv:${vid}`,
        tipo: 'ITV',
        titulo: `ITV — ${vehDesc}`,
        fecha_objetivo: String(v.fecha_itv).slice(0, 10),
        dias_restantes: itvDays,
        avisar_dias_antes: defaultAdvanceDays,
        persona_id: pid,
        persona_nombre: (v.persona_nombre as string | null) || null,
        vehiculo_id: vid,
        vehiculo_matricula: String(v.matricula),
        documento_id: null,
        recordatorio_id: null,
      });
    }

    const segDays = computeDaysDiff(v.fecha_seguro as string | null);
    if (segDays !== null) {
      items.push({
        key: `vehiculo-seguro:${vid}`,
        tipo: 'Seguro Vehículo',
        titulo: `Seguro${v.seguro_compania ? ` (${v.seguro_compania})` : ''} — ${vehDesc}`,
        fecha_objetivo: String(v.fecha_seguro).slice(0, 10),
        dias_restantes: segDays,
        avisar_dias_antes: defaultAdvanceDays,
        persona_id: pid,
        persona_nombre: (v.persona_nombre as string | null) || null,
        vehiculo_id: vid,
        vehiculo_matricula: String(v.matricula),
        documento_id: null,
        recordatorio_id: null,
      });
    }
  }

  const docs = db
    .prepare(`
      SELECT d.id, d.persona_id, d.vehiculo_id, d.titulo, d.tipo, d.fecha_caducidad,
             p.nombre || ' ' || p.apellidos AS persona_nombre,
             v.matricula AS vehiculo_matricula
      FROM documentos d
      LEFT JOIN personas p ON p.id = d.persona_id
      LEFT JOIN vehiculos v ON v.id = d.vehiculo_id
      WHERE d.fecha_caducidad IS NOT NULL AND TRIM(d.fecha_caducidad) != ''
    `)
    .all() as Array<Record<string, unknown>>;

  for (const d of docs) {
    const did = Number(d.id);
    const docDays = computeDaysDiff(d.fecha_caducidad as string | null);
    if (docDays !== null) {
      const owner = (d.persona_nombre as string) || (d.vehiculo_matricula as string) || '';
      items.push({
        key: `documento:${did}`,
        tipo: `Documento (${d.tipo})`,
        titulo: `${d.titulo}${owner ? ` — ${owner}` : ''}`,
        fecha_objetivo: String(d.fecha_caducidad).slice(0, 10),
        dias_restantes: docDays,
        avisar_dias_antes: defaultAdvanceDays,
        persona_id: d.persona_id !== null ? Number(d.persona_id) : null,
        persona_nombre: (d.persona_nombre as string | null) || null,
        vehiculo_id: d.vehiculo_id !== null ? Number(d.vehiculo_id) : null,
        vehiculo_matricula: (d.vehiculo_matricula as string | null) || null,
        documento_id: did,
        recordatorio_id: null,
      });
    }
  }

  const recs = db
    .prepare(`
      SELECT r.*, p.nombre || ' ' || p.apellidos AS persona_nombre, v.matricula AS vehiculo_matricula
      FROM recordatorios r
      LEFT JOIN personas p ON p.id = r.persona_id
      LEFT JOIN vehiculos v ON v.id = r.vehiculo_id
      WHERE r.completado = 0
    `)
    .all() as Array<Record<string, unknown>>;

  for (const r of recs) {
    const rid = Number(r.id);
    const recDays = computeDaysDiff(r.fecha_vencimiento as string | null);
    if (recDays !== null) {
      items.push({
        key: `recordatorio:${rid}`,
        tipo: `Recordatorio · ${r.categoria}`,
        titulo: String(r.titulo),
        fecha_objetivo: String(r.fecha_vencimiento).slice(0, 10),
        dias_restantes: recDays,
        avisar_dias_antes: Math.max(1, Number(r.avisar_dias_antes ?? defaultAdvanceDays)),
        persona_id: r.persona_id !== null ? Number(r.persona_id) : null,
        persona_nombre: (r.persona_nombre as string | null) || null,
        vehiculo_id: r.vehiculo_id !== null ? Number(r.vehiculo_id) : null,
        vehiculo_matricula: (r.vehiculo_matricula as string | null) || null,
        documento_id: null,
        recordatorio_id: rid,
      });
    }
  }

  items.sort((a, b) => a.dias_restantes - b.dias_restantes);
  birthdays.sort((a, b) => a.dias_restantes - b.dias_restantes);

  let expired = 0;
  let urgent7 = 0;
  let soon30 = 0;
  for (const it of items) {
    if (it.dias_restantes < 0) expired++;
    else if (it.dias_restantes <= 7) urgent7++;
    else if (it.dias_restantes <= 30) soon30++;
  }

  return {
    items,
    birthdays,
    counts: {
      expired,
      urgent7,
      soon30,
      totalUrgent: expired + urgent7,
    },
  };
}

export function getSmtpSettingsRow(db: DatabaseSync): Record<string, unknown> {
  let row = db.prepare('SELECT * FROM smtp_config WHERE id = 1').get() as Record<string, unknown> | undefined;
  if (!row) {
    db.prepare(
      "INSERT OR IGNORE INTO smtp_config (id, enabled, port, encryption, from_name, days_before, send_on_expiry_day) VALUES (1, 0, 587, 'tls', 'MDF — Archivo Familiar', 7, 1)"
    ).run();
    row = db.prepare('SELECT * FROM smtp_config WHERE id = 1').get() as Record<string, unknown>;
  }
  return row;
}

export async function dispatchDueReminders(db: DatabaseSync, dataDir: string, force = false) {
  const cfg = getSmtpSettingsRow(db);
  const enabled = Number(cfg.enabled || 0) === 1;
  if (!force && !enabled) {
    return { ok: true, skipped: true, reason: 'SMTP desactivado', sentCount: 0, itemsSent: [] };
  }

  const daysBefore = Math.max(1, Math.min(90, Number(cfg.days_before ?? 7)));
  const sendOnDueDay = Number(cfg.send_on_expiry_day ?? 1) === 1;
  const recipients = String(cfg.recipients || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  if (!cfg.host || !cfg.from_email || recipients.length === 0) {
    const msg = 'Configuración SMTP incompleta (servidor, remitente o destinatarios vacíos).';
    if (force) throw new Error(msg);
    return { ok: false, reason: msg, sentCount: 0, itemsSent: [] };
  }

  const data = collectFamilyExpirations(db, daysBefore);
  const toNotify: Array<ExpirationItem & { milestone: string }> = [];
  const checkStmt = db.prepare(
    'SELECT id FROM notificaciones_enviadas WHERE item_key = ? AND target_date = ? AND milestone = ? LIMIT 1'
  );

  for (const item of data.items) {
    const days = item.dias_restantes;
    const windowDays = Math.max(1, item.avisar_dias_antes || daysBefore);
    let milestone: string | null = null;

    if (days === 0 && sendOnDueDay) {
      milestone = 'due_day';
    } else if (days >= 0 && days <= windowDays) {
      milestone = 'advance';
    } else if (force && days < 0 && days >= -30) {
      milestone = 'expired_recent';
    }

    if (!milestone) continue;
    if (!force && checkStmt.get(item.key, item.fecha_objetivo, milestone)) {
      continue;
    }
    toNotify.push({ ...item, milestone });
  }

  if (toNotify.length === 0) {
    db.prepare(
      "UPDATE smtp_config SET last_run_at = datetime('now'), last_status = ?, last_message = ? WHERE id = 1"
    ).run('ok', 'Comprobado: no hay vencimientos pendientes de notificar.');
    return { ok: true, checked: data.items.length, sentCount: 0, itemsSent: [] };
  }

  const textLines = [
    'MDF — Archivo Familiar: Recordatorio de próximos vencimientos',
    '==============================================================',
    '',
  ];
  const htmlRows = toNotify
    .map((it) => {
      const d = it.dias_restantes;
      const statusTxt =
        d < 0 ? `Caducado hace ${Math.abs(d)} días` : d === 0 ? 'CADUCA HOY' : `Caduca en ${d} días`;
      textLines.push(`• [${it.tipo}] ${it.titulo} — Fecha: ${it.fecha_objetivo} (${statusTxt})`);
      const badgeColor = d <= 0 ? '#dc2626' : '#d97706';
      return `<tr><td style="padding:10px 12px;border-bottom:1px solid #27272a;color:#f4f4f5;font-size:13px;"><strong>${escapeHtml(it.titulo)}</strong><br><span style="color:#a1a1aa;font-size:12px;">${escapeHtml(it.tipo)}</span></td><td style="padding:10px 12px;border-bottom:1px solid #27272a;color:#e4e4d7;font-family:monospace;font-size:13px;white-space:nowrap;">${escapeHtml(it.fecha_objetivo)}</td><td style="padding:10px 12px;border-bottom:1px solid #27272a;font-size:12px;font-weight:600;color:${badgeColor};white-space:nowrap;">${escapeHtml(statusTxt)}</td></tr>`;
    })
    .join('');

  textLines.push('', 'Accede a MDF para revisar o renovar los documentos correspondientes.');

  const htmlBody = `<!DOCTYPE html><html><body style="margin:0;padding:24px;background:#09090B;font-family:Arial,sans-serif;color:#f4f4f5;"><div style="max-width:640px;margin:0 auto;background:#121216;border:1px solid #27272a;border-radius:12px;overflow:hidden;"><div style="background:#dc2626;padding:18px 24px;"><h1 style="margin:0;color:#ffffff;font-size:18px;">MDF — Recordatorios Familiares</h1></div><div style="padding:20px 24px;"><p style="margin:0 0 16px;color:#d4d4d8;font-size:14px;">Tienes <strong>${toNotify.length}</strong> aviso(s) próximo(s) a vencer o que requieren atención:</p><table style="width:100%;border-collapse:collapse;background:#09090B;border:1px solid #27272a;border-radius:8px;"><thead><tr style="background:#18181b;text-align:left;"><th style="padding:10px 12px;color:#a1a1aa;font-size:12px;">Concepto</th><th style="padding:10px 12px;color:#a1a1aa;font-size:12px;">Fecha</th><th style="padding:10px 12px;color:#a1a1aa;font-size:12px;">Estado</th></tr></thead><tbody>${htmlRows}</tbody></table><p style="margin:18px 0 0;color:#71717a;font-size:12px;">Mensaje automático generado por tu servidor MDF.</p></div></div></body></html>`;

  try {
    await sendSmtpEmail(
      {
        host: String(cfg.host),
        port: Number(cfg.port || 587),
        encryption: (String(cfg.encryption || 'tls') as 'tls' | 'ssl' | 'none') || 'tls',
        username: String(cfg.username || ''),
        password: decryptSmtpSecret(cfg.password_enc as string | null, dataDir),
        from_email: String(cfg.from_email),
        from_name: String(cfg.from_name || 'MDF — Archivo Familiar'),
      },
      recipients,
      `MDF Aviso: ${toNotify.length} vencimiento(s) próximo(s)`,
      textLines.join('\n'),
      htmlBody
    );

    const ins = db.prepare(
      'INSERT OR IGNORE INTO notificaciones_enviadas (item_key, target_date, milestone) VALUES (?, ?, ?)'
    );
    for (const it of toNotify) {
      ins.run(it.key, it.fecha_objetivo, it.milestone);
    }

    db.prepare(
      "UPDATE smtp_config SET last_run_at = datetime('now'), last_status = ?, last_message = ? WHERE id = 1"
    ).run('ok', `Enviado correo con ${toNotify.length} recordatorio(s).`);

    return {
      ok: true,
      checked: data.items.length,
      sentCount: toNotify.length,
      itemsSent: toNotify,
    };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Error SMTP';
    db.prepare(
      "UPDATE smtp_config SET last_run_at = datetime('now'), last_status = ?, last_message = ? WHERE id = 1"
    ).run('error', msg.slice(0, 500));
    throw err;
  }
}
