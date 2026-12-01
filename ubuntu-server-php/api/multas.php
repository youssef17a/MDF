<?php
declare(strict_types=1);

require_once dirname(__DIR__) . '/config/db.php';

$pdo = get_db();
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$targetId = $routeId ?? (isset($_GET['id']) && ctype_digit((string) $_GET['id']) ? (int) $_GET['id'] : 0);
$subAction = $routeSub ?? '';

const ESTADOS_MULTA = ['Pendiente', 'Gestionada', 'Pagada', 'Recurrida'];
const MULTA_MIMES = [
    'image/jpeg'      => 'jpg',
    'image/png'       => 'png',
    'image/webp'      => 'webp',
    'application/pdf' => 'pdf',
];

function store_multa_file(int $personaId, string $tmpPath, string $origName, int $size, bool $isPutTemp = false): array
{
    $maxBytes = get_max_file_bytes();
    if ($size <= 0 || $size > $maxBytes) {
        json_error('El archivo supera el tamaño máximo permitido (15 MB).', 413);
    }

    $finfo = new finfo(FILEINFO_MIME_TYPE);
    $mime = $finfo->file($tmpPath) ?: '';
    if (!isset(MULTA_MIMES[$mime])) {
        json_error('Formato de multa no admitido. Solo JPG, PNG, WEBP o PDF.', 415);
    }

    $storageDir = get_storage_dir();
    $ext = MULTA_MIMES[$mime];
    $safeName = sprintf('multa_%d_%s.%s', $personaId, bin2hex(random_bytes(8)), $ext);
    $destPath = $storageDir . DIRECTORY_SEPARATOR . $safeName;

    $moved = $isPutTemp ? @rename($tmpPath, $destPath) : move_uploaded_file($tmpPath, $destPath);
    if (!$moved && $isPutTemp) {
        $moved = @copy($tmpPath, $destPath);
        @unlink($tmpPath);
    }
    if (!$moved) {
        json_error('No se pudo guardar el documento de la multa.', 500);
    }
    @chmod($destPath, 0640);

    return [
        'stored_name'     => $safeName,
        'nombre_archivo'  => basename($origName !== '' ? $origName : $safeName),
        'mime_type'       => $mime,
    ];
}

