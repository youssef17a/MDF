<?php
declare(strict_types=1);

require_once dirname(__DIR__) . '/config/db.php';

$pdo = get_db();
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

if ($method !== 'GET') {
    json_error('Método no permitido', 405);
}

// Descarga y visualización estrictamente autenticadas
require_auth($pdo, ['consulta', 'editor', 'admin']);

$kind = $routeAction ?? ($_GET['tipo'] ?? '');
$id = $routeId ?? (isset($_GET['id']) && ctype_digit((string) $_GET['id']) ? (int) $_GET['id'] : 0);

if ($id <= 0 || !in_array($kind, ['documento', 'multa'], true)) {
    json_error('Solicitud de archivo inválida', 400);
}

if ($kind === 'documento') {
    $stmt = $pdo->prepare('SELECT archivo_url, nombre_archivo, mime_type FROM documentos WHERE id = ? LIMIT 1');
} else {
    $stmt = $pdo->prepare('SELECT archivo_url, nombre_archivo, mime_type FROM multas WHERE id = ? LIMIT 1');
}
$stmt->execute([$id]);
$row = $stmt->fetch();

if (!$row || empty($row['archivo_url'])) {
    json_error('Archivo no encontrado.', 404);
}

$storageBase = realpath(get_storage_dir());
if (!$storageBase) {
    json_error('Almacenamiento no disponible.', 500);
}

$baseName = basename(ltrim((string) $row['archivo_url'], '/'));
$target = realpath($storageBase . DIRECTORY_SEPARATOR . $baseName);

if (!$target || !str_starts_with($target, $storageBase . DIRECTORY_SEPARATOR) || !is_file($target)) {
    json_error('El archivo físico no existe en el almacenamiento privado.', 404);
}

$mime = (string) ($row['mime_type'] ?: 'application/octet-stream');
$fallbackName = $kind === 'documento' ? 'documento' : 'multa';
$safeName = str_replace(['"', "\r", "\n"], '', (string) ($row['nombre_archivo'] ?: $fallbackName));
$disposition = (($_GET['download'] ?? '') === '1') ? 'attachment' : 'inline';

header('X-Content-Type-Options: nosniff');
header('Cache-Control: private, no-store');
header('Content-Type: ' . $mime);
header('Content-Disposition: ' . $disposition . '; filename="' . $safeName . '"');
header('Content-Length: ' . (string) filesize($target));

readfile($target);
exit;
