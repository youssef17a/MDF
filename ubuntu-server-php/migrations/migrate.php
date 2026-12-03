<?php
declare(strict_types=1);

if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    exit('Acceso denegado');
}

require_once dirname(__DIR__) . '/config/db.php';

$pdo = get_db();
$cfg = load_mdf_config();
$dbName = (string) ($cfg['db']['name'] ?? 'mdf_db');

// 1. Aplicar esquema base idempotente (crea tablas nuevas si no existen)
$schemaPath = dirname(__DIR__) . '/schema.sql';
if (is_file($schemaPath)) {
    $sql = file_get_contents($schemaPath);
    if ($sql !== false) {
        $statements = array_filter(array_map('trim', explode(';', $sql)));
        foreach ($statements as $stmt) {
            // Eliminar comentarios iniciales antes de ejecutar
            $clean = preg_replace('/^\s*--.*$/m', '', $stmt);
            $clean = trim((string) $clean);
            if ($clean !== '') {
                $pdo->exec($clean);
            }
        }
    }
}

// 2. Migraciones incrementales seguras sobre tablas existentes (sin destruir datos)
$hasColumn = function (string $table, string $col) use ($pdo, $dbName): bool {
    $q = $pdo->prepare('
        SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS
        WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND COLUMN_NAME = ?
    ');
    $q->execute([$dbName, $table, $col]);
    return (int) $q->fetchColumn() > 0;
};

// Personas: parentesco, pasaporte, carnet conducir y datos médicos familiares
if (!$hasColumn('personas', 'parentesco')) {
    $pdo->exec('ALTER TABLE personas ADD COLUMN parentesco VARCHAR(60) NULL AFTER apellidos');
}
if (!$hasColumn('personas', 'pasaporte_num')) {
    $pdo->exec('ALTER TABLE personas ADD COLUMN pasaporte_num VARCHAR(40) NULL AFTER fecha_validez');
}
if (!$hasColumn('personas', 'pasaporte_validez')) {
    $pdo->exec('ALTER TABLE personas ADD COLUMN pasaporte_validez DATE NULL AFTER pasaporte_num');
}
if (!$hasColumn('personas', 'carnet_validez')) {
    $pdo->exec('ALTER TABLE personas ADD COLUMN carnet_validez DATE NULL AFTER pasaporte_validez');
}
if (!$hasColumn('personas', 'seguridad_social')) {
    $pdo->exec('ALTER TABLE personas ADD COLUMN seguridad_social VARCHAR(50) NULL AFTER carnet_validez');
}
if (!$hasColumn('personas', 'seguro_medico')) {
    $pdo->exec('ALTER TABLE personas ADD COLUMN seguro_medico VARCHAR(120) NULL AFTER seguridad_social');
}
if (!$hasColumn('personas', 'grupo_sanguineo')) {
    $pdo->exec('ALTER TABLE personas ADD COLUMN grupo_sanguineo VARCHAR(16) NULL AFTER seguro_medico');
}
if (!$hasColumn('personas', 'alergias')) {
    $pdo->exec('ALTER TABLE personas ADD COLUMN alergias TEXT NULL AFTER grupo_sanguineo');
}

// Vehículos: vencimiento del seguro y número de póliza
if (!$hasColumn('vehiculos', 'fecha_seguro')) {
    $pdo->exec('ALTER TABLE vehiculos ADD COLUMN fecha_seguro DATE NULL AFTER fecha_itv');
}
if (!$hasColumn('vehiculos', 'num_poliza')) {
    $pdo->exec('ALTER TABLE vehiculos ADD COLUMN num_poliza VARCHAR(80) NULL AFTER seguro_compania');
}

// Documentos: persona_id opcional, vehiculo_id, paginación PDF, tamaño y fecha de caducidad
$pdo->exec('ALTER TABLE documentos MODIFY COLUMN persona_id INT UNSIGNED NULL');

if (!$hasColumn('documentos', 'vehiculo_id')) {
    $pdo->exec('ALTER TABLE documentos ADD COLUMN vehiculo_id INT UNSIGNED NULL AFTER persona_id');
    $pdo->exec('ALTER TABLE documentos ADD INDEX idx_documentos_vehiculo (vehiculo_id)');
    $pdo->exec('ALTER TABLE documentos ADD CONSTRAINT fk_documentos_vehiculo FOREIGN KEY (vehiculo_id) REFERENCES vehiculos(id) ON DELETE SET NULL');
}
if (!$hasColumn('documentos', 'pagina_pdf')) {
    $pdo->exec('ALTER TABLE documentos ADD COLUMN pagina_pdf SMALLINT UNSIGNED NOT NULL DEFAULT 1 AFTER rotacion');
}
if (!$hasColumn('documentos', 'preview_size')) {
    $pdo->exec("ALTER TABLE documentos ADD COLUMN preview_size VARCHAR(16) NOT NULL DEFAULT 'md' AFTER pagina_pdf");
}
if (!$hasColumn('documentos', 'fecha_caducidad')) {
    $pdo->exec('ALTER TABLE documentos ADD COLUMN fecha_caducidad DATE NULL AFTER fecha_documento');
}
if (!$hasColumn('documentos', 'aviso_silenciado')) {
    $pdo->exec('ALTER TABLE documentos ADD COLUMN aviso_silenciado TINYINT(1) NOT NULL DEFAULT 0 AFTER fecha_caducidad');
}

// Permitir rotación en grados exactos (con decimales) y ampliar ENUM de tipos de documento
$pdo->exec('ALTER TABLE documentos MODIFY COLUMN rotacion DECIMAL(6,2) NOT NULL DEFAULT 0.00');
$pdo->exec("
    ALTER TABLE documentos
    MODIFY COLUMN tipo ENUM('DNI', 'Pasaporte', 'Carnet Conducir', 'Tarjeta Sanitaria', 'Libro Familia', 'Declaración', 'Hacienda', 'Generalitat', 'Ministerio del Interior', 'Aduanas', 'Permiso Circulación', 'ITV / Ficha Técnica', 'Seguro', 'Factura / Garantía', 'Contrato', 'Multa PDF', 'Otro') NOT NULL DEFAULT 'Otro'
");

// SMTP: aviso a la persona afectada y avisos de cumpleaños
if (!$hasColumn('smtp_config', 'notify_affected_person')) {
    $pdo->exec('ALTER TABLE smtp_config ADD COLUMN notify_affected_person TINYINT(1) NOT NULL DEFAULT 1 AFTER send_on_expiry_day');
}
if (!$hasColumn('smtp_config', 'notify_birthdays')) {
    $pdo->exec('ALTER TABLE smtp_config ADD COLUMN notify_birthdays TINYINT(1) NOT NULL DEFAULT 1 AFTER notify_affected_person');
}

// Asegurar fila única de configuración SMTP
$pdo->exec("
    INSERT IGNORE INTO smtp_config (id, enabled, port, encryption, from_name, days_before, send_on_expiry_day, notify_affected_person, notify_birthdays)
    VALUES (1, 0, 587, 'tls', 'MDF — Archivo Familiar', 7, 1, 1, 1)
");

echo "[OK] Migración de MariaDB completada sin pérdida de datos.\n";
