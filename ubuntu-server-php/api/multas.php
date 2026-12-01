<?php
declare(strict_types=1);

require_once __DIR__ . '/../config/db.php';

$pdo = get_db();
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

const ESTADOS_MULTA = ['Pendiente', 'Gestionada', 'Pagada', 'Recurrida'];
const MULTA_MIMES = [
    'image/jpeg'      => 'jpg',
    'image/png'       => 'png',
    'image/webp'      => 'webp',
    'application/pdf' => 'pdf',
];

try {
    if ($method === 'GET') {
        require_auth($pdo, ['consulta', 'editor', 'admin']);
        $personaId = isset($_GET['persona_id']) ? (int) $_GET['persona_id'] : 0;
        $estado = trim((string) ($_GET['estado'] ?? ''));

        $sql = '
            SELECT m.*, CONCAT(p.nombre, " ", p.apellidos) AS persona_nombre, p.dni AS persona_dni, v.matricula AS vehiculo_matricula, v.marca AS vehiculo_marca, v.modelo AS vehiculo_modelo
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

        $sql .= ' ORDER BY m.fecha_infraccion DESC, m.id DESC';
        $stmt = $pdo->prepare($sql);
        $stmt->execute($params);
        json_response($stmt->fetchAll());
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
            json_error('Persona, número de expediente, concepto y fecha son obligatorios', 422);
        }

        $vehiculoId = !empty($data['vehiculo_id']) ? (int) $data['vehiculo_id'] : null;
        $estado = in_array($data['estado'] ?? '', ESTADOS_MULTA, true) ? $data['estado'] : 'Pendiente';

        $archivoUrl = null;
        $nombreArchivo = null;
        $mimeType = null;

        if (isset($_FILES['archivo']) && ($_FILES['archivo']['error'] ?? UPLOAD_ERR_NO_FILE) === UPLOAD_ERR_OK) {
            $tmpPath = $_FILES['archivo']['tmp_name'];
            $finfo = new finfo(FILEINFO_MIME_TYPE);
            $mime = $finfo->file($tmpPath) ?: '';
            if (!isset(MULTA_MIMES[$mime])) {
                json_error('Formato de multa no admitido. Solo JPG, PNG, WEBP o PDF.', 415);
            }
            $uploadsDir = dirname(__DIR__) . '/uploads';
            if (!is_dir($uploadsDir)) {
                mkdir($uploadsDir, 0750, true);
            }
            $ext = MULTA_MIMES[$mime];
            $safeName = sprintf('multa_%d_%s.%s', $personaId, bin2hex(random_bytes(8)), $ext);
            if (!move_uploaded_file($tmpPath, $uploadsDir . '/' . $safeName)) {
                json_error('No se pudo guardar el documento de la multa', 500);
            }
            $archivoUrl = 'uploads/' . $safeName;
            $nombreArchivo = basename((string) ($_FILES['archivo']['name'] ?? $safeName));
            $mimeType = $mime;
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
        json_response($row->fetch(), 201);
    }

    if ($method === 'PUT' || $method === 'PATCH') {
        $id = (int) ($_GET['id'] ?? 0);
        if ($id <= 0) {
            json_error('ID inválido', 400);
        }
        $data = read_json_body();

        if (isset($data['estado']) && count($data) === 1 && in_array($data['estado'], ESTADOS_MULTA, true)) {
            $stmt = $pdo->prepare('UPDATE multas SET estado = ? WHERE id = ?');
            $stmt->execute([$data['estado'], $id]);
        } else {
            $personaId = (int) ($data['persona_id'] ?? 0);
            $numero = strtoupper(trim((string) ($data['numero_expediente'] ?? '')));
            $concepto = trim((string) ($data['concepto'] ?? ''));
            $fechaInf = trim((string) ($data['fecha_infraccion'] ?? ''));
            if ($personaId <= 0 || $numero === '' || $concepto === '' || $fechaInf === '') {
                json_error('Campos obligatorios incompletos', 422);
            }
            $vehiculoId = !empty($data['vehiculo_id']) ? (int) $data['vehiculo_id'] : null;
            $estado = in_array($data['estado'] ?? '', ESTADOS_MULTA, true) ? $data['estado'] : 'Pendiente';

            $stmt = $pdo->prepare('
                UPDATE multas
                SET persona_id = ?, vehiculo_id = ?, numero_expediente = ?, concepto = ?, fecha_infraccion = ?, lugar = ?, estado = ?, notas = ?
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
                trim((string) ($data['notas'] ?? '')),
                $id,
            ]);
        }

        $row = $pdo->prepare('SELECT * FROM multas WHERE id = ?');
        $row->execute([$id]);
        json_response($row->fetch() ?: ['id' => $id]);
    }

    if ($method === 'DELETE') {
        $id = (int) ($_GET['id'] ?? 0);
        if ($id <= 0) {
            json_error('ID inválido', 400);
        }
        $sel = $pdo->prepare('SELECT archivo_url FROM multas WHERE id = ?');
        $sel->execute([$id]);
        $row = $sel->fetch();
        if ($row && !empty($row['archivo_url'])) {
            $uploadsBase = realpath(dirname(__DIR__) . '/uploads');
            $rel = ltrim((string) $row['archivo_url'], '/');
            if ($uploadsBase && str_starts_with($rel, 'uploads/')) {
                $target = realpath(dirname(__DIR__) . '/' . $rel);
                if ($target && str_starts_with($target, $uploadsBase . DIRECTORY_SEPARATOR) && is_file($target)) {
                    @unlink($target);
                }
            }
        }
        $stmt = $pdo->prepare('DELETE FROM multas WHERE id = ?');
        $stmt->execute([$id]);
        json_response(['deleted' => true, 'id' => $id]);
    }

    json_error('Método no permitido', 405);
} catch (PDOException $e) {
    json_error('Error de base de datos', 500);
}
