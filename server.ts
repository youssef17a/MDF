import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import dotenv from 'dotenv';
import express, { type NextFunction, type Request, type Response } from 'express';
import multer from 'multer';
import { createServer as createViteServer } from 'vite';
import {
  collectFamilyExpirations,
  decryptSmtpSecret,
  dispatchDueReminders,
  encryptSmtpSecret,
  getSmtpSettingsRow,
  sendPersonProfileEmail,
} from './server/reminders.ts';
import { sendSmtpEmail } from './server/smtpMailer.ts';

dotenv.config();

const PORT = Number(process.env.PORT || 3000);
const ROOT_DIR = process.cwd();
const DATA_DIR = path.resolve(ROOT_DIR, 'data');
const UPLOADS_DIR = path.resolve(ROOT_DIR, 'uploads');
const UBUNTU_KIT_DIR = path.resolve(ROOT_DIR, 'ubuntu-server-php');
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(UPLOADS_DIR, { recursive: true });

const db = new DatabaseSync(path.join(DATA_DIR, 'expediente.db'));
db.exec('PRAGMA foreign_keys = ON;');

db.exec(`
  CREATE TABLE IF NOT EXISTS usuarios (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE,
    nombre_completo TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    rol TEXT NOT NULL DEFAULT 'consulta',
    activo INTEGER NOT NULL DEFAULT 1,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS personas (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    nombre TEXT NOT NULL,
    apellidos TEXT NOT NULL,
    parentesco TEXT DEFAULT '',
    dni TEXT NOT NULL UNIQUE,
    num_soporte TEXT,
    fecha_nacimiento TEXT,
    fecha_validez TEXT,
    pasaporte_num TEXT DEFAULT '',
    pasaporte_validez TEXT,
    carnet_validez TEXT,
    seguridad_social TEXT DEFAULT '',
    seguro_medico TEXT DEFAULT '',
    grupo_sanguineo TEXT DEFAULT '',
    alergias TEXT DEFAULT '',
    lugar_nacimiento TEXT,
    nacionalidad TEXT,
    sexo TEXT,
    telefono TEXT,
    email TEXT,
    direccion TEXT,
    ciudad TEXT,
    codigo_postal TEXT,
    notas TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS vehiculos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    persona_id INTEGER,
    matricula TEXT NOT NULL UNIQUE,
    marca TEXT NOT NULL,
    modelo TEXT NOT NULL,
    anio INTEGER,
    color TEXT,
    bastidor TEXT,
    fecha_itv TEXT,
    fecha_seguro TEXT,
    seguro_compania TEXT,
    num_poliza TEXT DEFAULT '',
    estado TEXT NOT NULL DEFAULT 'Activo',
    notas TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY (persona_id) REFERENCES personas(id) ON DELETE SET NULL
  );

  CREATE TABLE IF NOT EXISTS documentos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    persona_id INTEGER,
    vehiculo_id INTEGER,
    titulo TEXT NOT NULL,
    tipo TEXT NOT NULL DEFAULT 'Otro',
    es_principal_dni INTEGER NOT NULL DEFAULT 0,
    archivo_url TEXT NOT NULL,
    nombre_archivo TEXT,
    mime_type TEXT,
    crop_x REAL NOT NULL DEFAULT 0,
    crop_y REAL NOT NULL DEFAULT 0,
    crop_w REAL NOT NULL DEFAULT 100,
    crop_h REAL NOT NULL DEFAULT 100,
    rotacion REAL NOT NULL DEFAULT 0,
    pagina_pdf INTEGER NOT NULL DEFAULT 1,
    preview_size TEXT NOT NULL DEFAULT 'md',
    fecha_documento TEXT,
    fecha_caducidad TEXT,
    aviso_silenciado INTEGER NOT NULL DEFAULT 0,
    notas TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY (persona_id) REFERENCES personas(id) ON DELETE CASCADE,
    FOREIGN KEY (vehiculo_id) REFERENCES vehiculos(id) ON DELETE SET NULL
  );

  CREATE TABLE IF NOT EXISTS multas (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    persona_id INTEGER NOT NULL,
    vehiculo_id INTEGER,
    numero_expediente TEXT NOT NULL,
    concepto TEXT NOT NULL,
    importe REAL NOT NULL DEFAULT 0,
    puntos INTEGER NOT NULL DEFAULT 0,
    fecha_infraccion TEXT NOT NULL,
    fecha_limite TEXT,
    lugar TEXT,
    estado TEXT NOT NULL DEFAULT 'Pendiente',
    archivo_url TEXT,
    nombre_archivo TEXT,
    mime_type TEXT,
    notas TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY (persona_id) REFERENCES personas(id) ON DELETE CASCADE,
    FOREIGN KEY (vehiculo_id) REFERENCES vehiculos(id) ON DELETE SET NULL
  );

  CREATE TABLE IF NOT EXISTS recordatorios (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    titulo TEXT NOT NULL,
    categoria TEXT NOT NULL DEFAULT 'Hogar',
    persona_id INTEGER,
    vehiculo_id INTEGER,
    fecha_vencimiento TEXT NOT NULL,
    avisar_dias_antes INTEGER NOT NULL DEFAULT 7,
    recurrente TEXT NOT NULL DEFAULT 'ninguno',
    completado INTEGER NOT NULL DEFAULT 0,
    notas TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY (persona_id) REFERENCES personas(id) ON DELETE SET NULL,
    FOREIGN KEY (vehiculo_id) REFERENCES vehiculos(id) ON DELETE SET NULL
  );
  CREATE INDEX IF NOT EXISTS idx_recordatorios_fecha ON recordatorios(completado, fecha_vencimiento);

  CREATE TABLE IF NOT EXISTS smtp_config (
    id INTEGER PRIMARY KEY,
    enabled INTEGER NOT NULL DEFAULT 0,
    host TEXT DEFAULT '',
    port INTEGER NOT NULL DEFAULT 587,
    encryption TEXT NOT NULL DEFAULT 'tls',
    username TEXT DEFAULT '',
    password_enc TEXT,
    from_email TEXT DEFAULT '',
    from_name TEXT NOT NULL DEFAULT 'MDF — Archivo Familiar',
    recipients TEXT DEFAULT '',
    days_before INTEGER NOT NULL DEFAULT 7,
    send_on_expiry_day INTEGER NOT NULL DEFAULT 1,
    notify_affected_person INTEGER NOT NULL DEFAULT 1,
    notify_birthdays INTEGER NOT NULL DEFAULT 1,
    last_run_at TEXT,
    last_status TEXT,
    last_message TEXT,
    updated_at TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS notificaciones_enviadas (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    item_key TEXT NOT NULL,
    target_date TEXT NOT NULL,
    milestone TEXT NOT NULL DEFAULT 'advance',
    sent_at TEXT DEFAULT (datetime('now')),
    UNIQUE (item_key, target_date, milestone)
  );

  CREATE TABLE IF NOT EXISTS avisos_silenciados (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    item_key TEXT NOT NULL,
    target_date TEXT NOT NULL,
    motivo TEXT DEFAULT '',
    created_at TEXT DEFAULT (datetime('now')),
    UNIQUE (item_key, target_date)
  );

  CREATE TABLE IF NOT EXISTS login_intentos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ip_address TEXT NOT NULL,
    username TEXT NOT NULL,
    attempted_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_login_intentos_ip_user ON login_intentos(ip_address, username, attempted_at);
`);

