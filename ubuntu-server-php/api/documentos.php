<?php
declare(strict_types=1);

require_once __DIR__ . '/../config/db.php';

$pdo = get_db();
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

const ALLOWED_TIPOS = ['DNI', 'Pasaporte', 'Carnet Conducir', 'Declaración', 'Permiso Circulación', 'Seguro', 'Contrato', 'Multa PDF', 'Otro'];
const ALLOWED_MIMES = [
    'image/jpeg'      => 'jpg',
    'image/png'       => 'png',
    'image/webp'      => 'webp',
    'application/pdf' => 'pdf',
];

try {
    if ($method === 'GET') {
        require_auth($pdo, ['consulta', 'editor', 'admin']);
        $personaId = isset($_GET['persona_id']) ? (int) $_GET['persona_id'] : 0;
        $tipo = trim((string) ($_GET['tipo'] ?? ''));

        $sql = '
            SELECT d.*, CONCAT(p.nombre, " ", p.apellidos) AS persona_nombre, p.dni AS persona_dni
            FROM documentos d
            INNER JOIN personas p ON p.id = d.persona_id
            WHERE 1=1
        ';
        $params = [];

        if ($personaId > 0) {
            $sql .= ' AND d.persona_id = ?';
            $params[] = $personaId;
        }
        if ($tipo !== '' && in_array($tipo, ALLOWED_TIPOS, true)) {
            $sql .= ' AND d.tipo = ?';
            $params[] = $tipo;
        }

        $sql .= ' ORDER BY d.es_principal_dni DESC, d.created_at DESC, d.id DESC';
        $stmt = $pdo->prepare($sql);
        $stmt->execute($params);
        json_response($stmt->fetchAll());
    }

    require_auth($pdo, ['editor', 'admin']);

    if ($method === 'POST') {
        $personaId = (int) ($_POST['persona_id'] ?? 0);
        $titulo = trim((string) ($_POST['titulo'] ?? ''));
        $tipo = trim((string) ($_POST['tipo'] ?? 'Otro'));
        $esPrincipalDni = !empty($_POST['es_principal_dni']) ? 1 : 0;
        $fechaDoc = trim((string) ($_POST['fecha_documento'] ?? ''));
        $notas = trim((string) ($_POST['notas'] ?? ''));

        if ($personaId <= 0 || $titulo === '') {
            json_error('Persona y título son obligatorios', 422);
        }
        if (!in_array($tipo, ALLOWED_TIPOS, true)) {
            $tipo = 'Otro';
        }
        if (!isset($_FILES['archivo']) || ($_FILES['archivo']['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK) {
            json_error('Archivo adjunto obligatorio o error al subir', 422);
        }

        $tmpPath = $_FILES['archivo']['tmp_name'];
        $finfo = new finfo(FILEINFO_MIME_TYPE);
        $mime = $finfo->file($tmpPath) ?: '';
        if (!isset(ALLOWED_MIMES[$mime])) {
            json_error('Formato no admitido. Solo JPG, PNG, WEBP o PDF.', 415);
        }

        $uploadsDir = dirname(__DIR__) . '/uploads';
        if (!is_dir($uploadsDir)) {
            mkdir($uploadsDir, 0750, true);
        }

        $ext = ALLOWED_MIMES[$mime];
        $safeName = sprintf('doc_%d_%s.%s', $personaId, bin2hex(random_bytes(8)), $ext);
        $destPath = $uploadsDir . '/' . $safeName;

        if (!move_uploaded_file($tmpPath, $destPath)) {
            json_error('No se pudo guardar el archivo en el servidor', 500);
        }

        if ($esPrincipalDni === 1) {
            $clear = $pdo->prepare('UPDATE documentos SET es_principal_dni = 0 WHERE persona_id = ?');
            $clear->execute([$personaId]);
        }

        $cropX = max(0, min(95, (float) ($_POST['crop_x'] ?? 0)));
        $cropY = max(0, min(95, (float) ($_POST['crop_y'] ?? 0)));
        $cropW = max(5, min(100, (float) ($_POST['crop_w'] ?? 100)));
        $cropH = max(5, min(100, (float) ($_POST['crop_h'] ?? 100)));
        $rotacion = ((int) ($_POST['rotacion'] ?? 0)) % 360;
        $paginaPdf = max(1, (int) ($_POST['pagina_pdf'] ?? 1));
        $previewSize = substr(trim((string) ($_POST['preview_size'] ?? 'md')), 0, 16) ?: 'md';

        $stmt = $pdo->prepare('
            INSERT INTO documentos (persona_id, titulo, tipo, es_principal_dni, archivo_url, nombre_archivo, mime_type, crop_x, crop_y, crop_w, crop_h, rotacion, pagina_pdf, preview_size, fecha_documento, notas)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ');
        $stmt->execute([
            $personaId,
            $titulo,
            $tipo,
            $esPrincipalDni,
            'uploads/' . $safeName,
            basename((string) ($_FILES['archivo']['name'] ?? $safeName)),
            $mime,
            $cropX,
            $cropY,
            $cropW,
            $cropH,
            $rotacion,
            $paginaPdf,
            $previewSize,
            $fechaDoc !== '' ? $fechaDoc : null,
            $notas,
        ]);

        $newId = (int) $pdo->lastInsertId();
        $row = $pdo->prepare('SELECT * FROM documentos WHERE id = ?');
        $row->execute([$newId]);
        json_response($row->fetch(), 201);
    }

    if ($method === 'PATCH' || $method === 'PUT') {
        $id = (int) ($_GET['id'] ?? 0);
        if ($id <= 0) {
            json_error('ID inválido', 400);
        }
        $data = read_json_body();

        if (isset($data['crop_x'], $data['crop_y'], $data['crop_w'], $data['crop_h'])) {
            $cx = max(0, min(98, (float) $data['crop_x']));
            $cy = max(0, min(98, (float) $data['crop_y']));
            $cw = max(2, min(100 - $cx, (float) $data['crop_w']));
            $ch = max(2, min(100 - $cy, (float) $data['crop_h']));
            $rot = ((int) ($data['rotacion'] ?? 0)) % 360;
            $paginaPdf = max(1, (int) ($data['pagina_pdf'] ?? 1));
            $previewSize = substr(trim((string) ($data['preview_size'] ?? 'md')), 0, 16) ?: 'md';

            $stmt = $pdo->prepare('UPDATE documentos SET crop_x = ?, crop_y = ?, crop_w = ?, crop_h = ?, rotacion = ?, pagina_pdf = ?, preview_size = ? WHERE id = ?');
            $stmt->execute([$cx, $cy, $cw, $ch, $rot, $paginaPdf, $previewSize, $id]);
        } else {
            $titulo = trim((string) ($data['titulo'] ?? ''));
            $tipo = trim((string) ($data['tipo'] ?? 'Otro'));
            if (!in_array($tipo, ALLOWED_TIPOS, true)) {
                $tipo = 'Otro';
            }
            $esPrincipal = !empty($data['es_principal_dni']) ? 1 : 0;

            if ($esPrincipal === 1) {
                $cur = $pdo->prepare('SELECT persona_id FROM documentos WHERE id = ?');
                $cur->execute([$id]);
                $docRow = $cur->fetch();
                if ($docRow) {
                    $clear = $pdo->prepare('UPDATE documentos SET es_principal_dni = 0 WHERE persona_id = ?');
                    $clear->execute([(int) $docRow['persona_id']]);
                }
            }

            $stmt = $pdo->prepare('UPDATE documentos SET titulo = ?, tipo = ?, es_principal_dni = ?, fecha_documento = ?, notas = ? WHERE id = ?');
            $stmt->execute([
                $titulo,
                $tipo,
                $esPrincipal,
                ($data['fecha_documento'] ?? '') !== '' ? $data['fecha_documento'] : null,
                trim((string) ($data['notas'] ?? '')),
                $id,
            ]);
        }

        $row = $pdo->prepare('SELECT * FROM documentos WHERE id = ?');
        $row->execute([$id]);
        json_response($row->fetch() ?: ['id' => $id]);
    }

    if ($method === 'DELETE') {
        $id = (int) ($_GET['id'] ?? 0);
        if ($id <= 0) {
            json_error('ID inválido', 400);
        }

        $sel = $pdo->prepare('SELECT archivo_url FROM documentos WHERE id = ?');
        $sel->execute([$id]);
        $doc = $sel->fetch();
        if ($doc) {
            $uploadsBase = realpath(dirname(__DIR__) . '/uploads');
            $rel = ltrim((string) $doc['archivo_url'], '/');
            if ($uploadsBase && str_starts_with($rel, 'uploads/')) {
                $target = realpath(dirname(__DIR__) . '/' . $rel);
                if ($target && str_starts_with($target, $uploadsBase . DIRECTORY_SEPARATOR) && is_file($target)) {
                    @unlink($target);
                }
            }
        }

        $stmt = $pdo->prepare('DELETE FROM documentos WHERE id = ?');
        $stmt->execute([$id]);
        json_response(['deleted' => true, 'id' => $id]);
    }

    json_error('Método no permitido', 405);
} catch (Throwable $e) {
    json_error('Error procesando el documento', 500);
}
