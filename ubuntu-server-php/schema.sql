-- Esquema MariaDB / MySQL para MDF — Archivo Familiar (Ubuntu Server 26.04 LTS)
-- Idempotente: conserva datos existentes si se vuelve a ejecutar

CREATE TABLE IF NOT EXISTS usuarios (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  username VARCHAR(80) NOT NULL UNIQUE,
  nombre_completo VARCHAR(160) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  rol ENUM('consulta', 'editor', 'admin') NOT NULL DEFAULT 'consulta',
  activo TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS sesiones (
  token_hash CHAR(64) PRIMARY KEY,
  usuario_id INT UNSIGNED NOT NULL,
  expires_at DATETIME NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_sesiones_usuario
    FOREIGN KEY (usuario_id) REFERENCES usuarios(id)
    ON DELETE CASCADE,
  INDEX idx_sesiones_exp (expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS login_intentos (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  ip_address VARCHAR(45) NOT NULL,
  username VARCHAR(80) NOT NULL,
  attempted_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_login_ip_user (ip_address, username, attempted_at),
  INDEX idx_login_ip (ip_address, attempted_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS personas (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  nombre VARCHAR(120) NOT NULL,
  apellidos VARCHAR(160) NOT NULL,
  parentesco VARCHAR(60) NULL,
  dni VARCHAR(32) NOT NULL UNIQUE,
  num_soporte VARCHAR(40) NULL,
  fecha_nacimiento DATE NULL,
  fecha_validez DATE NULL,
  pasaporte_num VARCHAR(40) NULL,
  pasaporte_validez DATE NULL,
  carnet_validez DATE NULL,
  seguridad_social VARCHAR(50) NULL,
  seguro_medico VARCHAR(120) NULL,
  grupo_sanguineo VARCHAR(16) NULL,
  alergias TEXT NULL,
  lugar_nacimiento VARCHAR(160) NULL,
  nacionalidad VARCHAR(80) NULL,
  sexo VARCHAR(20) NULL,
  telefono VARCHAR(40) NULL,
  email VARCHAR(160) NULL,
  direccion VARCHAR(255) NULL,
  ciudad VARCHAR(120) NULL,
  codigo_postal VARCHAR(20) NULL,
  notas TEXT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_personas_apellidos (apellidos),
  INDEX idx_personas_dni (dni)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS vehiculos (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  persona_id INT UNSIGNED NULL,
  matricula VARCHAR(32) NOT NULL UNIQUE,
  marca VARCHAR(100) NOT NULL,
  modelo VARCHAR(120) NOT NULL,
  anio SMALLINT UNSIGNED NULL,
  color VARCHAR(60) NULL,
  bastidor VARCHAR(64) NULL,
  fecha_itv DATE NULL,
  fecha_seguro DATE NULL,
  seguro_compania VARCHAR(120) NULL,
  num_poliza VARCHAR(80) NULL,
  estado ENUM('Activo', 'Baja temporal', 'Vendido') NOT NULL DEFAULT 'Activo',
  notas TEXT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_vehiculos_persona
    FOREIGN KEY (persona_id) REFERENCES personas(id)
    ON DELETE SET NULL,
  INDEX idx_vehiculos_persona (persona_id),
  INDEX idx_vehiculos_matricula (matricula)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS documentos (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  persona_id INT UNSIGNED NULL,
  vehiculo_id INT UNSIGNED NULL,
  titulo VARCHAR(180) NOT NULL,
  tipo ENUM('DNI', 'Pasaporte', 'Carnet Conducir', 'Tarjeta Sanitaria', 'Libro Familia', 'Declaración', 'Hacienda', 'Generalitat', 'Ministerio del Interior', 'Aduanas', 'Permiso Circulación', 'ITV / Ficha Técnica', 'Seguro', 'Factura / Garantía', 'Contrato', 'Multa PDF', 'Otro') NOT NULL DEFAULT 'Otro',
  es_principal_dni TINYINT(1) NOT NULL DEFAULT 0,
  archivo_url VARCHAR(500) NOT NULL,
  nombre_archivo VARCHAR(255) NULL,
  mime_type VARCHAR(120) NULL,
  crop_x DECIMAL(6,2) NOT NULL DEFAULT 0.00,
  crop_y DECIMAL(6,2) NOT NULL DEFAULT 0.00,
  crop_w DECIMAL(6,2) NOT NULL DEFAULT 100.00,
  crop_h DECIMAL(6,2) NOT NULL DEFAULT 100.00,
  rotacion DECIMAL(6,2) NOT NULL DEFAULT 0.00,
  pagina_pdf SMALLINT UNSIGNED NOT NULL DEFAULT 1,
  preview_size VARCHAR(16) NOT NULL DEFAULT 'md',
  fecha_documento DATE NULL,
  fecha_caducidad DATE NULL,
  aviso_silenciado TINYINT(1) NOT NULL DEFAULT 0,
  notas TEXT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_documentos_persona
    FOREIGN KEY (persona_id) REFERENCES personas(id)
    ON DELETE CASCADE,
  CONSTRAINT fk_documentos_vehiculo
    FOREIGN KEY (vehiculo_id) REFERENCES vehiculos(id)
    ON DELETE SET NULL,
  INDEX idx_documentos_persona (persona_id),
  INDEX idx_documentos_vehiculo (vehiculo_id),
  INDEX idx_documentos_tipo (tipo)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS multas (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  persona_id INT UNSIGNED NOT NULL,
  vehiculo_id INT UNSIGNED NULL,
  numero_expediente VARCHAR(80) NOT NULL,
  concepto VARCHAR(255) NOT NULL,
  fecha_infraccion DATE NOT NULL,
  lugar VARCHAR(200) NULL,
  estado ENUM('Pendiente', 'Gestionada', 'Pagada', 'Recurrida') NOT NULL DEFAULT 'Pendiente',
  archivo_url VARCHAR(500) NULL,
  nombre_archivo VARCHAR(255) NULL,
  mime_type VARCHAR(120) NULL,
  notas TEXT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_multas_persona
    FOREIGN KEY (persona_id) REFERENCES personas(id)
    ON DELETE CASCADE,
  CONSTRAINT fk_multas_vehiculo
    FOREIGN KEY (vehiculo_id) REFERENCES vehiculos(id)
    ON DELETE SET NULL,
  INDEX idx_multas_persona (persona_id),
  INDEX idx_multas_vehiculo (vehiculo_id),
  INDEX idx_multas_estado (estado)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS recordatorios (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  titulo VARCHAR(180) NOT NULL,
  categoria VARCHAR(60) NOT NULL DEFAULT 'Hogar',
  persona_id INT UNSIGNED NULL,
  vehiculo_id INT UNSIGNED NULL,
  fecha_vencimiento DATE NOT NULL,
  avisar_dias_antes SMALLINT UNSIGNED NOT NULL DEFAULT 7,
  recurrente ENUM('ninguno', 'mensual', 'anual') NOT NULL DEFAULT 'ninguno',
  completado TINYINT(1) NOT NULL DEFAULT 0,
  notas TEXT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_recordatorios_persona
    FOREIGN KEY (persona_id) REFERENCES personas(id)
    ON DELETE SET NULL,
  CONSTRAINT fk_recordatorios_vehiculo
    FOREIGN KEY (vehiculo_id) REFERENCES vehiculos(id)
    ON DELETE SET NULL,
  INDEX idx_recordatorios_fecha (fecha_vencimiento, completado)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS smtp_config (
  id TINYINT UNSIGNED PRIMARY KEY,
  enabled TINYINT(1) NOT NULL DEFAULT 0,
  host VARCHAR(255) NOT NULL DEFAULT '',
  port SMALLINT UNSIGNED NOT NULL DEFAULT 587,
  encryption VARCHAR(16) NOT NULL DEFAULT 'tls',
  username VARCHAR(255) NOT NULL DEFAULT '',
  password_enc TEXT NULL,
  from_email VARCHAR(255) NOT NULL DEFAULT '',
  from_name VARCHAR(160) NOT NULL DEFAULT 'MDF — Archivo Familiar',
  recipients TEXT NULL,
  days_before SMALLINT UNSIGNED NOT NULL DEFAULT 7,
  send_on_expiry_day TINYINT(1) NOT NULL DEFAULT 1,
  notify_affected_person TINYINT(1) NOT NULL DEFAULT 1,
  notify_birthdays TINYINT(1) NOT NULL DEFAULT 1,
  last_run_at DATETIME NULL,
  last_status VARCHAR(40) NULL,
  last_message TEXT NULL,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO smtp_config (id, enabled, port, encryption, from_name, days_before, send_on_expiry_day, notify_affected_person, notify_birthdays)
VALUES (1, 0, 587, 'tls', 'MDF — Archivo Familiar', 7, 1, 1, 1);

CREATE TABLE IF NOT EXISTS notificaciones_enviadas (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  item_key VARCHAR(120) NOT NULL,
  target_date DATE NOT NULL,
  milestone VARCHAR(24) NOT NULL DEFAULT 'advance',
  sent_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uniq_notif (item_key, target_date, milestone)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS avisos_silenciados (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  item_key VARCHAR(120) NOT NULL,
  target_date DATE NOT NULL,
  motivo VARCHAR(255) NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uniq_silenciado (item_key, target_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