try {
    if ($method === 'GET') {
        require_auth($pdo, ['consulta', 'editor', 'admin']);
        $personaId = isset($_GET['persona_id']) ? (int) $_GET['persona_id'] : 0;
        $estado = trim((string) ($_GET['estado'] ?? ''));
        $q = trim((string) ($_GET['q'] ?? ''));

        $sql = '
            SELECT m.*,
                CONCAT(p.nombre, " ", p.apellidos) AS persona_nombre,
                p.dni AS persona_dni,
                v.matricula AS vehiculo_matricula,
                v.marca AS vehiculo_marca,
                v.modelo AS vehiculo_modelo
            FROM multas m
            INNER JOIN personas p ON p.id = m.persona_id
            LEFT JOIN vehiculos v ON v.id = m.vehiculo_id
            WHERE 1=1
        ';
        $params = [];

        if ($personaId > 0) {
            $sql .= ' AND m.persona_id = ?';
            $params[] = $personaId;
        }
        if ($estado !== '' && in_array($estado, ESTADOS_MULTA, true)) {
            $sql .= ' AND m.estado = ?';
            $params[] = $estado;
        }
        if ($q !== '') {
            $like = '%' . $q . '%';
            $sql .= ' AND (m.numero_expediente LIKE ? OR m.concepto LIKE ? OR m.lugar LIKE ? OR p.nombre LIKE ? OR p.apellidos LIKE ? OR v.matricula LIKE ?)';
            array_push($params, $like, $like, $like, $like, $like, $like);
        }

        $sql .= ' ORDER BY m.fecha_infraccion DESC, m.id DESC';
        $stmt = $pdo->prepare($sql);
        $stmt->execute($params);
        $rows = array_map('format_multa_row', $stmt->fetchAll());
        json_response($rows);
    }

    require_auth($pdo, ['editor', 'admin']);

    if ($method === 'POST') {
        $isMultipart = !empty($_POST) || isset($_FILES['archivo']);
        $data = $isMultipart ? $_POST : read_json_body();

        $personaId = (int) ($data['persona_id'] ?? 0);
        $numero = strtoupper(trim((string) ($data['numero_expediente'] ?? '')));
        $concepto = trim((string) ($data['concepto'] ?? ''));
        $fechaInf = trim((string) ($data['fecha_infraccion'] ?? ''));

        if ($personaId <= 0 || $numero === '' || $concepto === '' || $fechaInf === '') {
            json_error('Persona, expediente, concepto y fecha son obligatorios.', 422);
        }

        $pCheck = $pdo->prepare('SELECT id FROM personas WHERE id = ?');
        $pCheck->execute([$personaId]);
        if (!$pCheck->fetch()) {
            json_error('La persona seleccionada no existe.', 404);
        }

        $vehiculoId = !empty($data['vehiculo_id']) ? (int) $data['vehiculo_id'] : null;
        $estado = in_array($data['estado'] ?? '', ESTADOS_MULTA, true) ? (string) $data['estado'] : 'Pendiente';

        $archivoUrl = null;
        $nombreArchivo = null;
        $mimeType = null;

        if (isset($_FILES['archivo']) && ($_FILES['archivo']['error'] ?? UPLOAD_ERR_NO_FILE) === UPLOAD_ERR_OK) {
            $stored = store_multa_file(
                $personaId,
                (string) $_FILES['archivo']['tmp_name'],
                (string) ($_FILES['archivo']['name'] ?? ''),
                (int) ($_FILES['archivo']['size'] ?? 0),
                false
            );
            $archivoUrl = $stored['stored_name'];
            $nombreArchivo = $stored['nombre_archivo'];
            $mimeType = $stored['mime_type'];
        }

        $stmt = $pdo->prepare('
            INSERT INTO multas (persona_id, vehiculo_id, numero_expediente, concepto, fecha_infraccion, lugar, estado, archivo_url, nombre_archivo, mime_type, notas)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ');
        $stmt->execute([
            $personaId,
            $vehiculoId,
            $numero,
            $concepto,
            $fechaInf,
            trim((string) ($data['lugar'] ?? '')),
            $estado,
            $archivoUrl,
            $nombreArchivo,
            $mimeType,
            trim((string) ($data['notas'] ?? '')),
        ]);

        $newId = (int) $pdo->lastInsertId();
        $row = $pdo->prepare('SELECT * FROM multas WHERE id = ?');
        $row->execute([$newId]);
        json_response(format_multa_row($row->fetch()), 201);
    }

    if ($method === 'PATCH') {
        if ($targetId <= 0) {
            json_error('ID inválido', 400);
        }
        $data = read_json_body();
        $estado = (string) ($data['estado'] ?? '');
        if (!in_array($estado, ESTADOS_MULTA, true)) {
            json_error('Estado no válido.', 400);
        }
        $stmt = $pdo->prepare('UPDATE multas SET estado = ? WHERE id = ?');
        $stmt->execute([$estado, $targetId]);

        $row = $pdo->prepare('SELECT * FROM multas WHERE id = ?');
        $row->execute([$targetId]);
        $updated = $row->fetch();
        if (!$updated) {
            json_error('Multa no encontrada.', 404);
        }
        json_response(format_multa_row($updated));
    }

    if ($method === 'PUT') {
        if ($targetId <= 0) {
            json_error('ID inválido', 400);
        }

        $contentType = $_SERVER['CONTENT_TYPE'] ?? '';
        $isMultipart = stripos($contentType, 'multipart/form-data') !== false;
        $putTempFile = null;

        try {
            if ($isMultipart) {
                $parsed = parse_multipart_put();
                $data = $parsed['fields'];
                $putFile = $parsed['file'];
                $putTempFile = $putFile['tmp_name'] ?? null;
            } else {
                $data = read_json_body();
                $putFile = null;
            }

            if ($subAction === 'estado' || (isset($data['estado']) && count($data) === 1)) {
                $estado = (string) ($data['estado'] ?? '');
                if (!in_array($estado, ESTADOS_MULTA, true)) {
                    json_error('Estado no válido.', 400);
                }
                $stmt = $pdo->prepare('UPDATE multas SET estado = ? WHERE id = ?');
                $stmt->execute([$estado, $targetId]);
            } else {
                $personaId = (int) ($data['persona_id'] ?? 0);
                $numero = strtoupper(trim((string) ($data['numero_expediente'] ?? '')));
                $concepto = trim((string) ($data['concepto'] ?? ''));
                $fechaInf = trim((string) ($data['fecha_infraccion'] ?? ''));

                if ($personaId <= 0 || $numero === '' || $concepto === '' || $fechaInf === '') {
                    json_error('Campos obligatorios incompletos.', 422);
                }

                $cur = $pdo->prepare('SELECT archivo_url, nombre_archivo, mime_type FROM multas WHERE id = ?');
                $cur->execute([$targetId]);
                $existing = $cur->fetch();
                if (!$existing) {
                    json_error('Multa no encontrada.', 404);
                }

                $archivoUrl = $existing['archivo_url'];
                $nombreArchivo = $existing['nombre_archivo'];
                $mimeType = $existing['mime_type'];

                if ($putFile !== null) {
                    $stored = store_multa_file(
                        $personaId,
                        $putFile['tmp_name'],
                        $putFile['name'],
                        $putFile['size'],
                        true
                    );
                    $putTempFile = null; // ya movido o eliminado
                    safe_delete_stored_file($existing['archivo_url'] !== null ? (string) $existing['archivo_url'] : null);
                    $archivoUrl = $stored['stored_name'];
                    $nombreArchivo = $stored['nombre_archivo'];
                    $mimeType = $stored['mime_type'];
                }

                $vehiculoId = !empty($data['vehiculo_id']) ? (int) $data['vehiculo_id'] : null;
                $estado = in_array($data['estado'] ?? '', ESTADOS_MULTA, true) ? (string) $data['estado'] : 'Pendiente';

                $stmt = $pdo->prepare('
                    UPDATE multas
                    SET persona_id = ?, vehiculo_id = ?, numero_expediente = ?, concepto = ?, fecha_infraccion = ?, lugar = ?, estado = ?, archivo_url = ?, nombre_archivo = ?, mime_type = ?, notas = ?
                    WHERE id = ?
                ');
                $stmt->execute([
                    $personaId,
                    $vehiculoId,
                    $numero,
                    $concepto,
                    $fechaInf,
                    trim((string) ($data['lugar'] ?? '')),
                    $estado,
                    $archivoUrl,
                    $nombreArchivo,
                    $mimeType,
                    trim((string) ($data['notas'] ?? '')),
                    $targetId,
                ]);
            }

            $row = $pdo->prepare('SELECT * FROM multas WHERE id = ?');
            $row->execute([$targetId]);
            $updated = $row->fetch();
            if (!$updated) {
                json_error('Multa no encontrada.', 404);
            }
            json_response(format_multa_row($updated));
        } finally {
            if ($putTempFile !== null && is_file($putTempFile)) {
                @unlink($putTempFile);
            }
        }
    }

    if ($method === 'DELETE') {
        if ($targetId <= 0) {
            json_error('ID inválido', 400);
        }
        $sel = $pdo->prepare('SELECT archivo_url FROM multas WHERE id = ?');
        $sel->execute([$targetId]);
        $row = $sel->fetch();
        if ($row && !empty($row['archivo_url'])) {
            safe_delete_stored_file((string) $row['archivo_url']);
        }
        $stmt = $pdo->prepare('DELETE FROM multas WHERE id = ?');
        $stmt->execute([$targetId]);
        json_response(['deleted' => true, 'id' => $targetId]);
    }

    json_error('Método no permitido', 405);
} catch (Throwable $e) {
    error_log('[MDF MULTAS] ' . $e->getMessage());
    json_error('Error procesando la multa.', 500);
}
