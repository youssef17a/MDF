<?php
declare(strict_types=1);

require_once dirname(__DIR__) . '/config/db.php';

$pdo = get_db();
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$targetId = $routeId ?? (isset($_GET['id']) && ctype_digit((string) $_GET['id']) ? (int) $_GET['id'] : 0);
$subAction = $routeSub ?? '';

const ALLOWED_TIPOS = [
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
];
const ALLOWED_MIMES = [
    'image/jpeg'      => 'jpg',
    'image/png'       => 'png',
    'image/webp'      => 'webp',
    'application/pdf' => 'pdf',
];

function fetch_doc_with_joins(PDO $pdo, int $docId): ?array
{
    $stmt = $pdo->prepare('
        SELECT d.*,
            CONCAT(p.nombre, " ", p.apellidos) AS persona_nombre,
            p.dni AS persona_dni,
            v.matricula AS vehiculo_matricula,
            v.marca AS vehiculo_marca,
            v.modelo AS vehiculo_modelo
        FROM documentos d
        LEFT JOIN personas p ON p.id = d.persona_id
        LEFT JOIN vehiculos v ON v.id = d.vehiculo_id
        WHERE d.id = ?
        LIMIT 1
    ');
    $stmt->execute([$docId]);
    $row = $stmt->fetch();
    return $row ? format_doc_row($row) : null;
}

try {
    if ($method === 'GET') {
        require_auth($pdo, ['consulta', 'editor', 'admin']);
        $personaId = isset($_GET['persona_id']) ? (int) $_GET['persona_id'] : 0;
        $vehiculoId = isset($_GET['vehiculo_id']) ? (int) $_GET['vehiculo_id'] : 0;
        $tipo = trim((string) ($_GET['tipo'] ?? ''));
        $q = trim((string) ($_GET['q'] ?? ''));

        $sql = '
            SELECT d.*,
                CONCAT(p.nombre, " ", p.apellidos) AS persona_nombre,
                p.dni AS persona_dni,
                v.matricula AS vehiculo_matricula,
                v.marca AS vehiculo_marca,
                v.modelo AS vehiculo_modelo
            FROM documentos d
            LEFT JOIN personas p ON p.id = d.persona_id
            LEFT JOIN vehiculos v ON v.id = d.vehiculo_id
            WHERE 1=1
        ';
        $params = [];

        if ($personaId > 0) {
            $sql .= ' AND d.persona_id = ?';
            $params[] = $personaId;
        }
        if ($vehiculoId > 0) {
            $sql .= ' AND d.vehiculo_id = ?';
            $params[] = $vehiculoId;
        }
        if ($tipo !== '' && in_array($tipo, ALLOWED_TIPOS, true)) {
            $sql .= ' AND d.tipo = ?';
            $params[] = $tipo;
        }
        if ($q !== '') {
            $like = '%' . $q . '%';
            $sql .= ' AND (d.titulo LIKE ? OR p.nombre LIKE ? OR p.apellidos LIKE ? OR p.dni LIKE ? OR v.matricula LIKE ? OR v.marca LIKE ? OR v.modelo LIKE ?)';
            array_push($params, $like, $like, $like, $like, $like, $like, $like);
        }

        $sql .= ' ORDER BY d.es_principal_dni DESC, d.id DESC';
        $stmt = $pdo->prepare($sql);
        $stmt->execute($params);
        $rows = array_map('format_doc_row', $stmt->fetchAll());
        json_response($rows);
    }

    require_auth($pdo, ['editor', 'admin']);

    if ($method === 'POST') {
        $rawPersonaId = (int) ($_POST['persona_id'] ?? 0);
        $rawVehiculoId = (int) ($_POST['vehiculo_id'] ?? 0);
        $personaId = $rawPersonaId > 0 ? $rawPersonaId : null;
        $vehiculoId = $rawVehiculoId > 0 ? $rawVehiculoId : null;
        $titulo = trim((string) ($_POST['titulo'] ?? ''));
        $tipoRaw = trim((string) ($_POST['tipo'] ?? 'Otro'));
        $tipo = in_array($tipoRaw, ALLOWED_TIPOS, true) ? $tipoRaw : 'Otro';
        $esRaw = $_POST['es_principal_dni'] ?? '0';
        $esPrincipalDni = ($personaId !== null && ($esRaw === '1' || $esRaw === 'true' || $esRaw === true)) ? 1 : 0;
        $fechaDoc = trim((string) ($_POST['fecha_documento'] ?? ''));
        $fechaCad = trim((string) ($_POST['fecha_caducidad'] ?? ''));
        $notas = trim((string) ($_POST['notas'] ?? ''));

        if (($personaId === null && $vehiculoId === null) || $titulo === '') {
            json_error('Debes indicar una persona o vehículo y un título para el documento.', 422);
        }
        if (!isset($_FILES['archivo']) || ($_FILES['archivo']['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK) {
            json_error('Debes adjuntar un archivo de imagen o PDF.', 422);
        }

        $maxBytes = get_max_file_bytes();
        $size = (int) ($_FILES['archivo']['size'] ?? 0);
        if ($size <= 0 || $size > $maxBytes) {
            json_error('El archivo supera el tamaño máximo permitido (15 MB).', 413);
        }

        $tmpPath = (string) $_FILES['archivo']['tmp_name'];
        $finfo = new finfo(FILEINFO_MIME_TYPE);
        $mime = $finfo->file($tmpPath) ?: '';
        if (!isset(ALLOWED_MIMES[$mime])) {
            json_error('Formato no admitido. Solo JPG, PNG, WEBP o PDF.', 415);
        }

        if ($personaId !== null) {
            $pCheck = $pdo->prepare('SELECT id FROM personas WHERE id = ?');
            $pCheck->execute([$personaId]);
            if (!$pCheck->fetch()) {
                json_error('La persona seleccionada no existe.', 404);
            }
        }
        if ($vehiculoId !== null) {
            $vCheck = $pdo->prepare('SELECT id FROM vehiculos WHERE id = ?');
            $vCheck->execute([$vehiculoId]);
            if (!$vCheck->fetch()) {
                json_error('El vehículo seleccionado no existe.', 404);
            }
        }

        $storageDir = get_storage_dir();
        $ext = ALLOWED_MIMES[$mime];
        $prefixId = $personaId ?? $vehiculoId ?? 0;
        $safeName = sprintf('doc_%d_%s.%s', $prefixId, bin2hex(random_bytes(8)), $ext);
        $destPath = $storageDir . DIRECTORY_SEPARATOR . $safeName;

        if (!move_uploaded_file($tmpPath, $destPath)) {
            json_error('No se pudo guardar el archivo en el servidor.', 500);
        }
        @chmod($destPath, 0640);

        if ($esPrincipalDni === 1 && $personaId !== null) {
            $clear = $pdo->prepare('UPDATE documentos SET es_principal_dni = 0 WHERE persona_id = ?');
            $clear->execute([$personaId]);
        }

        $cropX = max(0.0, min(95.0, (float) ($_POST['crop_x'] ?? 0)));
        $cropY = max(0.0, min(95.0, (float) ($_POST['crop_y'] ?? 0)));
        $cropW = max(5.0, min(100.0, (float) ($_POST['crop_w'] ?? 100)));
        $cropH = max(5.0, min(100.0, (float) ($_POST['crop_h'] ?? 100)));
        $rotacion = normalize_rotation_deg($_POST['rotacion'] ?? 0);
        $paginaPdf = max(1, (int) ($_POST['pagina_pdf'] ?? 1));
        $avRaw = $_POST['aviso_silenciado'] ?? '0';
        $avisoSilenciado = ($avRaw === '1' || $avRaw === 'true' || $avRaw === true) ? 1 : 0;
        $defaultPreview = $tipo === 'Pasaporte' ? 'passport' : ($tipo === 'DNI' ? 'card' : 'md');
        $previewSize = substr(trim((string) ($_POST['preview_size'] ?? $defaultPreview)), 0, 16) ?: 'md';

        $stmt = $pdo->prepare('
            INSERT INTO documentos (persona_id, vehiculo_id, titulo, tipo, es_principal_dni, archivo_url, nombre_archivo, mime_type, crop_x, crop_y, crop_w, crop_h, rotacion, pagina_pdf, preview_size, fecha_documento, fecha_caducidad, aviso_silenciado, notas)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ');
        $stmt->execute([
            $personaId,
            $vehiculoId,
            $titulo,
            $tipo,
            $esPrincipalDni,
            $safeName,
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
            $fechaCad !== '' ? $fechaCad : null,
            $avisoSilenciado,
            $notas,
        ]);

        $newId = (int) $pdo->lastInsertId();
        if ($avisoSilenciado === 1 && $fechaCad !== '') {
            $silStmt = $pdo->prepare('
                INSERT INTO avisos_silenciados (item_key, target_date, motivo)
                VALUES (?, ?, ?)
                ON DUPLICATE KEY UPDATE motivo = VALUES(motivo)
            ');
            $silStmt->execute(['documento:' . $newId, substr($fechaCad, 0, 10), 'Silenciado al subir el documento']);
        }
        json_response(fetch_doc_with_joins($pdo, $newId), 201);
    }

    if ($method === 'PATCH' || $method === 'PUT') {
        if ($targetId <= 0) {
            json_error('ID inválido', 400);
        }
        $data = read_json_body();

        if ($subAction === 'crop' || $method === 'PATCH' || isset($data['crop_x'], $data['crop_y'], $data['crop_w'], $data['crop_h'])) {
            $cx = max(0.0, min(98.0, (float) ($data['crop_x'] ?? 0)));
            $cy = max(0.0, min(98.0, (float) ($data['crop_y'] ?? 0)));
            $cw = max(2.0, min(100.0 - $cx, (float) ($data['crop_w'] ?? 100)));
            $ch = max(2.0, min(100.0 - $cy, (float) ($data['crop_h'] ?? 100)));
            $rot = normalize_rotation_deg($data['rotacion'] ?? 0);
            $paginaPdf = max(1, (int) ($data['pagina_pdf'] ?? 1));
            $previewSize = substr(trim((string) ($data['preview_size'] ?? 'md')), 0, 16) ?: 'md';

            $stmt = $pdo->prepare('UPDATE documentos SET crop_x = ?, crop_y = ?, crop_w = ?, crop_h = ?, rotacion = ?, pagina_pdf = ?, preview_size = ? WHERE id = ?');
            $stmt->execute([$cx, $cy, $cw, $ch, $rot, $paginaPdf, $previewSize, $targetId]);
        } else {
            $titulo = trim((string) ($data['titulo'] ?? ''));
            if ($titulo === '') {
                json_error('El título es obligatorio.', 422);
            }
            $tipoRaw = trim((string) ($data['tipo'] ?? 'Otro'));
            $tipo = in_array($tipoRaw, ALLOWED_TIPOS, true) ? $tipoRaw : 'Otro';

            $cur = $pdo->prepare('SELECT persona_id, vehiculo_id, rotacion, preview_size, aviso_silenciado FROM documentos WHERE id = ?');
            $cur->execute([$targetId]);
            $docRow = $cur->fetch();
            if (!$docRow) {
                json_error('Documento no encontrado.', 404);
            }

            $personaId = array_key_exists('persona_id', $data)
                ? (!empty($data['persona_id']) ? (int) $data['persona_id'] : null)
                : ($docRow['persona_id'] !== null ? (int) $docRow['persona_id'] : null);
            $vehiculoId = array_key_exists('vehiculo_id', $data)
                ? (!empty($data['vehiculo_id']) ? (int) $data['vehiculo_id'] : null)
                : ($docRow['vehiculo_id'] !== null ? (int) $docRow['vehiculo_id'] : null);

            if ($personaId === null && $vehiculoId === null) {
                json_error('El documento debe estar asignado al menos a una persona o a un vehículo.', 422);
            }
            if ($personaId !== null) {
                $pCheck = $pdo->prepare('SELECT id FROM personas WHERE id = ?');
                $pCheck->execute([$personaId]);
                if (!$pCheck->fetch()) {
                    json_error('La persona seleccionada no existe.', 404);
                }
            }
            if ($vehiculoId !== null) {
                $vCheck = $pdo->prepare('SELECT id FROM vehiculos WHERE id = ?');
                $vCheck->execute([$vehiculoId]);
                if (!$vCheck->fetch()) {
                    json_error('El vehículo seleccionado no existe.', 404);
                }
            }

            $esPrincipal = ($personaId !== null && !empty($data['es_principal_dni'])) ? 1 : 0;
            $rotacion = array_key_exists('rotacion', $data)
                ? normalize_rotation_deg($data['rotacion'])
                : normalize_rotation_deg($docRow['rotacion'] ?? 0);
            $previewSize = array_key_exists('preview_size', $data)
                ? (substr(trim((string) ($data['preview_size'] ?? 'md')), 0, 16) ?: 'md')
                : (string) ($docRow['preview_size'] ?? 'md');
            $avisoSilenciado = array_key_exists('aviso_silenciado', $data)
                ? (!empty($data['aviso_silenciado']) ? 1 : 0)
                : (int) ($docRow['aviso_silenciado'] ?? 0);
            $fechaCad = !empty($data['fecha_caducidad']) ? (string) $data['fecha_caducidad'] : null;

            if ($esPrincipal === 1 && $personaId !== null) {
                $clear = $pdo->prepare('UPDATE documentos SET es_principal_dni = 0 WHERE persona_id = ?');
                $clear->execute([$personaId]);
            }

            $stmt = $pdo->prepare('UPDATE documentos SET persona_id = ?, vehiculo_id = ?, titulo = ?, tipo = ?, es_principal_dni = ?, fecha_documento = ?, fecha_caducidad = ?, aviso_silenciado = ?, preview_size = ?, rotacion = ?, notas = ? WHERE id = ?');
            $stmt->execute([
                $personaId,
                $vehiculoId,
                $titulo,
                $tipo,
                $esPrincipal,
                !empty($data['fecha_documento']) ? (string) $data['fecha_documento'] : null,
                $fechaCad,
                $avisoSilenciado,
                $previewSize,
                $rotacion,
                trim((string) ($data['notas'] ?? '')),
                $targetId,
            ]);

            if (array_key_exists('aviso_silenciado', $data)) {
                $itemKey = 'documento:' . $targetId;
                if ($avisoSilenciado === 1 && $fechaCad !== null) {
                    $silStmt = $pdo->prepare('
                        INSERT INTO avisos_silenciados (item_key, target_date, motivo)
                        VALUES (?, ?, ?)
                        ON DUPLICATE KEY UPDATE motivo = VALUES(motivo)
                    ');
                    $silStmt->execute([$itemKey, substr($fechaCad, 0, 10), 'Silenciado desde parámetros del documento']);
                } elseif ($avisoSilenciado === 0) {
                    $delSil = $pdo->prepare('DELETE FROM avisos_silenciados WHERE item_key = ? OR item_key = ?');
                    $delSil->execute([$itemKey, 'doc-' . $targetId]);
                }
            }
        }

        $updated = fetch_doc_with_joins($pdo, $targetId);
        if (!$updated) {
            json_error('Documento no encontrado.', 404);
        }
        json_response($updated);
    }

    if ($method === 'DELETE') {
        if ($targetId <= 0) {
            json_error('ID inválido', 400);
        }

        $sel = $pdo->prepare('SELECT archivo_url FROM documentos WHERE id = ?');
        $sel->execute([$targetId]);
        $doc = $sel->fetch();
        if ($doc) {
            safe_delete_stored_file((string) ($doc['archivo_url'] ?? ''));
        }

        $stmt = $pdo->prepare('DELETE FROM documentos WHERE id = ?');
        $stmt->execute([$targetId]);
        json_response(['deleted' => true, 'id' => $targetId]);
    }

    json_error('Método no permitido', 405);
} catch (Throwable $e) {
    error_log('[MDF DOCUMENTOS] ' . $e->getMessage());
    json_error('Error procesando el documento.', 500);
}
