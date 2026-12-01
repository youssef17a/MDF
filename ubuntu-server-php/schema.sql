-- Esquema MariaDB / MySQL para MDF (Ubuntu Server 26.04 LTS)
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
  dni VARCHAR(32) NOT NULL UNIQUE,
  num_soporte VARCHAR(40) NULL,
  fecha_nacimiento DATE NULL,
  fecha_validez DATE NULL,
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

CREATE TABLE IF NOT EXISTS documentos (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  persona_id INT UNSIGNED NULL,
  vehiculo_id INT UNSIGNED NULL,
  titulo VARCHAR(180) NOT NULL,
  tipo ENUM('DNI', 'Pasaporte', 'Carnet Conducir', 'Declaración', 'Permiso Circulación', 'ITV / Ficha Técnica', 'Seguro', 'Contrato', 'Multa PDF', 'Otro') NOT NULL DEFAULT 'Otro',
  es_principal_dni TINYINT(1) NOT NULL DEFAULT 0,
  archivo_url VARCHAR(500) NOT NULL,
  nombre_archivo VARCHAR(255) NULL,
  mime_type VARCHAR(120) NULL,
  crop_x DECIMAL(6,2) NOT NULL DEFAULT 0.00,
  crop_y DECIMAL(6,2) NOT NULL DEFAULT 0.00,
  crop_w DECIMAL(6,2) NOT NULL DEFAULT 100.00,
  crop_h DECIMAL(6,2) NOT NULL DEFAULT 100.00,
  rotacion SMALLINT NOT NULL DEFAULT 0,
  pagina_pdf SMALLINT UNSIGNED NOT NULL DEFAULT 1,
  preview_size VARCHAR(16) NOT NULL DEFAULT 'md',
  fecha_documento DATE NULL,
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
  seguro_compania VARCHAR(120) NULL,
  estado ENUM('Activo', 'Baja temporal', 'Vendido') NOT NULL DEFAULT 'Activo',
  notas TEXT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_vehiculos_persona
    FOREIGN KEY (persona_id) REFERENCES personas(id)
    ON DELETE SET NULL,
  INDEX idx_vehiculos_persona (persona_id),
  INDEX idx_vehiculos_matricula (matricula)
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
