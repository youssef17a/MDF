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

function isValidEmailAddress(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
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
  persona_email: string | null;
  vehiculo_id: number | null;
  vehiculo_matricula: string | null;
  documento_id: number | null;
  recordatorio_id: number | null;
  silenciado?: boolean;
  motivo_silencio?: string;
}

export interface BirthdayItem {
  persona_id: number;
  persona_nombre: string;
  persona_email: string | null;
  parentesco: string;
  fecha: string;
  dias_restantes: number;
  cumple_anios: number;
}

export function collectFamilyExpirations(db: DatabaseSync, defaultAdvanceDays = 7) {
  const items: ExpirationItem[] = [];
  const silenced: ExpirationItem[] = [];
  const birthdays: BirthdayItem[] = [];

  const silencedMap = new Map<string, string>();
  try {
    const silRows = db
      .prepare('SELECT item_key, target_date, motivo FROM avisos_silenciados')
      .all() as Array<{ item_key: string; target_date: string; motivo: string | null }>;
    for (const s of silRows) {
      silencedMap.set(`${s.item_key}::${String(s.target_date).slice(0, 10)}`, String(s.motivo || ''));
    }
  } catch {
    // ignore if table not yet migrated
  }

  const pushItem = (item: ExpirationItem, docSilenced = false) => {
    const mapKey = `${item.key}::${item.fecha_objetivo}`;
    const hasMap = silencedMap.has(mapKey);
    if (docSilenced || hasMap) {
      silenced.push({
        ...item,
        silenciado: true,
        motivo_silencio: silencedMap.get(mapKey) || 'Ya renovado / Enterado',
      });
    } else {
      items.push({ ...item, silenciado: false });
    }
  };

  const personas = db
    .prepare(
      'SELECT id, nombre, apellidos, parentesco, dni, email, fecha_nacimiento, fecha_validez, pasaporte_num, pasaporte_validez, carnet_validez FROM personas ORDER BY apellidos ASC, nombre ASC'
    )
    .all() as Array<Record<string, unknown>>;

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  for (const p of personas) {
    const pid = Number(p.id);
    const fullName = `${p.nombre || ''} ${p.apellidos || ''}`.trim();
    const pEmail = String(p.email || '').trim() || null;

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
        pushItem({
          key: `persona-${c.sub}:${pid}`,
          tipo: c.tipo,
          titulo: c.label,
          fecha_objetivo: String(c.fecha).slice(0, 10),
          dias_restantes: days,
          avisar_dias_antes: defaultAdvanceDays,
          persona_id: pid,
          persona_nombre: fullName,
          persona_email: pEmail,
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
            persona_email: pEmail,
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
             p.nombre || ' ' || p.apellidos AS persona_nombre,
             p.email AS persona_email
      FROM vehiculos v
      LEFT JOIN personas p ON p.id = v.persona_id
      WHERE v.estado != 'Vendido'
    `)
    .all() as Array<Record<string, unknown>>;

  for (const v of vehiculos) {
    const vid = Number(v.id);
    const pid = v.persona_id !== null ? Number(v.persona_id) : null;
    const pEmail = String(v.persona_email || '').trim() || null;
    const vehDesc = `${v.matricula} (${v.marca} ${v.modelo})`.trim();

    const itvDays = computeDaysDiff(v.fecha_itv as string | null);
    if (itvDays !== null) {
      pushItem({
        key: `vehiculo-itv:${vid}`,
        tipo: 'ITV',
        titulo: `ITV — ${vehDesc}`,
        fecha_objetivo: String(v.fecha_itv).slice(0, 10),
        dias_restantes: itvDays,
        avisar_dias_antes: defaultAdvanceDays,
        persona_id: pid,
        persona_nombre: (v.persona_nombre as string | null) || null,
        persona_email: pEmail,
        vehiculo_id: vid,
        vehiculo_matricula: String(v.matricula),
        documento_id: null,
        recordatorio_id: null,
      });
    }

    const segDays = computeDaysDiff(v.fecha_seguro as string | null);
    if (segDays !== null) {
      pushItem({
        key: `vehiculo-seguro:${vid}`,
        tipo: 'Seguro Vehículo',
        titulo: `Seguro${v.seguro_compania ? ` (${v.seguro_compania})` : ''} — ${vehDesc}`,
        fecha_objetivo: String(v.fecha_seguro).slice(0, 10),
        dias_restantes: segDays,
        avisar_dias_antes: defaultAdvanceDays,
        persona_id: pid,
        persona_nombre: (v.persona_nombre as string | null) || null,
        persona_email: pEmail,
        vehiculo_id: vid,
        vehiculo_matricula: String(v.matricula),
        documento_id: null,
        recordatorio_id: null,
      });
    }
  }

  const docs = db
    .prepare(`
      SELECT d.id,
             COALESCE(d.persona_id, v.persona_id) AS resolved_persona_id,
             d.vehiculo_id, d.titulo, d.tipo, d.fecha_caducidad, d.aviso_silenciado,
             COALESCE(p.nombre || ' ' || p.apellidos, vp.nombre || ' ' || vp.apellidos) AS persona_nombre,
             COALESCE(NULLIF(TRIM(p.email), ''), NULLIF(TRIM(vp.email), '')) AS persona_email,
             v.matricula AS vehiculo_matricula
      FROM documentos d
      LEFT JOIN personas p ON p.id = d.persona_id
      LEFT JOIN vehiculos v ON v.id = d.vehiculo_id
      LEFT JOIN personas vp ON vp.id = v.persona_id
      WHERE d.fecha_caducidad IS NOT NULL AND TRIM(d.fecha_caducidad) != ''
    `)
    .all() as Array<Record<string, unknown>>;

  for (const d of docs) {
    const did = Number(d.id);
    const docDays = computeDaysDiff(d.fecha_caducidad as string | null);
    if (docDays !== null) {
      const owner = (d.persona_nombre as string) || (d.vehiculo_matricula as string) || '';
      pushItem(
        {
          key: `documento:${did}`,
          tipo: `Documento (${d.tipo})`,
          titulo: `${d.titulo}${owner ? ` — ${owner}` : ''}`,
          fecha_objetivo: String(d.fecha_caducidad).slice(0, 10),
          dias_restantes: docDays,
          avisar_dias_antes: defaultAdvanceDays,
          persona_id: d.resolved_persona_id !== null ? Number(d.resolved_persona_id) : null,
          persona_nombre: (d.persona_nombre as string | null) || null,
          persona_email: String(d.persona_email || '').trim() || null,
          vehiculo_id: d.vehiculo_id !== null ? Number(d.vehiculo_id) : null,
          vehiculo_matricula: (d.vehiculo_matricula as string | null) || null,
          documento_id: did,
          recordatorio_id: null,
        },
        Number(d.aviso_silenciado || 0) === 1
      );
    }
  }

  const recs = db
    .prepare(`
      SELECT r.*,
             COALESCE(r.persona_id, v.persona_id) AS resolved_persona_id,
             COALESCE(p.nombre || ' ' || p.apellidos, vp.nombre || ' ' || vp.apellidos) AS persona_nombre,
             COALESCE(NULLIF(TRIM(p.email), ''), NULLIF(TRIM(vp.email), '')) AS persona_email,
             v.matricula AS vehiculo_matricula
      FROM recordatorios r
      LEFT JOIN personas p ON p.id = r.persona_id
      LEFT JOIN vehiculos v ON v.id = r.vehiculo_id
      LEFT JOIN personas vp ON vp.id = v.persona_id
      WHERE r.completado = 0
    `)
    .all() as Array<Record<string, unknown>>;

  for (const r of recs) {
    const rid = Number(r.id);
    const recDays = computeDaysDiff(r.fecha_vencimiento as string | null);
    if (recDays !== null) {
      pushItem({
        key: `recordatorio:${rid}`,
        tipo: `Recordatorio · ${r.categoria}`,
        titulo: String(r.titulo),
        fecha_objetivo: String(r.fecha_vencimiento).slice(0, 10),
        dias_restantes: recDays,
        avisar_dias_antes: Math.max(1, Number(r.avisar_dias_antes ?? defaultAdvanceDays)),
        persona_id: r.resolved_persona_id !== null ? Number(r.resolved_persona_id) : null,
        persona_nombre: (r.persona_nombre as string | null) || null,
        persona_email: String(r.persona_email || '').trim() || null,
        vehiculo_id: r.vehiculo_id !== null ? Number(r.vehiculo_id) : null,
        vehiculo_matricula: (r.vehiculo_matricula as string | null) || null,
        documento_id: null,
        recordatorio_id: rid,
      });
    }
  }

  items.sort((a, b) => a.dias_restantes - b.dias_restantes);
  silenced.sort((a, b) => a.dias_restantes - b.dias_restantes);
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
    silenced,
    birthdays,
    counts: {
      expired,
      urgent7,
      soon30,
      totalUrgent: expired + urgent7,
      silenced: silenced.length,
    },
  };
}

export function getSmtpSettingsRow(db: DatabaseSync): Record<string, unknown> {
  let row = db.prepare('SELECT * FROM smtp_config WHERE id = 1').get() as Record<string, unknown> | undefined;
  if (!row) {
    db.prepare(
      "INSERT OR IGNORE INTO smtp_config (id, enabled, port, encryption, from_name, days_before, send_on_expiry_day, notify_affected_person, notify_birthdays) VALUES (1, 0, 587, 'tls', 'MDF — Archivo Familiar', 7, 1, 1, 1)"
    ).run();
    row = db.prepare('SELECT * FROM smtp_config WHERE id = 1').get() as Record<string, unknown>;
  }
  return row;
}

function buildExpirationsEmailContent(
  items: ExpirationItem[],
  birthdays: BirthdayItem[],
  headline: string,
  intro: string
): { textBody: string; htmlBody: string } {
  const textLines = [
    `MDF — Archivo Familiar: ${headline}`,
    '==============================================================',
    '',
    intro,
    '',
  ];

  const htmlRows = items
    .map((it) => {
      const d = it.dias_restantes;
      const statusTxt =
        d < 0 ? `Caducado hace ${Math.abs(d)} días` : d === 0 ? 'CADUCA HOY' : `Caduca en ${d} días`;
      textLines.push(`• [${it.tipo}] ${it.titulo} — Fecha: ${it.fecha_objetivo} (${statusTxt})`);
      const badgeColor = d <= 0 ? '#dc2626' : '#d97706';
      return `<tr><td style="padding:10px 12px;border-bottom:1px solid #27272a;color:#f4f4f5;font-size:13px;"><strong>${escapeHtml(it.titulo)}</strong><br><span style="color:#a1a1aa;font-size:12px;">${escapeHtml(it.tipo)}</span></td><td style="padding:10px 12px;border-bottom:1px solid #27272a;color:#e4e4d7;font-family:monospace;font-size:13px;white-space:nowrap;">${escapeHtml(it.fecha_objetivo)}</td><td style="padding:10px 12px;border-bottom:1px solid #27272a;font-size:12px;font-weight:600;color:${badgeColor};white-space:nowrap;">${escapeHtml(statusTxt)}</td></tr>`;
    })
    .join('');

  let bdayHtml = '';
  if (birthdays.length > 0) {
    textLines.push('', 'Próximos cumpleaños familiares:');
    const bRows = birthdays
      .map((b) => {
        const bStatus = b.dias_restantes === 0 ? '¡ES HOY!' : `En ${b.dias_restantes} días`;
        const par = b.parentesco ? ` (${b.parentesco})` : '';
        textLines.push(
          `• Cumpleaños de ${b.persona_nombre}${par} — ${b.fecha} (cumple ${b.cumple_anios} años, ${bStatus})`
        );
        return `<tr><td style="padding:10px 12px;border-bottom:1px solid #27272a;color:#f4f4f5;font-size:13px;"><strong>${escapeHtml(b.persona_nombre)}</strong>${escapeHtml(par)}<br><span style="color:#a1a1aa;font-size:12px;">Cumple ${b.cumple_anios} años</span></td><td style="padding:10px 12px;border-bottom:1px solid #27272a;color:#e4e4d7;font-family:monospace;font-size:13px;white-space:nowrap;">${escapeHtml(b.fecha)}</td><td style="padding:10px 12px;border-bottom:1px solid #27272a;font-size:12px;font-weight:600;color:#10b981;white-space:nowrap;">${escapeHtml(bStatus)}</td></tr>`;
      })
      .join('');
    bdayHtml = `<h2 style="margin:20px 0 10px;color:#34d399;font-size:15px;">Próximos cumpleaños familiares</h2><table style="width:100%;border-collapse:collapse;background:#09090B;border:1px solid #27272a;border-radius:8px;"><thead><tr style="background:#18181b;text-align:left;"><th style="padding:10px 12px;color:#a1a1aa;font-size:12px;">Familiar</th><th style="padding:10px 12px;color:#a1a1aa;font-size:12px;">Fecha</th><th style="padding:10px 12px;color:#a1a1aa;font-size:12px;">Aviso</th></tr></thead><tbody>${bRows}</tbody></table>`;
  }

  textLines.push('', 'Accede a MDF para revisar o renovar los registros correspondientes.');

  const expTableHtml =
    items.length > 0
      ? `<table style="width:100%;border-collapse:collapse;background:#09090B;border:1px solid #27272a;border-radius:8px;"><thead><tr style="background:#18181b;text-align:left;"><th style="padding:10px 12px;color:#a1a1aa;font-size:12px;">Concepto</th><th style="padding:10px 12px;color:#a1a1aa;font-size:12px;">Fecha</th><th style="padding:10px 12px;color:#a1a1aa;font-size:12px;">Estado</th></tr></thead><tbody>${htmlRows}</tbody></table>`
      : '';

  const htmlBody = `<!DOCTYPE html><html><body style="margin:0;padding:24px;background:#09090B;font-family:Arial,sans-serif;color:#f4f4f5;"><div style="max-width:640px;margin:0 auto;background:#121216;border:1px solid #27272a;border-radius:12px;overflow:hidden;"><div style="background:#dc2626;padding:18px 24px;"><h1 style="margin:0;color:#ffffff;font-size:18px;">${escapeHtml(headline)}</h1></div><div style="padding:20px 24px;"><p style="margin:0 0 16px;color:#d4d4d8;font-size:14px;">${escapeHtml(intro)}</p>${expTableHtml}${bdayHtml}<p style="margin:18px 0 0;color:#71717a;font-size:12px;">Mensaje automático generado por tu servidor MDF — Archivo Familiar.</p></div></div></body></html>`;

  return { textBody: textLines.join('\n'), htmlBody };
}

export async function dispatchDueReminders(db: DatabaseSync, dataDir: string, force = false) {
  const cfg = getSmtpSettingsRow(db);
  const enabled = Number(cfg.enabled || 0) === 1;
  if (!force && !enabled) {
    return { ok: true, skipped: true, reason: 'SMTP desactivado', sentCount: 0, itemsSent: [] };
  }

  const daysBefore = Math.max(1, Math.min(90, Number(cfg.days_before ?? 7)));
  const sendOnDueDay = cfg.send_on_expiry_day === undefined || Number(cfg.send_on_expiry_day) === 1;
  const notifyAffectedPerson =
    cfg.notify_affected_person === undefined || Number(cfg.notify_affected_person) === 1;
  const notifyBirthdays = cfg.notify_birthdays === undefined || Number(cfg.notify_birthdays) === 1;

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
  const birthdaysToNotify: Array<BirthdayItem & { key: string; milestone: string }> = [];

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

  if (notifyBirthdays) {
    for (const b of data.birthdays) {
      let milestone: string | null = null;
      if (b.dias_restantes === 0 && sendOnDueDay) {
        milestone = 'due_day';
      } else if (b.dias_restantes >= 0 && b.dias_restantes <= daysBefore) {
        milestone = 'advance';
      }
      if (!milestone) continue;
      const bKey = `cumpleanos:${b.persona_id}`;
      if (!force && checkStmt.get(bKey, b.fecha, milestone)) {
        continue;
      }
      birthdaysToNotify.push({ ...b, key: bKey, milestone });
    }
  }

  const totalEvents = toNotify.length + birthdaysToNotify.length;
  if (totalEvents === 0) {
    db.prepare(
      "UPDATE smtp_config SET last_run_at = datetime('now'), last_status = ?, last_message = ? WHERE id = 1"
    ).run('ok', 'Comprobado: no hay vencimientos ni cumpleaños pendientes de notificar.');
    return {
      ok: true,
      checked: data.items.length,
      sentCount: 0,
      itemsSent: [],
      birthdaysSent: [],
      personalEmailsSent: [],
    };
  }

  const smtpPayload = {
    host: String(cfg.host),
    port: Number(cfg.port || 587),
    encryption: (String(cfg.encryption || 'tls') as 'tls' | 'ssl' | 'none') || 'tls',
    username: String(cfg.username || ''),
    password: decryptSmtpSecret(cfg.password_enc as string | null, dataDir),
    from_email: String(cfg.from_email),
    from_name: String(cfg.from_name || 'MDF — Archivo Familiar'),
  };

  const personalEmailsSent: Array<{ email: string; nombre: string; count: number }> = [];

  try {
    // 1. Resumen general completo a Destinatarios de alertas
    const subjectParts: string[] = [];
    if (toNotify.length > 0) subjectParts.push(`${toNotify.length} vencimiento(s)`);
    if (birthdaysToNotify.length > 0) subjectParts.push(`${birthdaysToNotify.length} cumpleaños`);
    const subject = `MDF Aviso: ${subjectParts.join(' y ')} próximo(s)`;
    const intro = `Resumen familiar MDF con ${toNotify.length} vencimiento(s) y ${birthdaysToNotify.length} cumpleaños próximo(s):`;
    const { textBody, htmlBody } = buildExpirationsEmailContent(
      toNotify,
      birthdaysToNotify,
      'MDF — Recordatorios Familiares',
      intro
    );

    await sendSmtpEmail(smtpPayload, recipients, subject, textBody, htmlBody);

    // 2. Aviso individual privado a cada persona afectada que tenga correo propio
    if (notifyAffectedPerson && toNotify.length > 0) {
      const generalLower = new Set(recipients.map((r) => r.trim().toLowerCase()));
      const grouped = new Map<
        string,
        { email: string; nombre: string; items: Array<ExpirationItem & { milestone: string }> }
      >();

      for (const it of toNotify) {
        const email = String(it.persona_email || '').trim();
        if (!email || !isValidEmailAddress(email)) continue;
        const emailLower = email.toLowerCase();
        if (generalLower.has(emailLower)) {
          continue; // Ya incluido en el resumen general enviado a su dirección
        }
        const entry = grouped.get(emailLower) || {
          email,
          nombre: it.persona_nombre || 'Familiar',
          items: [],
        };
        entry.items.push(it);
        grouped.set(emailLower, entry);
      }

      for (const group of grouped.values()) {
        const pCount = group.items.length;
        const pSubject = `MDF Aviso personal (${group.nombre}): ${pCount} documento(s) o trámite(s) por caducar`;
        const pIntro = `Hola ${group.nombre}, te recordamos que tienes ${pCount} elemento(s) próximo(s) a caducar en tu ficha de MDF:`;
        const { textBody: pText, htmlBody: pHtml } = buildExpirationsEmailContent(
          group.items,
          [],
          'MDF — Aviso Personal',
          pIntro
        );
        await sendSmtpEmail(smtpPayload, [group.email], pSubject, pText, pHtml);
        personalEmailsSent.push({ email: group.email, nombre: group.nombre, count: pCount });
      }
    }

    // 3. Registrar notificaciones enviadas
    const ins = db.prepare(
      'INSERT OR IGNORE INTO notificaciones_enviadas (item_key, target_date, milestone) VALUES (?, ?, ?)'
    );
    for (const it of toNotify) {
      ins.run(it.key, it.fecha_objetivo, it.milestone);
    }
    for (const b of birthdaysToNotify) {
      ins.run(b.key, b.fecha, b.milestone);
    }

    const summaryMsg = `Enviado a ${recipients.length} destinatario(s) generales (${toNotify.length} vencimientos, ${birthdaysToNotify.length} cumpleaños)${
      personalEmailsSent.length > 0 ? ` + ${personalEmailsSent.length} aviso(s) personal(es)` : ''
    }.`;

    db.prepare(
      "UPDATE smtp_config SET last_run_at = datetime('now'), last_status = ?, last_message = ? WHERE id = 1"
    ).run('ok', summaryMsg);

    return {
      ok: true,
      checked: data.items.length,
      sentCount: totalEvents,
      itemsSent: toNotify,
      birthdaysSent: birthdaysToNotify,
      personalEmailsSent,
      generalRecipients: recipients,
    };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Error SMTP';
    db.prepare(
      "UPDATE smtp_config SET last_run_at = datetime('now'), last_status = ?, last_message = ? WHERE id = 1"
    ).run('error', msg.slice(0, 500));
    throw err;
  }
}

export async function sendPersonProfileEmail(
  db: DatabaseSync,
  dataDir: string,
  personaId: number,
  options: {
    toEmails: string[];
    includePersonal?: boolean;
    includeExpirations?: boolean;
    includeMedical?: boolean;
    includeVehicles?: boolean;
    customMessage?: string;
  }
) {
  const persona = db.prepare('SELECT * FROM personas WHERE id = ?').get(personaId) as
    | Record<string, unknown>
    | undefined;
  if (!persona) {
    throw new Error('Persona no encontrada.');
  }

  const cfg = getSmtpSettingsRow(db);
  if (!cfg.host || !cfg.from_email) {
    throw new Error(
      'El correo SMTP aún no está configurado. Pide a un administrador que configure el servidor en Administración -> Correo SMTP.'
    );
  }

  const recipients = options.toEmails.map((s) => s.trim()).filter(isValidEmailAddress);
  if (recipients.length === 0) {
    throw new Error('Debes indicar al menos un correo electrónico destinatario válido.');
  }

  const includePersonal = options.includePersonal !== false;
  const includeExpirations = options.includeExpirations !== false;
  const includeMedical = options.includeMedical !== false;
  const includeVehicles = options.includeVehicles !== false;

  const docs = db
    .prepare(
      'SELECT id, titulo, tipo, fecha_documento, fecha_caducidad, aviso_silenciado FROM documentos WHERE persona_id = ? ORDER BY es_principal_dni DESC, id DESC'
    )
    .all(personaId) as Array<Record<string, unknown>>;

  const vehiculos = db
    .prepare(
      'SELECT matricula, marca, modelo, anio, bastidor, fecha_itv, fecha_seguro, seguro_compania, num_poliza, estado FROM vehiculos WHERE persona_id = ? ORDER BY id DESC'
    )
    .all(personaId) as Array<Record<string, unknown>>;

  const fullName = `${persona.nombre || ''} ${persona.apellidos || ''}`.trim();
  const textLines: string[] = [
    `MDF — Archivo Familiar: Ficha de ${fullName}`,
    '==============================================================',
    '',
  ];
  const htmlSections: string[] = [];

  if (options.customMessage?.trim()) {
    textLines.push(options.customMessage.trim(), '');
    htmlSections.push(
      `<div style="margin-bottom:16px;padding:12px 14px;border-radius:8px;background:#18181b;border-left:3px solid #dc2626;color:#e4e4d7;font-size:13px;">${escapeHtml(
        options.customMessage.trim()
      )}</div>`
    );
  }

  const fmtDateStatus = (dateStr: unknown): string => {
    const raw = String(dateStr || '').trim();
    if (!raw) return 'Sin fecha';
    const diff = computeDaysDiff(raw);
    if (diff === null) return raw;
    if (diff < 0) return `${raw} (Caducado hace ${Math.abs(diff)}d)`;
    if (diff === 0) return `${raw} (Caduca hoy)`;
    if (diff <= 30) return `${raw} (en ${diff}d)`;
    return raw;
  };

  const renderSection = (title: string, rows: Array<[string, string]>) => {
    textLines.push(title.toUpperCase());
    const trs = rows
      .map(([k, v]) => {
        textLines.push(`• ${k}: ${v}`);
        return `<tr><td style="padding:8px 12px;border-bottom:1px solid #27272a;color:#a1a1aa;font-size:12px;width:40%;">${escapeHtml(
          k
        )}</td><td style="padding:8px 12px;border-bottom:1px solid #27272a;color:#f4f4f5;font-size:13px;">${escapeHtml(
          v
        )}</td></tr>`;
      })
      .join('');
    textLines.push('');
    htmlSections.push(
      `<h2 style="margin:18px 0 8px;color:#f87171;font-size:14px;">${escapeHtml(
        title
      )}</h2><table style="width:100%;border-collapse:collapse;background:#09090B;border:1px solid #27272a;"><tbody>${trs}</tbody></table>`
    );
  };

  if (includePersonal) {
    const dom = [persona.direccion, persona.codigo_postal, persona.ciudad].filter(Boolean).join(', ') || '—';
    renderSection('Datos personales y de contacto', [
      ['Nombre completo', fullName],
      ['Parentesco', String(persona.parentesco || '—')],
      ['DNI / NIE', String(persona.dni || '—')],
      ['Nº Soporte (IDES)', String(persona.num_soporte || '—')],
      ['Fecha de nacimiento', String(persona.fecha_nacimiento || '—')],
      ['Lugar de nacimiento', String(persona.lugar_nacimiento || '—')],
      ['Nacionalidad', String(persona.nacionalidad || '—')],
      ['Teléfono', String(persona.telefono || '—')],
      ['Correo electrónico', String(persona.email || '—')],
      ['Domicilio', dom],
      ...(persona.notas ? [['Notas', String(persona.notas)] as [string, string]] : []),
    ]);
  }

  if (includeExpirations) {
    const expRows: Array<[string, string]> = [
      ['Caducidad DNI', fmtDateStatus(persona.fecha_validez)],
      [
        `Pasaporte${persona.pasaporte_num ? ` (${persona.pasaporte_num})` : ''}`,
        fmtDateStatus(persona.pasaporte_validez),
      ],
      ['Caducidad Carnet Conducir', fmtDateStatus(persona.carnet_validez)],
    ];
    for (const d of docs) {
      const tag = `[${d.tipo}] ${d.titulo}`;
      const val = d.fecha_caducidad
        ? `${fmtDateStatus(d.fecha_caducidad)}${Number(d.aviso_silenciado || 0) === 1 ? ' [Silenciado]' : ''}`
        : d.fecha_documento
          ? `Emitido: ${d.fecha_documento}`
          : 'Archivado sin caducidad';
      expRows.push([tag, val]);
    }
    renderSection('Fechas de caducidad y documentos', expRows);
  }

  if (includeMedical) {
    renderSection('Salud y emergencias', [
      ['Nº Seguridad Social', String(persona.seguridad_social || '—')],
      ['Número TSI', String(persona.seguro_medico || '—')],
      ['Grupo sanguíneo', String(persona.grupo_sanguineo || '—')],
      ['Alergias / Avisos', String(persona.alergias || 'Ninguna registrada')],
    ]);
  }

  if (includeVehicles && vehiculos.length > 0) {
    const vehRows: Array<[string, string]> = vehiculos.map((v) => [
      `${v.matricula} (${v.marca} ${v.modelo})`,
      `Estado: ${v.estado} · ITV: ${fmtDateStatus(v.fecha_itv)} · Seguro: ${
        v.seguro_compania || 'Sin indicar'
      }${v.num_poliza ? ` (Pól. ${v.num_poliza})` : ''} · Cad. seguro: ${fmtDateStatus(v.fecha_seguro)}`,
    ]);
    renderSection('Vehículos asignados', vehRows);
  }

  const smtpPayload = {
    host: String(cfg.host),
    port: Number(cfg.port || 587),
    encryption: (String(cfg.encryption || 'tls') as 'tls' | 'ssl' | 'none') || 'tls',
    username: String(cfg.username || ''),
    password: decryptSmtpSecret(cfg.password_enc as string | null, dataDir),
    from_email: String(cfg.from_email),
    from_name: String(cfg.from_name || 'MDF — Archivo Familiar'),
  };

  const subject = `MDF — Ficha y fechas de ${fullName}`;
  const htmlBody = `<!DOCTYPE html><html><body style="margin:0;padding:24px;background:#09090B;font-family:Arial,sans-serif;color:#f4f4f5;"><div style="max-width:660px;margin:0 auto;background:#121216;border:1px solid #27272a;border-radius:12px;overflow:hidden;"><div style="background:#dc2626;padding:18px 24px;"><h1 style="margin:0;color:#ffffff;font-size:18px;">MDF — Ficha familiar de ${escapeHtml(
    fullName
  )}</h1></div><div style="padding:20px 24px;">${htmlSections.join(
    ''
  )}<p style="margin:20px 0 0;color:#71717a;font-size:12px;">Enviado desde MDF — Archivo Familiar.</p></div></div></body></html>`;

  await sendSmtpEmail(smtpPayload, recipients, subject, textLines.join('\n'), htmlBody);
  return { ok: true, sentTo: recipients };
}