function ensureColumn(table: string, column: string, definition: string) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  if (!cols.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

// Migraciones seguras para bases existentes
ensureColumn('personas', 'parentesco', "TEXT DEFAULT ''");
ensureColumn('personas', 'num_soporte', 'TEXT');
ensureColumn('personas', 'fecha_validez', 'TEXT');
ensureColumn('personas', 'pasaporte_num', "TEXT DEFAULT ''");
ensureColumn('personas', 'pasaporte_validez', 'TEXT');
ensureColumn('personas', 'carnet_validez', 'TEXT');
ensureColumn('personas', 'seguridad_social', "TEXT DEFAULT ''");
ensureColumn('personas', 'seguro_medico', "TEXT DEFAULT ''");
ensureColumn('personas', 'grupo_sanguineo', "TEXT DEFAULT ''");
ensureColumn('personas', 'alergias', "TEXT DEFAULT ''");
ensureColumn('personas', 'lugar_nacimiento', 'TEXT');
ensureColumn('personas', 'nacionalidad', 'TEXT');
ensureColumn('personas', 'sexo', 'TEXT');
ensureColumn('personas', 'codigo_postal', 'TEXT');
ensureColumn('vehiculos', 'fecha_seguro', 'TEXT');
ensureColumn('vehiculos', 'num_poliza', "TEXT DEFAULT ''");
ensureColumn('multas', 'archivo_url', 'TEXT');
ensureColumn('multas', 'nombre_archivo', 'TEXT');
ensureColumn('multas', 'mime_type', 'TEXT');
ensureColumn('documentos', 'pagina_pdf', 'INTEGER NOT NULL DEFAULT 1');
ensureColumn('documentos', 'preview_size', "TEXT NOT NULL DEFAULT 'md'");
ensureColumn('documentos', 'vehiculo_id', 'INTEGER REFERENCES vehiculos(id) ON DELETE SET NULL');
ensureColumn('documentos', 'fecha_caducidad', 'TEXT');
ensureColumn('documentos', 'aviso_silenciado', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('smtp_config', 'notify_affected_person', 'INTEGER NOT NULL DEFAULT 1');
ensureColumn('smtp_config', 'notify_birthdays', 'INTEGER NOT NULL DEFAULT 1');

db.prepare(
  "INSERT OR IGNORE INTO smtp_config (id, enabled, port, encryption, from_name, days_before, send_on_expiry_day, notify_affected_person, notify_birthdays) VALUES (1, 0, 587, 'tls', 'MDF — Archivo Familiar', 7, 1, 1, 1)"
).run();

// Permitir persona_id NULL en bases SQLite existentes para documentos exclusivos de vehículo
(() => {
  const docCols = db.prepare('PRAGMA table_info(documentos)').all() as Array<{ name: string; notnull: number }>;
  const pCol = docCols.find((c) => c.name === 'persona_id');
  if (pCol && pCol.notnull === 1) {
    db.exec(`
      PRAGMA foreign_keys = OFF;
      BEGIN TRANSACTION;
      CREATE TABLE documentos_new (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        persona_id INTEGER,
        vehiculo_id INTEGER,
        titulo TEXT NOT NULL,
        tipo TEXT NOT NULL DEFAULT 'Otro',
        es_principal_dni INTEGER NOT NULL DEFAULT 0,
        archivo_url TEXT NOT NULL,
        nombre_archivo TEXT,
        mime_type TEXT,
        crop_x REAL NOT NULL DEFAULT 0,
        crop_y REAL NOT NULL DEFAULT 0,
        crop_w REAL NOT NULL DEFAULT 100,
        crop_h REAL NOT NULL DEFAULT 100,
        rotacion REAL NOT NULL DEFAULT 0,
        pagina_pdf INTEGER NOT NULL DEFAULT 1,
        preview_size TEXT NOT NULL DEFAULT 'md',
        fecha_documento TEXT,
        fecha_caducidad TEXT,
        aviso_silenciado INTEGER NOT NULL DEFAULT 0,
        notas TEXT,
        created_at TEXT DEFAULT (datetime('now')),
        FOREIGN KEY (persona_id) REFERENCES personas(id) ON DELETE CASCADE,
        FOREIGN KEY (vehiculo_id) REFERENCES vehiculos(id) ON DELETE SET NULL
      );
      INSERT INTO documentos_new (id, persona_id, vehiculo_id, titulo, tipo, es_principal_dni, archivo_url, nombre_archivo, mime_type, crop_x, crop_y, crop_w, crop_h, rotacion, pagina_pdf, preview_size, fecha_documento, fecha_caducidad, aviso_silenciado, notas, created_at)
      SELECT id, persona_id, vehiculo_id, titulo, tipo, es_principal_dni, archivo_url, nombre_archivo, mime_type, crop_x, crop_y, crop_w, crop_h, rotacion, pagina_pdf, preview_size, fecha_documento, fecha_caducidad, COALESCE(aviso_silenciado, 0), notas, created_at FROM documentos;
      DROP TABLE documentos;
      ALTER TABLE documentos_new RENAME TO documentos;
      COMMIT;
      PRAGMA foreign_keys = ON;
    `);
  }
})();

function seedInitialData() {
  const countRow = db.prepare('SELECT COUNT(*) AS total FROM personas').get() as { total: number };
  if (countRow.total > 0) return;

  const insertPersona = db.prepare(`
    INSERT INTO personas (
      nombre, apellidos, dni, num_soporte, fecha_nacimiento, fecha_validez,
      lugar_nacimiento, nacionalidad, sexo, telefono, email, direccion, ciudad, codigo_postal, notas
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const p1 = insertPersona.run(
    'María Ángela',
    'Martínez García',
    '34567891A',
    'CAN743128',
    '1988-03-21',
    '2030-04-15',
    'Madrid (Madrid)',
    'Española',
    'M',
    '+34 612 840 319',
    'maria.martinez@correo.es',
    'C/ Velázquez 48, 3º B',
    'Madrid',
    '28001',
    'Titular principal con documentación digitalizada y flota de dos vehículos.'
  ).lastInsertRowid;

  const p2 = insertPersona.run(
    'Carlos Eduardo',
    'Navarro Ruiz',
    '48291045K',
    'BGD912045',
    '1982-11-09',
    '2029-09-12',
    'Zaragoza (Zaragoza)',
    'Española',
    'H',
    '+34 655 193 402',
    'c.navarro@empresa.es',
    'Av. Diagonal 312, Pta 2',
    'Barcelona',
    '08013',
    'Conductor habitual de vehículo comercial.'
  ).lastInsertRowid;

  const p3 = insertPersona.run(
    'Lucía',
    'Fernández Soto',
    '51904322M',
    'VLC403912',
    '1993-07-14',
    '2031-05-10',
    'Valencia (Valencia)',
    'Española',
    'M',
    '+34 678 441 920',
    'lucia.fsoto@mail.es',
    'C/ Colón 19, 1º',
    'Valencia',
    '46004',
    'Documentación fiscal archivada.'
  ).lastInsertRowid;

  const insertDoc = db.prepare(`
    INSERT INTO documentos (persona_id, titulo, tipo, es_principal_dni, archivo_url, nombre_archivo, mime_type, crop_x, crop_y, crop_w, crop_h, rotacion, fecha_documento, notas)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  insertDoc.run(
    p1,
    'DNI Anverso — Martínez García',
    'DNI',
    1,
    '/src/assets/images/sample_dni_card_1795636851285.jpg',
    'dni_maria_martinez.jpg',
    'image/jpeg',
    15.5,
    19.0,
    70.5,
    63.0,
    0,
    '2024-04-15',
    'Recorte ajustado al documento nacional de identidad.'
  );

  insertDoc.run(
    p1,
    'Declaración de Renta / Tributaria 2023',
    'Declaración',
    0,
    '/src/assets/images/sample_fiscal_doc_1795636852817.jpg',
    'declaracion_2023.jpg',
    'image/jpeg',
    6.0,
    4.0,
    88.0,
    92.0,
    0,
    '2024-04-04',
    'Documento fiscal compulsado con sello oficial.'
  );

  insertDoc.run(
    p1,
    'Permiso de Circulación — 4567 LMN',
    'Permiso Circulación',
    0,
    '/src/assets/images/sample_vehicle_permit_1795636851176.jpg',
    'permiso_circulacion.jpg',
    'image/jpeg',
    8.5,
    9.0,
    83.0,
    81.0,
    0,
    '2023-10-15',
    'Certificado técnico y registro de propiedad.'
  );

  insertDoc.run(
    p2,
    'DNI Anverso — Navarro Ruiz',
    'DNI',
    1,
    '/src/assets/images/sample_dni_card_1795636851285.jpg',
    'dni_carlos_navarro.jpg',
    'image/jpeg',
    15.5,
    19.0,
    70.5,
    63.0,
    0,
    '2023-09-12',
    'Documento identificativo vigente.'
  );

  insertDoc.run(
    p3,
    'Declaración Censal Anual',
    'Declaración',
    0,
    '/src/assets/images/sample_fiscal_doc_1795636852817.jpg',
    'declaracion_lucia.jpg',
    'image/jpeg',
    7.0,
    4.0,
    86.0,
    42.0,
    0,
    '2024-05-10',
    'Recorte superior centrado en resumen de ingresos.'
  );

  const insertVeh = db.prepare(`
    INSERT INTO vehiculos (persona_id, matricula, marca, modelo, anio, color, bastidor, fecha_itv, seguro_compania, estado, notas)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const v1 = insertVeh.run(
    p1,
    '4567LMN',
    'Toyota',
    'Corolla Hybrid',
    2023,
    'Blanco Perlado',
    '1FADP5CU3FL123456',
    '2027-10-15',
    'Mapfre Todo Riesgo',
    'Activo',
    'Vehículo habitual en Madrid.'
  ).lastInsertRowid;

  const v2 = insertVeh.run(
    p1,
    '8821KTR',
    'Audi',
    'A4 Avant',
    2021,
    'Negro Mito',
    'WAUZZZF49MA018442',
    '2026-06-20',
    'Allianz',
    'Activo',
    'Segundo vehículo asignado.'
  ).lastInsertRowid;

  const v3 = insertVeh.run(
    p2,
    '1930JZP',
    'Volkswagen',
    'Transporter T6',
    2020,
    'Gris Indio',
    'WV1ZZZ7HZLH042911',
    '2026-03-11',
    'AXA Flotas',
    'Activo',
    'Furgoneta de reparto.'
  ).lastInsertRowid;

  const insertMulta = db.prepare(`
    INSERT INTO multas (persona_id, vehiculo_id, numero_expediente, concepto, fecha_infraccion, lugar, estado, archivo_url, nombre_archivo, mime_type, notas)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  insertMulta.run(
    p1,
    v1,
    'EXP-2026-08412',
    'Exceso de velocidad (138 km/h en tramo de 120 km/h)',
    '2026-10-18',
    'A-6 km 24, Madrid',
    'Pendiente',
    '/src/assets/images/sample_fiscal_doc_1795636852817.jpg',
    'notificacion_radar_a6.jpg',
    'image/jpeg',
    'Notificación recibida y vinculada al Toyota Corolla.'
  );

  insertMulta.run(
    p1,
    v2,
    'EXP-2026-05190',
    'Estacionamiento en zona SER sin distintivo habilitante',
    '2026-08-04',
    'C/ Serrano 82, Madrid',
    'Pagada',
    null,
    null,
    null,
    'Expediente archivado.'
  );

  insertMulta.run(
    p2,
    v3,
    'EXP-2026-07305',
    'Acceso no autorizado a Zona de Bajas Emisiones',
    '2026-09-22',
    'Ronda Sant Pere, Barcelona',
    'Recurrida',
    null,
    null,
    null,
    'Presentado escrito de alegaciones.'
  );
}

seedInitialData();

// --- Seguridad: Hashing scrypt + Tokens HMAC en memoria ---
type UserRole = 'consulta' | 'editor' | 'admin';

interface AuthUser {
  id: number;
  username: string;
  nombre_completo: string;
  rol: UserRole;
}

const VALID_ROLES = new Set<UserRole>(['consulta', 'editor', 'admin']);
const revokedTokens = new Set<string>();

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derivedBuf = crypto.scryptSync(password, salt, 64);
  if (keyBuf.length !== derivedBuf.length) return false;
  return crypto.timingSafeEqual(keyBuf, derivedBuf);
}

function signToken(userId: number): string {
  const exp = Date.now() + 1000 * 60 * 60 * 24 * 7; // 7 días
  const jti = crypto.randomBytes(12).toString('hex');
  const payload = Buffer.from(JSON.stringify({ uid: userId, exp, jti })).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifyToken(token: string): { uid: number; exp: number } | null {
  if (revokedTokens.has(token)) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      uid: number;
      exp: number;
    };
    if (!parsed.uid || !parsed.exp || parsed.exp < Date.now()) return null;
    return parsed;
  } catch {
    return null;
  }
}

interface AuthedRequest extends Request {
  authUser?: AuthUser;
  authToken?: string;
}

function getBearer(req: Request): string | null {
  const auth = req.headers.authorization || '';
  const match = auth.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : null;
}

function requireAuth(allowedRoles: UserRole[] = ['consulta', 'editor', 'admin']) {
  return (req: AuthedRequest, res: Response, next: NextFunction) => {
    const token = getBearer(req);
    if (!token) {
      res.status(401).json({ error: 'Debes iniciar sesión para continuar.' });
      return;
    }
    const verified = verifyToken(token);
    if (!verified) {
      res.status(401).json({ error: 'Sesión expirada o no válida.' });
      return;
    }

    const row = db
      .prepare('SELECT id, username, nombre_completo, rol, activo FROM usuarios WHERE id = ?')
      .get(verified.uid) as (AuthUser & { activo: number }) | undefined;

    if (!row || row.activo !== 1) {
      res.status(401).json({ error: 'Usuario desactivado o inexistente.' });
      return;
    }

    if (!allowedRoles.includes(row.rol)) {
      res.status(403).json({ error: 'Tu usuario solo tiene permisos de consulta o acceso restringido.' });
      return;
    }

    req.authUser = {
      id: row.id,
      username: row.username,
      nombre_completo: row.nombre_completo,
      rol: row.rol,
    };
    req.authToken = token;
    next();
  };
}

const ALLOWED_MIMES: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'application/pdf': 'pdf',
};

const ALLOWED_TIPOS = new Set([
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
]);

function normalizeRotationDeg(val: unknown): number {
  const num = Number(val ?? 0);
  if (!Number.isFinite(num)) return 0;
  let deg = num % 360;
  if (deg <= -180) deg += 360;
  if (deg > 180) deg -= 360;
  const rounded = Math.round(deg * 100) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
}

const ALLOWED_RECURRENCE = new Set(['ninguno', 'mensual', 'anual']);
const ALLOWED_ESTADOS_MULTA = new Set(['Pendiente', 'Gestionada', 'Pagada', 'Recurrida']);
const ALLOWED_ESTADOS_VEHICULO = new Set(['Activo', 'Baja temporal', 'Vendido']);

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOADS_DIR),
  filename: (_req, file, cb) => {
    const ext = ALLOWED_MIMES[file.mimetype] || 'bin';
    const token = crypto.randomBytes(8).toString('hex');
    cb(null, `doc_${Date.now()}_${token}.${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 15 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (!ALLOWED_MIMES[file.mimetype]) {
      cb(new Error('Formato no permitido. Usa JPG, PNG, WEBP o PDF.'));
      return;
    }
    cb(null, true);
  },
});

function safeDeleteUpload(archivoUrl: string | null | undefined) {
  if (!archivoUrl || !archivoUrl.startsWith('/uploads/')) return;
  const filename = archivoUrl.slice('/uploads/'.length);
  const resolved = path.resolve(UPLOADS_DIR, filename);
  if (!resolved.startsWith(UPLOADS_DIR + path.sep)) return;
  if (fs.existsSync(resolved)) {
    try {
      fs.unlinkSync(resolved);
    } catch {
      // ignore cleanup error
    }
  }
}

function toPublicDoc<T extends Record<string, unknown>>(row: T): T {
  if (!row || typeof row !== 'object') return row;
  return {
    ...row,
    archivo_url: `/api/files/documento/${row.id}`,
  };
}

function toPublicMulta<T extends Record<string, unknown>>(row: T): T {
  if (!row || typeof row !== 'object') return row;
  return {
    ...row,
    archivo_url: row.archivo_url ? `/api/files/multa/${row.id}` : null,
  };
}

function resolveStoredFile(archivoUrl: string | null | undefined): string | null {
  if (!archivoUrl) return null;
  if (archivoUrl.startsWith('/uploads/')) {
    const filename = path.basename(archivoUrl.slice('/uploads/'.length));
    const resolved = path.resolve(UPLOADS_DIR, filename);
    if (resolved.startsWith(UPLOADS_DIR + path.sep) && fs.existsSync(resolved)) {
      return resolved;
    }
    return null;
  }
  if (archivoUrl.startsWith('/src/assets/images/')) {
    const assetsDir = path.resolve(ROOT_DIR, 'src', 'assets', 'images');
    const filename = path.basename(archivoUrl.slice('/src/assets/images/'.length));
    const resolved = path.resolve(assetsDir, filename);
    if (resolved.startsWith(assetsDir + path.sep) && fs.existsSync(resolved)) {
      return resolved;
    }
    return null;
  }
  return null;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '4mb' }));

  // =========================================================================
  // DESCARGA Y VISUALIZACIÓN PRIVADA DE ARCHIVOS (AUTENTICACIÓN OBLIGATORIA)
  // =========================================================================
  app.get('/api/files/documento/:id', requireAuth(), (req: Request, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'ID inválido' });
      return;
    }
    const doc = db
      .prepare('SELECT archivo_url, nombre_archivo, mime_type FROM documentos WHERE id = ?')
      .get(id) as { archivo_url: string; nombre_archivo: string | null; mime_type: string | null } | undefined;
    const filePath = resolveStoredFile(doc?.archivo_url);
    if (!doc || !filePath) {
      res.status(404).json({ error: 'Archivo no encontrado.' });
      return;
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    if (doc.mime_type) res.setHeader('Content-Type', doc.mime_type);
    const disp = req.query.download === '1' ? 'attachment' : 'inline';
    const safeName = (doc.nombre_archivo || 'documento').replace(/["\r\n]/g, '');
    res.setHeader('Content-Disposition', `${disp}; filename="${safeName}"`);
    res.sendFile(filePath);
  });

  app.get('/api/files/multa/:id', requireAuth(), (req: Request, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'ID inválido' });
      return;
    }
    const multa = db
      .prepare('SELECT archivo_url, nombre_archivo, mime_type FROM multas WHERE id = ?')
      .get(id) as { archivo_url: string | null; nombre_archivo: string | null; mime_type: string | null } | undefined;
    const filePath = resolveStoredFile(multa?.archivo_url);
    if (!multa || !filePath) {
      res.status(404).json({ error: 'Archivo de multa no encontrado.' });
      return;
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    if (multa.mime_type) res.setHeader('Content-Type', multa.mime_type);
    const disp = req.query.download === '1' ? 'attachment' : 'inline';
    const safeName = (multa.nombre_archivo || 'multa').replace(/["\r\n]/g, '');
    res.setHeader('Content-Disposition', `${disp}; filename="${safeName}"`);
    res.sendFile(filePath);
  });

  // =========================================================================
  // AUTENTICACIÓN Y GESTIÓN DE CONTRASEÑAS
  // =========================================================================
  app.get('/api/auth/status', (_req: Request, res: Response) => {
    const count = (db.prepare('SELECT COUNT(*) AS c FROM usuarios').get() as { c: number }).c;
    const hasEnvPasscode = Boolean(process.env.ADMIN_PASSCODE && process.env.ADMIN_PASSCODE.trim() !== '');
    res.json({
      needsSetup: count === 0,
      hasEnvPasscode,
    });
  });

  app.post('/api/auth/setup', (req: Request, res: Response) => {
    const count = (db.prepare('SELECT COUNT(*) AS c FROM usuarios').get() as { c: number }).c;
    if (count > 0) {
      res.status(409).json({ error: 'El administrador inicial ya fue creado. Inicia sesión.' });
      return;
    }

    const username = String(req.body?.username || 'admin').trim().toLowerCase();
    const nombreCompleto = String(req.body?.nombre_completo || 'Administrador').trim();
    const password = String(req.body?.password || '');

    if (!username || username.length < 3) {
      res.status(422).json({ error: 'El nombre de usuario debe tener al menos 3 caracteres.' });
      return;
    }
    if (password.length < 6) {
      res.status(422).json({ error: 'La contraseña debe tener al menos 6 caracteres.' });
      return;
    }

    const hash = hashPassword(password);
    const result = db
      .prepare('INSERT INTO usuarios (username, nombre_completo, password_hash, rol, activo) VALUES (?, ?, ?, ?, 1)')
      .run(username, nombreCompleto || 'Administrador', hash, 'admin');

    const userId = Number(result.lastInsertRowid);
    const user: AuthUser = {
      id: userId,
      username,
      nombre_completo: nombreCompleto || 'Administrador',
      rol: 'admin',
    };
    const token = signToken(userId);
    res.status(201).json({ token, user });
  });

  app.post('/api/auth/login', (req: Request, res: Response) => {
    const username = String(req.body?.username || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    const clientIp = req.ip || req.socket.remoteAddress || '0.0.0.0';

    if (!username || !password) {
      res.status(422).json({ error: 'Introduce usuario y contraseña.' });
      return;
    }

    // Limpiar intentos antiguos (>15 min) y comprobar bloqueo por fuerza bruta
    db.prepare("DELETE FROM login_intentos WHERE attempted_at < datetime('now', '-15 minutes')").run();
    const recentUserFails = (
      db
        .prepare(
          "SELECT COUNT(*) AS c FROM login_intentos WHERE ip_address = ? AND username = ? AND attempted_at >= datetime('now', '-15 minutes')"
        )
        .get(clientIp, username) as { c: number }
    ).c;
    const recentIpFails = (
      db
        .prepare(
          "SELECT COUNT(*) AS c FROM login_intentos WHERE ip_address = ? AND attempted_at >= datetime('now', '-15 minutes')"
        )
        .get(clientIp) as { c: number }
    ).c;

    if (recentUserFails >= 5 || recentIpFails >= 15) {
      res.status(429).json({
        error: 'Demasiados intentos fallidos. Espera 15 minutos antes de volver a intentarlo.',
      });
      return;
    }

    const envPass = process.env.ADMIN_PASSCODE?.trim();
    let row = db
      .prepare('SELECT id, username, nombre_completo, password_hash, rol, activo FROM usuarios WHERE username = ?')
      .get(username) as (AuthUser & { password_hash: string; activo: number }) | undefined;

    if (!row && envPass && username === 'admin') {
      const a = Buffer.from(password);
      const b = Buffer.from(envPass);
      if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
        const count = (db.prepare('SELECT COUNT(*) AS c FROM usuarios').get() as { c: number }).c;
        if (count === 0) {
          const hash = hashPassword(password);
          const result = db
            .prepare('INSERT INTO usuarios (username, nombre_completo, password_hash, rol, activo) VALUES (?, ?, ?, ?, 1)')
            .run('admin', 'Administrador', hash, 'admin');
          row = {
            id: Number(result.lastInsertRowid),
            username: 'admin',
            nombre_completo: 'Administrador',
            password_hash: hash,
            rol: 'admin',
            activo: 1,
          };
        }
      }
    }

    if (!row || row.activo !== 1) {
      db.prepare('INSERT INTO login_intentos (ip_address, username) VALUES (?, ?)').run(clientIp, username);
      res.status(401).json({ error: 'Usuario o contraseña incorrectos.' });
      return;
    }

    let valid = verifyPassword(password, row.password_hash);
    if (!valid && row.rol === 'admin' && envPass) {
      const a = Buffer.from(password);
      const b = Buffer.from(envPass);
      if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
        valid = true;
      }
    }

    if (!valid) {
      db.prepare('INSERT INTO login_intentos (ip_address, username) VALUES (?, ?)').run(clientIp, username);
      res.status(401).json({ error: 'Usuario o contraseña incorrectos.' });
      return;
    }

    db.prepare('DELETE FROM login_intentos WHERE ip_address = ? AND username = ?').run(clientIp, username);

    const token = signToken(row.id);
    res.json({
      token,
      user: {
        id: row.id,
        username: row.username,
        nombre_completo: row.nombre_completo,
        rol: row.rol,
      },
    });
  });

  app.get('/api/auth/me', requireAuth(), (req: AuthedRequest, res: Response) => {
    res.json({ user: req.authUser });
  });

  app.post('/api/auth/change-password', requireAuth(), (req: AuthedRequest, res: Response) => {
    const current = String(req.body?.current_password || '');
    const nextPass = String(req.body?.new_password || '');

    if (nextPass.length < 6) {
      res.status(422).json({ error: 'La nueva contraseña debe tener al menos 6 caracteres.' });
      return;
    }

    const row = db
      .prepare('SELECT password_hash FROM usuarios WHERE id = ?')
      .get(req.authUser!.id) as { password_hash: string } | undefined;

    if (!row || !verifyPassword(current, row.password_hash)) {
      res.status(401).json({ error: 'La contraseña actual no es correcta.' });
      return;
    }

    const newHash = hashPassword(nextPass);
    db.prepare("UPDATE usuarios SET password_hash = ?, updated_at = datetime('now') WHERE id = ?").run(
      newHash,
      req.authUser!.id
    );
    res.json({ updated: true });
  });

  app.post('/api/auth/logout', requireAuth(), (req: AuthedRequest, res: Response) => {
    if (req.authToken) {
      revokedTokens.add(req.authToken);
    }
    res.json({ loggedOut: true });
  });

  // =========================================================================
  // ADMINISTRACIÓN DE USUARIOS (SOLO ADMIN)
  // =========================================================================
  app.get('/api/admin/users', requireAuth(['admin']), (_req: Request, res: Response) => {
    const rows = db
      .prepare('SELECT id, username, nombre_completo, rol, activo, created_at FROM usuarios ORDER BY id ASC')
      .all();
    res.json(rows);
  });

  app.post('/api/admin/users', requireAuth(['admin']), (req: Request, res: Response) => {
    const username = String(req.body?.username || '').trim().toLowerCase();
    const nombreCompleto = String(req.body?.nombre_completo || '').trim();
    const password = String(req.body?.password || '');
    const rolRaw = String(req.body?.rol || 'consulta') as UserRole;
    const rol: UserRole = VALID_ROLES.has(rolRaw) ? rolRaw : 'consulta';

    if (!username || username.length < 3 || !nombreCompleto || password.length < 6) {
      res.status(422).json({
        error: 'Usuario (mín. 3), nombre completo y contraseña (mín. 6 caracteres) son obligatorios.',
      });
      return;
    }

    try {
      const hash = hashPassword(password);
      const result = db
        .prepare('INSERT INTO usuarios (username, nombre_completo, password_hash, rol, activo) VALUES (?, ?, ?, ?, 1)')
        .run(username, nombreCompleto, hash, rol);

      const created = db
        .prepare('SELECT id, username, nombre_completo, rol, activo, created_at FROM usuarios WHERE id = ?')
        .get(result.lastInsertRowid);
      res.status(201).json(created);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('UNIQUE')) {
        res.status(409).json({ error: 'Ya existe un usuario con ese identificador.' });
        return;
      }
      res.status(500).json({ error: 'Error al crear el usuario.' });
    }
  });

  app.put('/api/admin/users/:id', requireAuth(['admin']), (req: AuthedRequest, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'ID inválido' });
      return;
    }

    const body = req.body || {};
    if (body.rol !== undefined) {
      const rol = String(body.rol) as UserRole;
      if (!VALID_ROLES.has(rol)) {
        res.status(422).json({ error: 'Rol no válido' });
        return;
      }
      if (id === req.authUser!.id && rol !== 'admin') {
        res.status(400).json({ error: 'No puedes quitarte el rol de administrador a ti mismo.' });
        return;
      }
      db.prepare("UPDATE usuarios SET rol = ?, updated_at = datetime('now') WHERE id = ?").run(rol, id);
    }

    if (body.nombre_completo !== undefined) {
      const nombre = String(body.nombre_completo).trim();
      if (nombre) {
        db.prepare("UPDATE usuarios SET nombre_completo = ?, updated_at = datetime('now') WHERE id = ?").run(
          nombre,
          id
        );
      }
    }

    if (body.activo !== undefined) {
      const activo = body.activo ? 1 : 0;
      if (id === req.authUser!.id && activo === 0) {
        res.status(400).json({ error: 'No puedes desactivar tu propio usuario.' });
        return;
      }
      db.prepare("UPDATE usuarios SET activo = ?, updated_at = datetime('now') WHERE id = ?").run(activo, id);
    }

    if (body.password !== undefined && String(body.password) !== '') {
      const pass = String(body.password);
      if (pass.length < 6) {
        res.status(422).json({ error: 'La contraseña debe tener al menos 6 caracteres.' });
        return;
      }
      db.prepare("UPDATE usuarios SET password_hash = ?, updated_at = datetime('now') WHERE id = ?").run(
        hashPassword(pass),
        id
      );
    }

    const updated = db
      .prepare('SELECT id, username, nombre_completo, rol, activo, created_at FROM usuarios WHERE id = ?')
      .get(id);
    res.json(updated);
  });

  app.delete('/api/admin/users/:id', requireAuth(['admin']), (req: AuthedRequest, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'ID inválido' });
      return;
    }
    if (id === req.authUser!.id) {
      res.status(400).json({ error: 'No puedes eliminar tu propio usuario administrador.' });
      return;
    }
    db.prepare('DELETE FROM usuarios WHERE id = ?').run(id);
    res.json({ deleted: true, id });
  });

  // =========================================================================
  // ESTADÍSTICAS GENERALES (SIN DEUDA MONETARIA)
  // =========================================================================
  app.get('/api/stats', requireAuth(), (_req: Request, res: Response) => {
    const personasCount = (db.prepare('SELECT COUNT(*) AS c FROM personas').get() as { c: number }).c;
    const docsCount = (db.prepare('SELECT COUNT(*) AS c FROM documentos').get() as { c: number }).c;
    const vehiculosCount = (db.prepare('SELECT COUNT(*) AS c FROM vehiculos').get() as { c: number }).c;
    const recordatoriosPendientes = (
      db.prepare('SELECT COUNT(*) AS c FROM recordatorios WHERE completado = 0').get() as { c: number }
    ).c;
    const multasStats = db
      .prepare(`
        SELECT
          COUNT(*) AS total,
          COALESCE(SUM(CASE WHEN estado = 'Pendiente' THEN 1 ELSE 0 END), 0) AS pendientes
        FROM multas
      `)
      .get() as { total: number; pendientes: number };

    const recientesMultas = (
      db
        .prepare(`
          SELECT m.*, p.nombre || ' ' || p.apellidos AS persona_nombre, p.dni AS persona_dni, v.matricula AS vehiculo_matricula
          FROM multas m
          INNER JOIN personas p ON p.id = m.persona_id
          LEFT JOIN vehiculos v ON v.id = m.vehiculo_id
          ORDER BY m.fecha_infraccion DESC, m.id DESC
          LIMIT 6
        `)
        .all() as Array<Record<string, unknown>>
    ).map(toPublicMulta);

    const smtpCfg = getSmtpSettingsRow(db);
    const exp = collectFamilyExpirations(db, Math.max(1, Number(smtpCfg.days_before ?? 7)));

    res.json({
      personas: personasCount,
      documentos: docsCount,
      vehiculos: vehiculosCount,
      recordatoriosPendientes,
      vencimientosUrgentes: exp.counts.totalUrgent,
      multas: multasStats,
      recientesMultas,
    });
  });

  // =========================================================================
  // VENCIMIENTOS UNIFICADOS & RECORDATORIOS FAMILIARES
  // =========================================================================
  app.get('/api/vencimientos', requireAuth(), (_req: Request, res: Response) => {
    const cfg = getSmtpSettingsRow(db);
    const daysBefore = Math.max(1, min90(Number(cfg.days_before ?? 7)));
    res.json(collectFamilyExpirations(db, daysBefore));
  });

  const parseDocSilenceKey = (rawKey: string): { key: string; docId: number | null } => {
    const m = /^(?:documento:|doc-)(\d+)$/.exec(rawKey);
    if (m) {
      const docId = Number(m[1]);
      if (Number.isInteger(docId) && docId > 0) {
        return { key: `documento:${docId}`, docId };
      }
    }
    return { key: rawKey, docId: null };
  };

  app.post('/api/vencimientos/silence', requireAuth(['editor', 'admin']), (req: Request, res: Response) => {
    const body = req.body || {};
    const rawKey = String(body.key || body.item_key || '').trim();
    const targetDate = String(body.target_date || '').trim().slice(0, 10);
    const motivo = String(body.motivo || 'Ya renovado / aviso silenciado manualmente').trim().slice(0, 200);
    if (!rawKey || !targetDate) {
      res.status(422).json({ error: 'Se requiere identificar el elemento y la fecha de vencimiento.' });
      return;
    }

    const { key, docId } = parseDocSilenceKey(rawKey);
    db.prepare(`
      INSERT INTO avisos_silenciados (item_key, target_date, motivo)
      VALUES (?, ?, ?)
      ON CONFLICT(item_key, target_date) DO UPDATE SET motivo = excluded.motivo
    `).run(key, targetDate, motivo);

    if (docId !== null) {
      db.prepare('UPDATE documentos SET aviso_silenciado = 1 WHERE id = ?').run(docId);
    }

    const cfg = getSmtpSettingsRow(db);
    const daysBefore = Math.max(1, min90(Number(cfg.days_before ?? 7)));
    res.json(collectFamilyExpirations(db, daysBefore));
  });

  app.post('/api/vencimientos/unsilence', requireAuth(['editor', 'admin']), (req: Request, res: Response) => {
    const body = req.body || {};
    const rawKey = String(body.key || body.item_key || '').trim();
    const targetDate = String(body.target_date || '').trim().slice(0, 10);
    if (!rawKey) {
      res.status(422).json({ error: 'Clave de elemento obligatoria.' });
      return;
    }

    const { key, docId } = parseDocSilenceKey(rawKey);
    if (targetDate) {
      db.prepare('DELETE FROM avisos_silenciados WHERE (item_key = ? OR item_key = ?) AND target_date = ?').run(
        key,
        rawKey,
        targetDate
      );
    } else {
      db.prepare('DELETE FROM avisos_silenciados WHERE item_key = ? OR item_key = ?').run(key, rawKey);
    }

    if (docId !== null) {
      db.prepare('UPDATE documentos SET aviso_silenciado = 0 WHERE id = ?').run(docId);
    }

    const cfg = getSmtpSettingsRow(db);
    const daysBefore = Math.max(1, min90(Number(cfg.days_before ?? 7)));
    res.json(collectFamilyExpirations(db, daysBefore));
  });

  function min90(n: number): number {
    return Math.min(90, Number.isFinite(n) ? n : 7);
  }

  app.get('/api/recordatorios', requireAuth(), (req: Request, res: Response) => {
    const q = String(req.query.q || '').trim();
    let sql = `
      SELECT r.*, p.nombre || ' ' || p.apellidos AS persona_nombre, v.matricula AS vehiculo_matricula
      FROM recordatorios r
      LEFT JOIN personas p ON p.id = r.persona_id
      LEFT JOIN vehiculos v ON v.id = r.vehiculo_id
      WHERE 1=1
    `;
    const params: string[] = [];
    if (q) {
      const like = `%${q}%`;
      sql +=
        ' AND (r.titulo LIKE ? OR r.categoria LIKE ? OR r.notas LIKE ? OR p.nombre LIKE ? OR p.apellidos LIKE ? OR v.matricula LIKE ?)';
      params.push(like, like, like, like, like, like);
    }
    sql += ' ORDER BY r.completado ASC, r.fecha_vencimiento ASC, r.id DESC';
    res.json(db.prepare(sql).all(...params));
  });

  app.post('/api/recordatorios', requireAuth(['editor', 'admin']), (req: Request, res: Response) => {
    const body = req.body || {};
    const titulo = String(body.titulo || '').trim();
    const fecha = String(body.fecha_vencimiento || '').trim();
    if (!titulo || !fecha) {
      res.status(422).json({ error: 'Título y fecha de vencimiento son obligatorios.' });
      return;
    }
    const categoria = String(body.categoria || 'Hogar').trim() || 'Hogar';
    const personaId = body.persona_id ? Number(body.persona_id) : null;
    const vehiculoId = body.vehiculo_id ? Number(body.vehiculo_id) : null;
    const diasAntes = Math.max(1, Math.min(90, Number(body.avisar_dias_antes ?? 7) || 7));
    const recurrente = ALLOWED_RECURRENCE.has(String(body.recurrente || '')) ? String(body.recurrente) : 'ninguno';
    const notas = String(body.notas || '').trim();

    const result = db
      .prepare(
        'INSERT INTO recordatorios (titulo, categoria, persona_id, vehiculo_id, fecha_vencimiento, avisar_dias_antes, recurrente, completado, notas) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)'
      )
      .run(titulo, categoria, personaId, vehiculoId, fecha, diasAntes, recurrente, notas);

    const created = db
      .prepare(
        "SELECT r.*, p.nombre || ' ' || p.apellidos AS persona_nombre, v.matricula AS vehiculo_matricula FROM recordatorios r LEFT JOIN personas p ON p.id = r.persona_id LEFT JOIN vehiculos v ON v.id = r.vehiculo_id WHERE r.id = ?"
      )
      .get(result.lastInsertRowid);
    res.status(201).json(created);
  });

  app.patch('/api/recordatorios/:id/toggle', requireAuth(['editor', 'admin']), (req: Request, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'ID inválido' });
      return;
    }
    const existing = db.prepare('SELECT * FROM recordatorios WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Recordatorio no encontrado.' });
      return;
    }
    const body = req.body || {};
    if (body.advance_cycle && (existing.recurrente === 'mensual' || existing.recurrente === 'anual')) {
      const baseStr = String(existing.fecha_vencimiento || '').slice(0, 10);
      const dt = new Date(`${baseStr}T00:00:00Z`);
      const validDt = Number.isNaN(dt.getTime()) ? new Date() : dt;
      if (existing.recurrente === 'mensual') {
        validDt.setUTCMonth(validDt.getUTCMonth() + 1);
      } else {
        validDt.setUTCFullYear(validDt.getUTCFullYear() + 1);
      }
      const nextDate = validDt.toISOString().slice(0, 10);
      db.prepare("UPDATE recordatorios SET fecha_vencimiento = ?, completado = 0, updated_at = datetime('now') WHERE id = ?").run(
        nextDate,
        id
      );
    } else {
      const nextComp =
        body.completado !== undefined ? (body.completado ? 1 : 0) : Number(existing.completado) === 1 ? 0 : 1;
      db.prepare("UPDATE recordatorios SET completado = ?, updated_at = datetime('now') WHERE id = ?").run(nextComp, id);
    }

    const updated = db
      .prepare(
        "SELECT r.*, p.nombre || ' ' || p.apellidos AS persona_nombre, v.matricula AS vehiculo_matricula FROM recordatorios r LEFT JOIN personas p ON p.id = r.persona_id LEFT JOIN vehiculos v ON v.id = r.vehiculo_id WHERE r.id = ?"
      )
      .get(id);
    res.json(updated);
  });

  app.put('/api/recordatorios/:id', requireAuth(['editor', 'admin']), (req: Request, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'ID inválido' });
      return;
    }
    const body = req.body || {};
    const titulo = String(body.titulo || '').trim();
    const fecha = String(body.fecha_vencimiento || '').trim();
    if (!titulo || !fecha) {
      res.status(422).json({ error: 'Título y fecha de vencimiento son obligatorios.' });
      return;
    }
    const categoria = String(body.categoria || 'Hogar').trim() || 'Hogar';
    const personaId = body.persona_id ? Number(body.persona_id) : null;
    const vehiculoId = body.vehiculo_id ? Number(body.vehiculo_id) : null;
    const diasAntes = Math.max(1, Math.min(90, Number(body.avisar_dias_antes ?? 7) || 7));
    const recurrente = ALLOWED_RECURRENCE.has(String(body.recurrente || '')) ? String(body.recurrente) : 'ninguno';
    const completado = body.completado ? 1 : 0;
    const notas = String(body.notas || '').trim();

    db.prepare(
      "UPDATE recordatorios SET titulo = ?, categoria = ?, persona_id = ?, vehiculo_id = ?, fecha_vencimiento = ?, avisar_dias_antes = ?, recurrente = ?, completado = ?, notas = ?, updated_at = datetime('now') WHERE id = ?"
    ).run(titulo, categoria, personaId, vehiculoId, fecha, diasAntes, recurrente, completado, notas, id);

    const updated = db
      .prepare(
        "SELECT r.*, p.nombre || ' ' || p.apellidos AS persona_nombre, v.matricula AS vehiculo_matricula FROM recordatorios r LEFT JOIN personas p ON p.id = r.persona_id LEFT JOIN vehiculos v ON v.id = r.vehiculo_id WHERE r.id = ?"
      )
      .get(id);
    if (!updated) {
      res.status(404).json({ error: 'Recordatorio no encontrado.' });
      return;
    }
    res.json(updated);
  });

  app.delete('/api/recordatorios/:id', requireAuth(['editor', 'admin']), (req: Request, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'ID inválido' });
      return;
    }
    db.prepare('DELETE FROM recordatorios WHERE id = ?').run(id);
    res.json({ deleted: true, id });
  });

  // =========================================================================
  // CONFIGURACIÓN SMTP Y RECORDATORIOS POR CORREO (SOLO ADMIN)
  // =========================================================================
  function buildPublicSmtpResponse(cfg: Record<string, unknown>) {
    const daysBefore = Math.max(1, Math.min(90, Number(cfg.days_before ?? 7)));
    const notifyBirthdays =
      cfg.notify_birthdays === undefined || Number(cfg.notify_birthdays) === 1;
    const exp = collectFamilyExpirations(db, daysBefore);
    const dueNow = exp.items.filter((it) => {
      const w = Math.max(1, it.avisar_dias_antes || daysBefore);
      return it.dias_restantes >= 0 && it.dias_restantes <= w;
    });
    const dueBirthdays = notifyBirthdays
      ? exp.birthdays.filter((b) => b.dias_restantes >= 0 && b.dias_restantes <= daysBefore)
      : [];

    return {
      enabled: Number(cfg.enabled || 0) === 1,
      host: String(cfg.host || ''),
      port: Number(cfg.port || 587),
      encryption: (String(cfg.encryption || 'tls') as 'tls' | 'ssl' | 'none') || 'tls',
      username: String(cfg.username || ''),
      has_password: Boolean(cfg.password_enc),
      from_email: String(cfg.from_email || ''),
      from_name: String(cfg.from_name || 'MDF — Archivo Familiar'),
      recipients: String(cfg.recipients || ''),
      days_before: daysBefore,
      send_on_expiry_day: cfg.send_on_expiry_day === undefined || Number(cfg.send_on_expiry_day) === 1,
      notify_affected_person:
        cfg.notify_affected_person === undefined || Number(cfg.notify_affected_person) === 1,
      notify_birthdays: notifyBirthdays,
      last_run_at: (cfg.last_run_at as string | null) || null,
      last_status: (cfg.last_status as string | null) || null,
      last_message: (cfg.last_message as string | null) || null,
      pending_due_count: dueNow.length + dueBirthdays.length,
    };
  }

  app.get('/api/admin/smtp', requireAuth(['admin']), (_req: Request, res: Response) => {
    const cfg = getSmtpSettingsRow(db);
    res.json(buildPublicSmtpResponse(cfg));
  });

  app.put('/api/admin/smtp', requireAuth(['admin']), (req: Request, res: Response) => {
    const body = req.body || {};
    const cur = getSmtpSettingsRow(db);

    const enabled = body.enabled ? 1 : 0;
    const host = String(body.host || '').trim();
    const port = Math.max(1, Math.min(65535, Number(body.port ?? 587) || 587));
    const enc = ['tls', 'ssl', 'none'].includes(String(body.encryption || '')) ? String(body.encryption) : 'tls';
    const username = String(body.username || '').trim();
    const fromEmail = String(body.from_email || username).trim();
    const fromName = String(body.from_name || 'MDF — Archivo Familiar').trim() || 'MDF — Archivo Familiar';
    const recipients = String(body.recipients || '').trim();
    const daysBefore = Math.max(1, Math.min(90, Number(body.days_before ?? 7) || 7));
    const sendOnDue = body.send_on_expiry_day === undefined || body.send_on_expiry_day ? 1 : 0;
    const notifyAffected =
      body.notify_affected_person === undefined || body.notify_affected_person ? 1 : 0;
    const notifyBirthdays =
      body.notify_birthdays === undefined || body.notify_birthdays ? 1 : 0;

    let passEnc = (cur.password_enc as string | null) || null;
    if (body.clear_password) {
      passEnc = null;
    } else if (body.password !== undefined && String(body.password) !== '') {
      passEnc = encryptSmtpSecret(String(body.password), DATA_DIR);
    }

    db.prepare(`
      UPDATE smtp_config
      SET enabled = ?, host = ?, port = ?, encryption = ?, username = ?, password_enc = ?,
          from_email = ?, from_name = ?, recipients = ?, days_before = ?, send_on_expiry_day = ?,
          notify_affected_person = ?, notify_birthdays = ?,
          updated_at = datetime('now')
      WHERE id = 1
    `).run(
      enabled,
      host,
      port,
      enc,
      username,
      passEnc,
      fromEmail,
      fromName,
      recipients,
      daysBefore,
      sendOnDue,
      notifyAffected,
      notifyBirthdays
    );

    res.json(buildPublicSmtpResponse(getSmtpSettingsRow(db)));
  });

  app.post('/api/admin/smtp/test', requireAuth(['admin']), async (req: Request, res: Response) => {
    try {
      const body = req.body || {};
      const cur = getSmtpSettingsRow(db);
      const host = String(body.host ?? cur.host ?? '').trim();
      const port = Math.max(1, Math.min(65535, Number(body.port ?? cur.port ?? 587) || 587));
      const rawEnc = String(body.encryption ?? cur.encryption ?? 'tls');
      const encryption = (['tls', 'ssl', 'none'].includes(rawEnc) ? rawEnc : 'tls') as 'tls' | 'ssl' | 'none';
      const username = String(body.username ?? cur.username ?? '').trim();
      const password =
        body.password !== undefined && String(body.password) !== ''
          ? String(body.password)
          : decryptSmtpSecret(cur.password_enc as string | null, DATA_DIR);
      const fromEmail = String(body.from_email ?? cur.from_email ?? username).trim();
      const fromName = String(body.from_name ?? cur.from_name ?? 'MDF — Archivo Familiar').trim();
      const testEmail = String(body.test_email || '').trim();
      const recipientsRaw = testEmail || String(body.recipients ?? cur.recipients ?? '');
      const toList = recipientsRaw
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);

      await sendSmtpEmail(
        { host, port, encryption, username, password, from_email: fromEmail, from_name: fromName },
        toList,
        'MDF — Prueba de conexión SMTP correcta',
        'Hola,\n\nLa configuración SMTP de MDF — Archivo Familiar funciona correctamente.\nRecibirás avisos automáticos antes de que caduquen DNI, pasaportes, ITV, seguros o recordatorios.',
        '<div style="background:#09090B;color:#f4f4f5;padding:20px;font-family:Arial,sans-serif;"><div style="max-width:520px;margin:0 auto;background:#121216;border:1px solid #27272a;border-radius:10px;padding:20px;"><h2 style="color:#ef4444;margin-top:0;">MDF — Prueba SMTP correcta</h2><p style="color:#d4d4d8;font-size:14px;">Tu servidor SMTP está correctamente configurado y enviará avisos automáticos antes de que caduquen documentos, ITV, pasaportes o seguros familiares.</p></div></div>'
      );
      res.json({ ok: true, message: `Correo de prueba enviado a ${toList.join(', ')}` });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error enviando correo de prueba';
      res.status(400).json({ error: msg });
    }
  });

  app.post('/api/admin/smtp/run-reminders', requireAuth(['admin']), async (req: Request, res: Response) => {
    try {
      const force = Boolean(req.body?.force);
      const result = await dispatchDueReminders(db, DATA_DIR, force);
      res.json(result);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error ejecutando recordatorios SMTP';
      res.status(400).json({ error: msg });
    }
  });

  // =========================================================================
  // PERSONAS CRUD
  // =========================================================================
  app.get('/api/personas', requireAuth(), (req: Request, res: Response) => {
    const q = String(req.query.q || '').trim();
    if (q) {
      const like = `%${q}%`;
      const rows = db
        .prepare(`
          SELECT p.*,
            (SELECT COUNT(*) FROM documentos d WHERE d.persona_id = p.id) AS total_documentos,
            (SELECT COUNT(*) FROM vehiculos v WHERE v.persona_id = p.id) AS total_vehiculos,
            (SELECT COUNT(*) FROM multas m WHERE m.persona_id = p.id) AS total_multas,
            (SELECT '/api/files/documento/' || d.id FROM documentos d WHERE d.persona_id = p.id AND (d.es_principal_dni = 1 OR d.tipo = 'DNI') ORDER BY d.es_principal_dni DESC, d.id ASC LIMIT 1) AS dni_preview_url
          FROM personas p
          WHERE p.nombre LIKE ? OR p.apellidos LIKE ? OR p.parentesco LIKE ? OR p.dni LIKE ? OR p.num_soporte LIKE ? OR p.pasaporte_num LIKE ? OR p.telefono LIKE ? OR p.email LIKE ? OR p.ciudad LIKE ?
          ORDER BY p.apellidos ASC, p.nombre ASC
        `)
        .all(like, like, like, like, like, like, like, like, like);
      res.json(rows);
      return;
    }

    const rows = db
      .prepare(`
        SELECT p.*,
          (SELECT COUNT(*) FROM documentos d WHERE d.persona_id = p.id) AS total_documentos,
          (SELECT COUNT(*) FROM vehiculos v WHERE v.persona_id = p.id) AS total_vehiculos,
          (SELECT COUNT(*) FROM multas m WHERE m.persona_id = p.id) AS total_multas,
          (SELECT '/api/files/documento/' || d.id FROM documentos d WHERE d.persona_id = p.id AND (d.es_principal_dni = 1 OR d.tipo = 'DNI') ORDER BY d.es_principal_dni DESC, d.id ASC LIMIT 1) AS dni_preview_url
        FROM personas p
        ORDER BY p.apellidos ASC, p.nombre ASC
      `)
      .all();
    res.json(rows);
  });

  app.get('/api/personas/:id', requireAuth(), (req: Request, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'ID inválido' });
      return;
    }
    const persona = db.prepare('SELECT * FROM personas WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!persona) {
      res.status(404).json({ error: 'Persona no encontrada' });
      return;
    }

    const documentos = (
      db
        .prepare(`
          SELECT d.*, v.matricula AS vehiculo_matricula, v.marca AS vehiculo_marca, v.modelo AS vehiculo_modelo
          FROM documentos d
          LEFT JOIN vehiculos v ON v.id = d.vehiculo_id
          WHERE d.persona_id = ?
          ORDER BY d.es_principal_dni DESC, d.id DESC
        `)
        .all(id) as Array<Record<string, unknown>>
    ).map(toPublicDoc);

    const vehiculos = db
      .prepare(`
        SELECT v.*, (SELECT COUNT(*) FROM documentos d WHERE d.vehiculo_id = v.id) AS total_documentos
        FROM vehiculos v
        WHERE v.persona_id = ?
        ORDER BY v.id DESC
      `)
      .all(id);

    const multas = (
      db
        .prepare(`
          SELECT m.*, v.matricula AS vehiculo_matricula, v.marca AS vehiculo_marca, v.modelo AS vehiculo_modelo
          FROM multas m
          LEFT JOIN vehiculos v ON v.id = m.vehiculo_id
          WHERE m.persona_id = ?
          ORDER BY m.fecha_infraccion DESC, m.id DESC
        `)
        .all(id) as Array<Record<string, unknown>>
    ).map(toPublicMulta);

    res.json({ ...persona, documentos, vehiculos, multas });
  });

  app.post('/api/personas', requireAuth(['editor', 'admin']), (req: Request, res: Response) => {
    const body = req.body || {};
    const nombre = String(body.nombre || '').trim();
    const apellidos = String(body.apellidos || '').trim();
    const dni = String(body.dni || '').trim().toUpperCase();

    if (!nombre || !apellidos || !dni) {
      res.status(422).json({ error: 'Nombre, apellidos y número de DNI son obligatorios.' });
      return;
    }

    try {
      const result = db
        .prepare(`
          INSERT INTO personas (
            nombre, apellidos, parentesco, dni, num_soporte, fecha_nacimiento, fecha_validez,
            pasaporte_num, pasaporte_validez, carnet_validez, seguridad_social, seguro_medico,
            grupo_sanguineo, alergias, lugar_nacimiento, nacionalidad, sexo,
            telefono, email, direccion, ciudad, codigo_postal, notas
          )
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `)
        .run(
          nombre,
          apellidos,
          String(body.parentesco || '').trim(),
          dni,
          String(body.num_soporte || '').trim().toUpperCase(),
          body.fecha_nacimiento ? String(body.fecha_nacimiento) : null,
          body.fecha_validez ? String(body.fecha_validez) : null,
          String(body.pasaporte_num || '').trim().toUpperCase(),
          body.pasaporte_validez ? String(body.pasaporte_validez) : null,
          body.carnet_validez ? String(body.carnet_validez) : null,
          String(body.seguridad_social || '').trim().toUpperCase(),
          String(body.numero_tsi ?? body.seguro_medico ?? '').trim(),
          String(body.grupo_sanguineo || '').trim().toUpperCase(),
          String(body.alergias || '').trim(),
          String(body.lugar_nacimiento || '').trim(),
          String(body.nacionalidad || '').trim(),
          String(body.sexo || '').trim(),
          String(body.telefono || '').trim(),
          String(body.email || '').trim(),
          String(body.direccion || '').trim(),
          String(body.ciudad || '').trim(),
          String(body.codigo_postal || '').trim(),
          String(body.notas || '').trim()
        );
      const created = db.prepare('SELECT * FROM personas WHERE id = ?').get(result.lastInsertRowid);
      res.status(201).json(created);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('UNIQUE')) {
        res.status(409).json({ error: 'Ya existe una persona registrada con ese DNI.' });
        return;
      }
      res.status(500).json({ error: 'Error al guardar la persona.' });
    }
  });

  app.put('/api/personas/:id', requireAuth(['editor', 'admin']), (req: Request, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'ID inválido' });
      return;
    }
    const body = req.body || {};
    const nombre = String(body.nombre || '').trim();
    const apellidos = String(body.apellidos || '').trim();
    const dni = String(body.dni || '').trim().toUpperCase();

    if (!nombre || !apellidos || !dni) {
      res.status(422).json({ error: 'Nombre, apellidos y número de DNI son obligatorios.' });
      return;
    }

    try {
      db.prepare(`
        UPDATE personas
        SET nombre = ?, apellidos = ?, parentesco = ?, dni = ?, num_soporte = ?, fecha_nacimiento = ?, fecha_validez = ?,
            pasaporte_num = ?, pasaporte_validez = ?, carnet_validez = ?, seguridad_social = ?, seguro_medico = ?,
            grupo_sanguineo = ?, alergias = ?, lugar_nacimiento = ?, nacionalidad = ?, sexo = ?,
            telefono = ?, email = ?, direccion = ?, ciudad = ?, codigo_postal = ?, notas = ?, updated_at = datetime('now')
        WHERE id = ?
      `).run(
        nombre,
        apellidos,
        String(body.parentesco || '').trim(),
        dni,
        String(body.num_soporte || '').trim().toUpperCase(),
        body.fecha_nacimiento ? String(body.fecha_nacimiento) : null,
        body.fecha_validez ? String(body.fecha_validez) : null,
        String(body.pasaporte_num || '').trim().toUpperCase(),
        body.pasaporte_validez ? String(body.pasaporte_validez) : null,
        body.carnet_validez ? String(body.carnet_validez) : null,
        String(body.seguridad_social || '').trim().toUpperCase(),
        String(body.numero_tsi ?? body.seguro_medico ?? '').trim(),
        String(body.grupo_sanguineo || '').trim().toUpperCase(),
        String(body.alergias || '').trim(),
        String(body.lugar_nacimiento || '').trim(),
        String(body.nacionalidad || '').trim(),
        String(body.sexo || '').trim(),
        String(body.telefono || '').trim(),
        String(body.email || '').trim(),
        String(body.direccion || '').trim(),
        String(body.ciudad || '').trim(),
        String(body.codigo_postal || '').trim(),
        String(body.notas || '').trim(),
        id
      );
      const updated = db.prepare('SELECT * FROM personas WHERE id = ?').get(id);
      res.json(updated);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('UNIQUE')) {
        res.status(409).json({ error: 'Ya existe otra persona con ese DNI.' });
        return;
      }
      res.status(500).json({ error: 'Error al actualizar la persona.' });
    }
  });

  app.post('/api/personas/:id/send-email', requireAuth(['editor', 'admin']), async (req: Request, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'ID inválido' });
      return;
    }
    try {
      const body = req.body || {};
      const rawTo = Array.isArray(body.to_emails)
        ? body.to_emails.map((s: unknown) => String(s || '').trim()).filter(Boolean)
        : String(body.to_emails || '')
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean);
      const fallbackCfg = rawTo.length === 0 ? getSmtpSettingsRow(db) : null;
      const toEmails =
        rawTo.length > 0
          ? rawTo
          : String(fallbackCfg?.recipients || '')
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean);

      const result = await sendPersonProfileEmail(db, DATA_DIR, id, {
        toEmails,
        includePersonal: body.include_personal !== false,
        includeExpirations: body.include_expirations !== false,
        includeMedical: body.include_medical !== false,
        includeVehicles: body.include_vehicles !== false,
        customMessage: body.custom_message ? String(body.custom_message) : undefined,
      });
      res.json(result);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error enviando ficha por correo.';
      res.status(400).json({ error: msg });
    }
  });

  app.delete('/api/personas/:id', requireAuth(['editor', 'admin']), (req: Request, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'ID inválido' });
      return;
    }
    const docs = db.prepare('SELECT archivo_url FROM documentos WHERE persona_id = ?').all(id) as Array<{
      archivo_url: string;
    }>;
    for (const d of docs) safeDeleteUpload(d.archivo_url);

    const multaDocs = db.prepare('SELECT archivo_url FROM multas WHERE persona_id = ?').all(id) as Array<{
      archivo_url: string | null;
    }>;
    for (const m of multaDocs) safeDeleteUpload(m.archivo_url);

    db.prepare('DELETE FROM personas WHERE id = ?').run(id);
    res.json({ deleted: true, id });
  });

  // =========================================================================
  // DOCUMENTOS CRUD + SUBIDA + RECORTE
  // =========================================================================
  app.get('/api/documentos', requireAuth(), (req: Request, res: Response) => {
    const personaId = Number(req.query.persona_id || 0);
    const vehiculoId = Number(req.query.vehiculo_id || 0);
    const tipo = String(req.query.tipo || '').trim();
    const q = String(req.query.q || '').trim();

    let sql = `
      SELECT d.*,
        p.nombre || ' ' || p.apellidos AS persona_nombre,
        p.dni AS persona_dni,
        v.matricula AS vehiculo_matricula,
        v.marca AS vehiculo_marca,
        v.modelo AS vehiculo_modelo
      FROM documentos d
      LEFT JOIN personas p ON p.id = d.persona_id
      LEFT JOIN vehiculos v ON v.id = d.vehiculo_id
      WHERE 1=1
    `;
    const params: Array<string | number> = [];

    if (personaId > 0) {
      sql += ' AND d.persona_id = ?';
      params.push(personaId);
    }
    if (vehiculoId > 0) {
      sql += ' AND d.vehiculo_id = ?';
      params.push(vehiculoId);
    }
    if (tipo && ALLOWED_TIPOS.has(tipo)) {
      sql += ' AND d.tipo = ?';
      params.push(tipo);
    }
    if (q) {
      sql += ' AND (d.titulo LIKE ? OR p.nombre LIKE ? OR p.apellidos LIKE ? OR p.dni LIKE ? OR v.matricula LIKE ? OR v.marca LIKE ? OR v.modelo LIKE ?)';
      const like = `%${q}%`;
      params.push(like, like, like, like, like, like, like);
    }

    sql += ' ORDER BY d.es_principal_dni DESC, d.id DESC';
    const docs = (db.prepare(sql).all(...params) as Array<Record<string, unknown>>).map(toPublicDoc);
    res.json(docs);
  });

  app.post(
    '/api/documentos',
    requireAuth(['editor', 'admin']),
    upload.single('archivo'),
    (req: Request, res: Response) => {
      const body = req.body || {};
      const rawPersonaId = Number(body.persona_id || 0);
      const rawVehiculoId = Number(body.vehiculo_id || 0);
      const personaId = Number.isInteger(rawPersonaId) && rawPersonaId > 0 ? rawPersonaId : null;
      const vehiculoId = Number.isInteger(rawVehiculoId) && rawVehiculoId > 0 ? rawVehiculoId : null;
      const titulo = String(body.titulo || '').trim();
      const tipoRaw = String(body.tipo || 'Otro').trim();
      const tipo = ALLOWED_TIPOS.has(tipoRaw) ? tipoRaw : 'Otro';
      const esPrincipal =
        personaId !== null &&
        (body.es_principal_dni === '1' || body.es_principal_dni === 'true' || body.es_principal_dni === true)
          ? 1
          : 0;

      if ((personaId === null && vehiculoId === null) || !titulo) {
        if (req.file) safeDeleteUpload('/uploads/' + req.file.filename);
        res.status(422).json({ error: 'Debes indicar una persona o vehículo y un título para el documento.' });
        return;
      }

      if (!req.file) {
        res.status(422).json({ error: 'Debes adjuntar un archivo de imagen o PDF.' });
        return;
      }

      if (personaId !== null) {
        const personaExists = db.prepare('SELECT id FROM personas WHERE id = ?').get(personaId);
        if (!personaExists) {
          safeDeleteUpload('/uploads/' + req.file.filename);
          res.status(404).json({ error: 'La persona seleccionada no existe.' });
          return;
        }
      }
      if (vehiculoId !== null) {
        const vehiculoExists = db.prepare('SELECT id FROM vehiculos WHERE id = ?').get(vehiculoId);
        if (!vehiculoExists) {
          safeDeleteUpload('/uploads/' + req.file.filename);
          res.status(404).json({ error: 'El vehículo seleccionado no existe.' });
          return;
        }
      }

      if (esPrincipal === 1 && personaId !== null) {
        db.prepare('UPDATE documentos SET es_principal_dni = 0 WHERE persona_id = ?').run(personaId);
      }

      const cropX = Math.max(0, Math.min(95, Number(body.crop_x ?? 0) || 0));
      const cropY = Math.max(0, Math.min(95, Number(body.crop_y ?? 0) || 0));
      const cropW = Math.max(5, Math.min(100, Number(body.crop_w ?? 100) || 100));
      const cropH = Math.max(5, Math.min(100, Number(body.crop_h ?? 100) || 100));
      const rotacion = normalizeRotationDeg(body.rotacion ?? 0);
      const avisoSilenciado =
        body.aviso_silenciado === '1' || body.aviso_silenciado === 'true' || body.aviso_silenciado === true ? 1 : 0;
      const fechaCaducidad = body.fecha_caducidad ? String(body.fecha_caducidad) : null;
      const previewSize = String(body.preview_size || (tipo === 'Pasaporte' ? 'passport' : tipo === 'DNI' ? 'card' : 'md')).slice(0, 16);

      const archivoUrl = `/uploads/${req.file.filename}`;
      const result = db
        .prepare(`
          INSERT INTO documentos (persona_id, vehiculo_id, titulo, tipo, es_principal_dni, archivo_url, nombre_archivo, mime_type, crop_x, crop_y, crop_w, crop_h, rotacion, pagina_pdf, preview_size, fecha_documento, fecha_caducidad, aviso_silenciado, notas)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `)
        .run(
          personaId,
          vehiculoId,
          titulo,
          tipo,
          esPrincipal,
          archivoUrl,
          req.file.originalname,
          req.file.mimetype,
          cropX,
          cropY,
          cropW,
          cropH,
          rotacion,
          1,
          previewSize,
          body.fecha_documento ? String(body.fecha_documento) : null,
          fechaCaducidad,
          avisoSilenciado,
          String(body.notas || '').trim()
        );

      if (avisoSilenciado === 1 && fechaCaducidad) {
        db.prepare(`
          INSERT INTO avisos_silenciados (item_key, target_date, motivo)
          VALUES (?, ?, ?)
          ON CONFLICT(item_key, target_date) DO UPDATE SET motivo = excluded.motivo
        `).run(`documento:${result.lastInsertRowid}`, fechaCaducidad.slice(0, 10), 'Silenciado al subir el documento');
      }

      const created = db
        .prepare(`
          SELECT d.*, p.nombre || ' ' || p.apellidos AS persona_nombre, p.dni AS persona_dni,
            v.matricula AS vehiculo_matricula, v.marca AS vehiculo_marca, v.modelo AS vehiculo_modelo
          FROM documentos d
          LEFT JOIN personas p ON p.id = d.persona_id
          LEFT JOIN vehiculos v ON v.id = d.vehiculo_id
          WHERE d.id = ?
        `)
        .get(result.lastInsertRowid) as Record<string, unknown>;
      res.status(201).json(toPublicDoc(created));
    }
  );

  app.patch('/api/documentos/:id/crop', requireAuth(['editor', 'admin']), (req: Request, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'ID inválido' });
      return;
    }
    const body = req.body || {};
    const cx = Math.max(0, Math.min(98, Number(body.crop_x ?? 0)));
    const cy = Math.max(0, Math.min(98, Number(body.crop_y ?? 0)));
    const cw = Math.max(2, Math.min(100 - cx, Number(body.crop_w ?? 100)));
    const ch = Math.max(2, Math.min(100 - cy, Number(body.crop_h ?? 100)));
    const rotacion = normalizeRotationDeg(body.rotacion ?? 0);
    const paginaPdf = Math.max(1, Number(body.pagina_pdf ?? 1) || 1);
    const previewSize = String(body.preview_size || 'md').slice(0, 16);

    db.prepare(
      'UPDATE documentos SET crop_x = ?, crop_y = ?, crop_w = ?, crop_h = ?, rotacion = ?, pagina_pdf = ?, preview_size = ? WHERE id = ?'
    ).run(cx, cy, cw, ch, rotacion, paginaPdf, previewSize, id);

    const updated = db
      .prepare(`
        SELECT d.*, p.nombre || ' ' || p.apellidos AS persona_nombre, p.dni AS persona_dni,
          v.matricula AS vehiculo_matricula, v.marca AS vehiculo_marca, v.modelo AS vehiculo_modelo
        FROM documentos d
        LEFT JOIN personas p ON p.id = d.persona_id
        LEFT JOIN vehiculos v ON v.id = d.vehiculo_id
        WHERE d.id = ?
      `)
      .get(id) as Record<string, unknown>;
    res.json(toPublicDoc(updated));
  });

  app.put('/api/documentos/:id', requireAuth(['editor', 'admin']), (req: Request, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'ID inválido' });
      return;
    }
    const body = req.body || {};
    const titulo = String(body.titulo || '').trim();
    const tipo = ALLOWED_TIPOS.has(String(body.tipo || '')) ? String(body.tipo) : 'Otro';

    if (!titulo) {
      res.status(422).json({ error: 'El título es obligatorio.' });
      return;
    }

    const current = db
      .prepare('SELECT persona_id, vehiculo_id, rotacion, preview_size, aviso_silenciado, fecha_caducidad FROM documentos WHERE id = ?')
      .get(id) as
      | {
          persona_id: number | null;
          vehiculo_id: number | null;
          rotacion: number;
          preview_size: string | null;
          aviso_silenciado: number | null;
          fecha_caducidad: string | null;
        }
      | undefined;
    if (!current) {
      res.status(404).json({ error: 'Documento no encontrado.' });
      return;
    }

    const personaId =
      body.persona_id !== undefined
        ? body.persona_id
          ? Number(body.persona_id)
          : null
        : current.persona_id;
    const vehiculoId =
      body.vehiculo_id !== undefined
        ? body.vehiculo_id
          ? Number(body.vehiculo_id)
          : null
        : current.vehiculo_id;

    if (personaId === null && vehiculoId === null) {
      res.status(422).json({ error: 'El documento debe estar asignado al menos a una persona o a un vehículo.' });
      return;
    }
    if (personaId !== null && !db.prepare('SELECT id FROM personas WHERE id = ?').get(personaId)) {
      res.status(404).json({ error: 'La persona seleccionada no existe.' });
      return;
    }
    if (vehiculoId !== null && !db.prepare('SELECT id FROM vehiculos WHERE id = ?').get(vehiculoId)) {
      res.status(404).json({ error: 'El vehículo seleccionado no existe.' });
      return;
    }

    const esPrincipal = personaId !== null && body.es_principal_dni ? 1 : 0;
    const rotacion = body.rotacion !== undefined ? normalizeRotationDeg(body.rotacion) : Number(current.rotacion || 0);
    const previewSize =
      body.preview_size !== undefined
        ? String(body.preview_size || 'md').slice(0, 16) || 'md'
        : String(current.preview_size || 'md');
    const avisoSilenciado =
      body.aviso_silenciado !== undefined ? (body.aviso_silenciado ? 1 : 0) : Number(current.aviso_silenciado || 0);
    const fechaCaducidad = body.fecha_caducidad ? String(body.fecha_caducidad) : null;

    if (esPrincipal === 1 && personaId !== null) {
      db.prepare('UPDATE documentos SET es_principal_dni = 0 WHERE persona_id = ?').run(personaId);
    }

    db.prepare(
      'UPDATE documentos SET persona_id = ?, vehiculo_id = ?, titulo = ?, tipo = ?, es_principal_dni = ?, fecha_documento = ?, fecha_caducidad = ?, aviso_silenciado = ?, preview_size = ?, rotacion = ?, notas = ? WHERE id = ?'
    ).run(
      personaId,
      vehiculoId,
      titulo,
      tipo,
      esPrincipal,
      body.fecha_documento ? String(body.fecha_documento) : null,
      fechaCaducidad,
      avisoSilenciado,
      previewSize,
      rotacion,
      String(body.notas || '').trim(),
      id
    );

    const itemKey = `documento:${id}`;
    if (body.aviso_silenciado !== undefined) {
      if (avisoSilenciado === 1 && fechaCaducidad) {
        db.prepare(`
          INSERT INTO avisos_silenciados (item_key, target_date, motivo)
          VALUES (?, ?, ?)
          ON CONFLICT(item_key, target_date) DO UPDATE SET motivo = excluded.motivo
        `).run(itemKey, fechaCaducidad.slice(0, 10), 'Silenciado desde parámetros del documento');
      } else if (avisoSilenciado === 0) {
        db.prepare('DELETE FROM avisos_silenciados WHERE item_key = ? OR item_key = ?').run(itemKey, `doc-${id}`);
      }
    }

    const updated = db
      .prepare(`
        SELECT d.*, p.nombre || ' ' || p.apellidos AS persona_nombre, p.dni AS persona_dni,
          v.matricula AS vehiculo_matricula, v.marca AS vehiculo_marca, v.modelo AS vehiculo_modelo
        FROM documentos d
        LEFT JOIN personas p ON p.id = d.persona_id
        LEFT JOIN vehiculos v ON v.id = d.vehiculo_id
        WHERE d.id = ?
      `)
      .get(id) as Record<string, unknown>;
    res.json(toPublicDoc(updated));
  });

  app.delete('/api/documentos/:id', requireAuth(['editor', 'admin']), (req: Request, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'ID inválido' });
      return;
    }
    const doc = db.prepare('SELECT archivo_url FROM documentos WHERE id = ?').get(id) as
      | { archivo_url: string }
      | undefined;
    if (doc) safeDeleteUpload(doc.archivo_url);
    db.prepare('DELETE FROM documentos WHERE id = ?').run(id);
    res.json({ deleted: true, id });
  });

  // =========================================================================
  // VEHÍCULOS CRUD
  // =========================================================================
  app.get('/api/vehiculos', requireAuth(), (req: Request, res: Response) => {
    const q = String(req.query.q || '').trim();
    let sql = `
      SELECT v.*,
        p.nombre || ' ' || p.apellidos AS persona_nombre,
        p.dni AS persona_dni,
        (SELECT COUNT(*) FROM multas m WHERE m.vehiculo_id = v.id) AS total_multas,
        (SELECT COUNT(*) FROM documentos d WHERE d.vehiculo_id = v.id) AS total_documentos
      FROM vehiculos v
      LEFT JOIN personas p ON p.id = v.persona_id
      WHERE 1=1
    `;
    const params: Array<string> = [];
    if (q) {
      const like = `%${q}%`;
      sql +=
        ' AND (v.matricula LIKE ? OR v.marca LIKE ? OR v.modelo LIKE ? OR v.bastidor LIKE ? OR p.nombre LIKE ? OR p.apellidos LIKE ?)';
      params.push(like, like, like, like, like, like);
    }
    sql += ' ORDER BY v.matricula ASC';
    res.json(db.prepare(sql).all(...params));
  });

  app.get('/api/vehiculos/:id', requireAuth(), (req: Request, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'ID inválido' });
      return;
    }
    const vehiculo = db
      .prepare(`
        SELECT v.*, p.nombre || ' ' || p.apellidos AS persona_nombre, p.dni AS persona_dni
        FROM vehiculos v
        LEFT JOIN personas p ON p.id = v.persona_id
        WHERE v.id = ?
      `)
      .get(id) as Record<string, unknown> | undefined;
    if (!vehiculo) {
      res.status(404).json({ error: 'Vehículo no encontrado' });
      return;
    }

    const documentos = (
      db
        .prepare(`
          SELECT d.*, p.nombre || ' ' || p.apellidos AS persona_nombre, p.dni AS persona_dni,
            v.matricula AS vehiculo_matricula, v.marca AS vehiculo_marca, v.modelo AS vehiculo_modelo
          FROM documentos d
          LEFT JOIN personas p ON p.id = d.persona_id
          LEFT JOIN vehiculos v ON v.id = d.vehiculo_id
          WHERE d.vehiculo_id = ?
          ORDER BY d.id DESC
        `)
        .all(id) as Array<Record<string, unknown>>
    ).map(toPublicDoc);

    const multas = (
      db
        .prepare(`
          SELECT m.*, p.nombre || ' ' || p.apellidos AS persona_nombre, p.dni AS persona_dni
          FROM multas m
          INNER JOIN personas p ON p.id = m.persona_id
          WHERE m.vehiculo_id = ?
          ORDER BY m.fecha_infraccion DESC, m.id DESC
        `)
        .all(id) as Array<Record<string, unknown>>
    ).map(toPublicMulta);

    res.json({ ...vehiculo, documentos, multas });
  });

  app.post('/api/vehiculos', requireAuth(['editor', 'admin']), (req: Request, res: Response) => {
    const body = req.body || {};
    const matricula = String(body.matricula || '').trim().toUpperCase();
    const marca = String(body.marca || '').trim();
    const modelo = String(body.modelo || '').trim();

    if (!matricula || !marca || !modelo) {
      res.status(422).json({ error: 'Matrícula, marca y modelo son obligatorios.' });
      return;
    }

    const personaId = body.persona_id ? Number(body.persona_id) : null;
    const estado = ALLOWED_ESTADOS_VEHICULO.has(String(body.estado || '')) ? String(body.estado) : 'Activo';

    try {
      const result = db
        .prepare(`
          INSERT INTO vehiculos (persona_id, matricula, marca, modelo, anio, color, bastidor, fecha_itv, fecha_seguro, seguro_compania, num_poliza, estado, notas)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `)
        .run(
          personaId,
          matricula,
          marca,
          modelo,
          body.anio ? Number(body.anio) : null,
          String(body.color || '').trim(),
          String(body.bastidor || '').trim().toUpperCase(),
          body.fecha_itv ? String(body.fecha_itv) : null,
          body.fecha_seguro ? String(body.fecha_seguro) : null,
          String(body.seguro_compania || '').trim(),
          String(body.num_poliza || '').trim().toUpperCase(),
          estado,
          String(body.notas || '').trim()
        );
      const created = db.prepare('SELECT * FROM vehiculos WHERE id = ?').get(result.lastInsertRowid);
      res.status(201).json(created);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('UNIQUE')) {
        res.status(409).json({ error: 'Ya existe un vehículo con esa matrícula.' });
        return;
      }
      res.status(500).json({ error: 'Error al registrar el vehículo.' });
    }
  });

  app.put('/api/vehiculos/:id', requireAuth(['editor', 'admin']), (req: Request, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'ID inválido' });
      return;
    }
    const body = req.body || {};
    const matricula = String(body.matricula || '').trim().toUpperCase();
    const marca = String(body.marca || '').trim();
    const modelo = String(body.modelo || '').trim();

    if (!matricula || !marca || !modelo) {
      res.status(422).json({ error: 'Matrícula, marca y modelo son obligatorios.' });
      return;
    }

    const personaId = body.persona_id ? Number(body.persona_id) : null;
    const estado = ALLOWED_ESTADOS_VEHICULO.has(String(body.estado || '')) ? String(body.estado) : 'Activo';

    try {
      db.prepare(`
        UPDATE vehiculos
        SET persona_id = ?, matricula = ?, marca = ?, modelo = ?, anio = ?, color = ?, bastidor = ?, fecha_itv = ?, fecha_seguro = ?, seguro_compania = ?, num_poliza = ?, estado = ?, notas = ?
        WHERE id = ?
      `).run(
        personaId,
        matricula,
        marca,
        modelo,
        body.anio ? Number(body.anio) : null,
        String(body.color || '').trim(),
        String(body.bastidor || '').trim().toUpperCase(),
        body.fecha_itv ? String(body.fecha_itv) : null,
        body.fecha_seguro ? String(body.fecha_seguro) : null,
        String(body.seguro_compania || '').trim(),
        String(body.num_poliza || '').trim().toUpperCase(),
        estado,
        String(body.notas || '').trim(),
        id
      );
      const updated = db.prepare('SELECT * FROM vehiculos WHERE id = ?').get(id);
      res.json(updated);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('UNIQUE')) {
        res.status(409).json({ error: 'Ya existe otro vehículo con esa matrícula.' });
        return;
      }
      res.status(500).json({ error: 'Error al actualizar el vehículo.' });
    }
  });

  app.delete('/api/vehiculos/:id', requireAuth(['editor', 'admin']), (req: Request, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'ID inválido' });
      return;
    }
    // Eliminar documentos exclusivos del vehículo (sin persona asociada) para no dejar huérfanos
    const orphanDocs = db
      .prepare('SELECT id, archivo_url FROM documentos WHERE vehiculo_id = ? AND persona_id IS NULL')
      .all(id) as Array<{ id: number; archivo_url: string }>;
    for (const d of orphanDocs) {
      safeDeleteUpload(d.archivo_url);
      db.prepare('DELETE FROM documentos WHERE id = ?').run(d.id);
    }

    db.prepare('DELETE FROM vehiculos WHERE id = ?').run(id);
    res.json({ deleted: true, id });
  });

  // =========================================================================
  // MULTAS CRUD + SUBIDA DE DOCUMENTO ASOCIADO (SIN DEUDA)
  // =========================================================================
  app.get('/api/multas', requireAuth(), (req: Request, res: Response) => {
    const q = String(req.query.q || '').trim();
    const estado = String(req.query.estado || '').trim();

    let sql = `
      SELECT m.*,
        p.nombre || ' ' || p.apellidos AS persona_nombre,
        p.dni AS persona_dni,
        v.matricula AS vehiculo_matricula,
        v.marca AS vehiculo_marca,
        v.modelo AS vehiculo_modelo
      FROM multas m
      INNER JOIN personas p ON p.id = m.persona_id
      LEFT JOIN vehiculos v ON v.id = m.vehiculo_id
      WHERE 1=1
    `;
    const params: Array<string> = [];

    if (estado && ALLOWED_ESTADOS_MULTA.has(estado)) {
      sql += ' AND m.estado = ?';
      params.push(estado);
    }
    if (q) {
      const like = `%${q}%`;
      sql +=
        ' AND (m.numero_expediente LIKE ? OR m.concepto LIKE ? OR m.lugar LIKE ? OR p.nombre LIKE ? OR p.apellidos LIKE ? OR v.matricula LIKE ?)';
      params.push(like, like, like, like, like, like);
    }

    sql += ' ORDER BY m.fecha_infraccion DESC, m.id DESC';
    const rows = (db.prepare(sql).all(...params) as Array<Record<string, unknown>>).map(toPublicMulta);
    res.json(rows);
  });

  app.post(
    '/api/multas',
    requireAuth(['editor', 'admin']),
    upload.single('archivo'),
    (req: Request, res: Response) => {
      const body = req.body || {};
      const personaId = Number(body.persona_id || 0);
      const numero = String(body.numero_expediente || '').trim().toUpperCase();
      const concepto = String(body.concepto || '').trim();
      const fechaInf = String(body.fecha_infraccion || '').trim();

      if (!Number.isInteger(personaId) || personaId <= 0 || !numero || !concepto || !fechaInf) {
        if (req.file) safeDeleteUpload('/uploads/' + req.file.filename);
        res.status(422).json({ error: 'Persona, expediente, concepto y fecha son obligatorios.' });
        return;
      }

      const vehiculoId = body.vehiculo_id ? Number(body.vehiculo_id) : null;
      const estado = ALLOWED_ESTADOS_MULTA.has(String(body.estado || '')) ? String(body.estado) : 'Pendiente';
      const archivoUrl = req.file ? `/uploads/${req.file.filename}` : null;

      const result = db
        .prepare(`
          INSERT INTO multas (persona_id, vehiculo_id, numero_expediente, concepto, fecha_infraccion, lugar, estado, archivo_url, nombre_archivo, mime_type, notas)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `)
        .run(
          personaId,
          vehiculoId,
          numero,
          concepto,
          fechaInf,
          String(body.lugar || '').trim(),
          estado,
          archivoUrl,
          req.file ? req.file.originalname : null,
          req.file ? req.file.mimetype : null,
          String(body.notas || '').trim()
        );

      const created = db.prepare('SELECT * FROM multas WHERE id = ?').get(result.lastInsertRowid) as Record<
        string,
        unknown
      >;
      res.status(201).json(toPublicMulta(created));
    }
  );

  app.put(
    '/api/multas/:id',
    requireAuth(['editor', 'admin']),
    upload.single('archivo'),
    (req: Request, res: Response) => {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        if (req.file) safeDeleteUpload('/uploads/' + req.file.filename);
        res.status(400).json({ error: 'ID inválido' });
        return;
      }
      const body = req.body || {};
      const personaId = Number(body.persona_id || 0);
      const numero = String(body.numero_expediente || '').trim().toUpperCase();
      const concepto = String(body.concepto || '').trim();
      const fechaInf = String(body.fecha_infraccion || '').trim();

      if (!Number.isInteger(personaId) || personaId <= 0 || !numero || !concepto || !fechaInf) {
        if (req.file) safeDeleteUpload('/uploads/' + req.file.filename);
        res.status(422).json({ error: 'Campos obligatorios incompletos.' });
        return;
      }

      const existing = db.prepare('SELECT archivo_url, nombre_archivo, mime_type FROM multas WHERE id = ?').get(id) as
        | { archivo_url: string | null; nombre_archivo: string | null; mime_type: string | null }
        | undefined;
      if (!existing) {
        if (req.file) safeDeleteUpload('/uploads/' + req.file.filename);
        res.status(404).json({ error: 'Multa no encontrada.' });
        return;
      }

      let archivoUrl = existing.archivo_url;
      let nombreArchivo = existing.nombre_archivo;
      let mimeType = existing.mime_type;

      if (req.file) {
        safeDeleteUpload(existing.archivo_url);
        archivoUrl = `/uploads/${req.file.filename}`;
        nombreArchivo = req.file.originalname;
        mimeType = req.file.mimetype;
      }

      const vehiculoId = body.vehiculo_id ? Number(body.vehiculo_id) : null;
      const estado = ALLOWED_ESTADOS_MULTA.has(String(body.estado || '')) ? String(body.estado) : 'Pendiente';

      db.prepare(`
        UPDATE multas
        SET persona_id = ?, vehiculo_id = ?, numero_expediente = ?, concepto = ?, fecha_infraccion = ?, lugar = ?, estado = ?, archivo_url = ?, nombre_archivo = ?, mime_type = ?, notas = ?
        WHERE id = ?
      `).run(
        personaId,
        vehiculoId,
        numero,
        concepto,
        fechaInf,
        String(body.lugar || '').trim(),
        estado,
        archivoUrl,
        nombreArchivo,
        mimeType,
        String(body.notas || '').trim(),
        id
      );

      const updated = db.prepare('SELECT * FROM multas WHERE id = ?').get(id) as Record<string, unknown>;
      res.json(toPublicMulta(updated));
    }
  );

  app.patch('/api/multas/:id/estado', requireAuth(['editor', 'admin']), (req: Request, res: Response) => {
    const id = Number(req.params.id);
    const estado = String(req.body?.estado || '');
    if (!Number.isInteger(id) || id <= 0 || !ALLOWED_ESTADOS_MULTA.has(estado)) {
      res.status(400).json({ error: 'Estado o ID inválido' });
      return;
    }
    db.prepare('UPDATE multas SET estado = ? WHERE id = ?').run(estado, id);
    const updated = db.prepare('SELECT * FROM multas WHERE id = ?').get(id) as Record<string, unknown>;
    res.json(toPublicMulta(updated));
  });

  app.delete('/api/multas/:id', requireAuth(['editor', 'admin']), (req: Request, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'ID inválido' });
      return;
    }
    const row = db.prepare('SELECT archivo_url FROM multas WHERE id = ?').get(id) as
      | { archivo_url: string | null }
      | undefined;
    if (row) safeDeleteUpload(row.archivo_url);
    db.prepare('DELETE FROM multas WHERE id = ?').run(id);
    res.json({ deleted: true, id });
  });

  // =========================================================================
  // UBUNTU SERVER PHP KIT (SOLO ADMIN)
  // =========================================================================
  const kitFiles = [
    'install.sh',
    'update.sh',
    'backup.sh',
    'schema.sql',
    'config/config.example.php',
    'config/db.php',
    'config/smtp.php',
    'config/reminders.php',
    'cli/send_reminders.php',
    'migrations/migrate.php',
    'apache/mdf.conf',
    'public/.htaccess',
    'public/api.php',
    'api/router.php',
    'api/auth.php',
    'api/stats.php',
    'api/usuarios.php',
    'api/personas.php',
    'api/documentos.php',
    'api/vehiculos.php',
    'api/multas.php',
    'api/recordatorios.php',
    'api/vencimientos.php',
    'api/smtp.php',
    'api/files.php',
    'api/system.php',
  ];

  app.get('/api/ubuntu-kit', requireAuth(['admin']), (_req: Request, res: Response) => {
    const files = kitFiles.map((rel) => {
      const full = ['install.sh', 'update.sh', 'backup.sh'].includes(rel)
        ? path.resolve(ROOT_DIR, rel)
        : path.resolve(UBUNTU_KIT_DIR, rel);
      const content = fs.existsSync(full) ? fs.readFileSync(full, 'utf8') : '';
      return { path: rel, content };
    });
    res.json({ files });
  });

  app.get('/api/ubuntu-kit/bundle', requireAuth(['admin']), (_req: Request, res: Response) => {
    const lines: string[] = [
      '#!/usr/bin/env bash',
      'set -euo pipefail',
      '',
      '# Paquete autodesplegable MDF para Ubuntu Server (PHP + MariaDB + Apache2)',
      'WORK_DIR="/tmp/mdf_setup_$$"',
      'mkdir -p "${WORK_DIR}/config" "${WORK_DIR}/api" "${WORK_DIR}/cli" "${WORK_DIR}/migrations" "${WORK_DIR}/apache" "${WORK_DIR}/public"',
      'trap \'rm -rf "${WORK_DIR}"\' EXIT',
      '',
    ];

    for (const rel of kitFiles) {
      const full = ['install.sh', 'update.sh', 'backup.sh'].includes(rel)
        ? path.resolve(ROOT_DIR, rel)
        : path.resolve(UBUNTU_KIT_DIR, rel);
      if (!fs.existsSync(full)) continue;
      const content = fs.readFileSync(full, 'utf8');
      const marker = 'MDF_EOF_' + crypto.randomBytes(6).toString('hex').toUpperCase();
      lines.push(`cat <<'${marker}' > "\${WORK_DIR}/${rel}"`);
      lines.push(content.replace(/\r\n/g, '\n'));
      lines.push(marker);
      lines.push('');
    }

    lines.push('chmod +x "${WORK_DIR}/install.sh"');
    lines.push('bash "${WORK_DIR}/install.sh"');

    res.setHeader('Content-Type', 'application/x-sh; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="instalar_mdf_ubuntu.sh"');
    res.send(lines.join('\n'));
  });

  app.use('/api', (err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const msg = err instanceof Error ? err.message : 'Error interno del servidor';
    res.status(400).json({ error: msg });
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(ROOT_DIR, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  // Planificador automático de recordatorios SMTP en segundo plano (cada 6h)
  const runAutoReminders = () => {
    dispatchDueReminders(db, DATA_DIR, false).catch(() => {
      // Fallo silenciado en ejecución automática; visible en estado SMTP de administración
    });
  };
  const startupTimer = setTimeout(runAutoReminders, 15000);
  startupTimer.unref();
  const periodicTimer = setInterval(runAutoReminders, 6 * 60 * 60 * 1000);
  periodicTimer.unref();

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`MDF — Archivo Familiar escuchando en http://0.0.0.0:${PORT}`);
  });
}

startServer();
