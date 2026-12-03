<?php
declare(strict_types=1);

require_once dirname(__DIR__) . '/config/db.php';

$pdo = get_db();
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$targetId = $routeId ?? (isset($_GET['id']) && ctype_digit((string) $_GET['id']) ? (int) $_GET['id'] : 0);
$subAction = $routeSub ?? '';

const ALLOWED_RECURRENCE = ['ninguno', 'mensual', 'anual'];

function format_rec_row(array $row): array
{
    $row['id'] = (int) $row['id'];
    $row['persona_id'] = isset($row['persona_id']) && $row['persona_id'] !== null ? (int) $row['persona_id'] : null;
    $row['vehiculo_id'] = isset($row['vehiculo_id']) && $row['vehiculo_id'] !== null ? (int) $row['vehiculo_id'] : null;
    $row['avisar_dias_antes'] = (int) ($row['avisar_dias_antes'] ?? 7);
    $row['completado'] = (int) ($row['completado'] ?? 0);
    return $row;
}

try {
    if ($method === 'GET') {
        require_auth($pdo, ['consulta', 'editor', 'admin']);
        $q = trim((string) ($_GET['q'] ?? ''));
        $sql = '
            SELECT r.*, CONCAT(p.nombre, " ", p.apellidos) AS persona_nombre, v.matricula AS vehiculo_matricula
            FROM recordatorios r
            LEFT JOIN personas p ON p.id = r.persona_id
            LEFT JOIN vehiculos v ON v.id = r.vehiculo_id
            WHERE 1=1
        ';
        $params = [];
        if ($q !== '') {
            $like = '%' . $q . '%';
            $sql .= ' AND (r.titulo LIKE ? OR r.categoria LIKE ? OR r.notas LIKE ? OR p.nombre LIKE ? OR p.apellidos LIKE ? OR v.matricula LIKE ?)';
            array_push($params, $like, $like, $like, $like, $like, $like);
        }
        $sql .= ' ORDER BY r.completado ASC, r.fecha_vencimiento ASC, r.id DESC';
        $stmt = $pdo->prepare($sql);
        $stmt->execute($params);
        json_response(array_map('format_rec_row', $stmt->fetchAll()));
    }

    require_auth($pdo, ['editor', 'admin']);

    if ($method === 'POST') {
        $data = read_json_body();
        $titulo = trim((string) ($data['titulo'] ?? ''));
        $fecha = trim((string) ($data['fecha_vencimiento'] ?? ''));
        if ($titulo === '' || $fecha === '') {
            json_error('Título y fecha de vencimiento son obligatorios.', 422);
        }

        $categoria = trim((string) ($data['categoria'] ?? 'Hogar')) ?: 'Hogar';
        $personaId = !empty($data['persona_id']) ? (int) $data['persona_id'] : null;
        $vehiculoId = !empty($data['vehiculo_id']) ? (int) $data['vehiculo_id'] : null;
        $diasAntes = max(1, min(90, (int) ($data['avisar_dias_antes'] ?? 7)));
        $recurrente = in_array($data['recurrente'] ?? '', ALLOWED_RECURRENCE, true) ? (string) $data['recurrente'] : 'ninguno';
        $notas = trim((string) ($data['notas'] ?? ''));

        $stmt = $pdo->prepare('
            INSERT INTO recordatorios (titulo, categoria, persona_id, vehiculo_id, fecha_vencimiento, avisar_dias_antes, recurrente, completado, notas)
            VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)
        ');
        $stmt->execute([$titulo, $categoria, $personaId, $vehiculoId, $fecha, $diasAntes, $recurrente, $notas]);

        $newId = (int) $pdo->lastInsertId();
        $row = $pdo->prepare('
            SELECT r.*, CONCAT(p.nombre, " ", p.apellidos) AS persona_nombre, v.matricula AS vehiculo_matricula
            FROM recordatorios r
            LEFT JOIN personas p ON p.id = r.persona_id
            LEFT JOIN vehiculos v ON v.id = r.vehiculo_id
            WHERE r.id = ?
        ');
        $row->execute([$newId]);
        json_response(format_rec_row($row->fetch()), 201);
    }

    if ($method === 'PATCH' && $subAction === 'toggle') {
        if ($targetId <= 0) {
            json_error('ID inválido', 400);
        }
        $data = read_json_body();
        $cur = $pdo->prepare('SELECT * FROM recordatorios WHERE id = ? LIMIT 1');
        $cur->execute([$targetId]);
        $existing = $cur->fetch();
        if (!$existing) {
            json_error('Recordatorio no encontrado.', 404);
        }

        if (!empty($data['advance_cycle']) && in_array($existing['recurrente'], ['mensual', 'anual'], true)) {
            $dt = DateTimeImmutable::createFromFormat('Y-m-d', substr((string) $existing['fecha_vencimiento'], 0, 10)) ?: new DateTimeImmutable('today');
            $nextDt = $existing['recurrente'] === 'mensual' ? $dt->modify('+1 month') : $dt->modify('+1 year');
            $upd = $pdo->prepare('UPDATE recordatorios SET fecha_vencimiento = ?, completado = 0 WHERE id = ?');
            $upd->execute([$nextDt->format('Y-m-d'), $targetId]);
        } else {
            $nextCompletado = array_key_exists('completado', $data)
                ? (!empty($data['completado']) ? 1 : 0)
                : ((int) $existing['completado'] === 1 ? 0 : 1);
            $upd = $pdo->prepare('UPDATE recordatorios SET completado = ? WHERE id = ?');
            $upd->execute([$nextCompletado, $targetId]);
        }

        $row = $pdo->prepare('
            SELECT r.*, CONCAT(p.nombre, " ", p.apellidos) AS persona_nombre, v.matricula AS vehiculo_matricula
            FROM recordatorios r
            LEFT JOIN personas p ON p.id = r.persona_id
            LEFT JOIN vehiculos v ON v.id = r.vehiculo_id
            WHERE r.id = ?
        ');
        $row->execute([$targetId]);
        json_response(format_rec_row($row->fetch()));
    }

    if ($method === 'PUT') {
        if ($targetId <= 0) {
            json_error('ID inválido', 400);
        }
        $data = read_json_body();
        $titulo = trim((string) ($data['titulo'] ?? ''));
        $fecha = trim((string) ($data['fecha_vencimiento'] ?? ''));
        if ($titulo === '' || $fecha === '') {
            json_error('Título y fecha de vencimiento son obligatorios.', 422);
        }

        $categoria = trim((string) ($data['categoria'] ?? 'Hogar')) ?: 'Hogar';
        $personaId = !empty($data['persona_id']) ? (int) $data['persona_id'] : null;
        $vehiculoId = !empty($data['vehiculo_id']) ? (int) $data['vehiculo_id'] : null;
        $diasAntes = max(1, min(90, (int) ($data['avisar_dias_antes'] ?? 7)));
        $recurrente = in_array($data['recurrente'] ?? '', ALLOWED_RECURRENCE, true) ? (string) $data['recurrente'] : 'ninguno';
        $completado = !empty($data['completado']) ? 1 : 0;
        $notas = trim((string) ($data['notas'] ?? ''));

        $stmt = $pdo->prepare('
            UPDATE recordatorios
            SET titulo = ?, categoria = ?, persona_id = ?, vehiculo_id = ?, fecha_vencimiento = ?, avisar_dias_antes = ?, recurrente = ?, completado = ?, notas = ?
            WHERE id = ?
        ');
        $stmt->execute([$titulo, $categoria, $personaId, $vehiculoId, $fecha, $diasAntes, $recurrente, $completado, $notas, $targetId]);

        $row = $pdo->prepare('
            SELECT r.*, CONCAT(p.nombre, " ", p.apellidos) AS persona_nombre, v.matricula AS vehiculo_matricula
            FROM recordatorios r
            LEFT JOIN personas p ON p.id = r.persona_id
            LEFT JOIN vehiculos v ON v.id = r.vehiculo_id
            WHERE r.id = ?
        ');
        $row->execute([$targetId]);
        $updated = $row->fetch();
        if (!$updated) {
            json_error('Recordatorio no encontrado.', 404);
        }
        json_response(format_rec_row($updated));
    }

    if ($method === 'DELETE') {
        if ($targetId <= 0) {
            json_error('ID inválido', 400);
        }
        $stmt = $pdo->prepare('DELETE FROM recordatorios WHERE id = ?');
        $stmt->execute([$targetId]);
        json_response(['deleted' => true, 'id' => $targetId]);
    }

    json_error('Método no permitido', 405);
} catch (Throwable $e) {
    error_log('[MDF RECORDATORIOS] ' . $e->getMessage());
    json_error('Error procesando el recordatorio.', 500);
}
