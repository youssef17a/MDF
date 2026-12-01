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

// 1. Aplicar esquema base idempotente
$schemaPath = dirname(__DIR__) . '/schema.sql';
if (is_file($schemaPath)) {
    $sql = file_get_contents($schemaPath);
    if ($sql !== false) {
        $statements = array_filter(array_map('trim', explode(';', $sql)));
        foreach ($statements as $stmt) {
            if ($stmt !== '' && !str_starts_with($stmt, '--')) {
                $pdo->exec($stmt);
            }
        }
    }
}

// 2. Migraciones incrementales seguras sobre tablas existentes
$hasColumn = function (string $table, string $col) use ($pdo, $dbName): bool {
    $q = $pdo->prepare('
        SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS
        WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND COLUMN_NAME = ?
    ');
    $q->execute([$dbName, $table, $col]);
    return (int) $q->fetchColumn() > 0;
};

// Permitir documentos vinculados solo a un vehículo (persona_id opcional)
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

// Asegurar ENUM completo de tipos de documento
$pdo->exec("
    ALTER TABLE documentos
    MODIFY COLUMN tipo ENUM('DNI', 'Pasaporte', 'Carnet Conducir', 'Declaración', 'Permiso Circulación', 'ITV / Ficha Técnica', 'Seguro', 'Contrato', 'Multa PDF', 'Otro') NOT NULL DEFAULT 'Otro'
");

echo "[OK] Migración de MariaDB completada sin pérdida de datos.\n";
