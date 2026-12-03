<?php
declare(strict_types=1);

require_once dirname(__DIR__) . '/config/db.php';

$pdo = get_db();
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$targetId = $routeId ?? (isset($_GET['id']) && ctype_digit((string) $_GET['id']) ? (int) $_GET['id'] : 0);

const ESTADOS_VEHICULO = ['Activo', 'Baja temporal', 'Vendido'];

function format_vehiculo_row(array $row): array
{
    $row['id'] = (int) $row['id'];
    $row['persona_id'] = isset($row['persona_id']) && $row['persona_id'] !== null ? (int) $row['persona_id'] : null;
    $row['anio'] = isset($row['anio']) && $row['anio'] !== null ? (int) $row['anio'] : null;
    if (isset($row['total_multas'])) {
        $row['total_multas'] = (int) $row['total_multas'];
    }
    if (isset($row['total_documentos'])) {
        $row['total_documentos'] = (int) $row['total_documentos'];
    }
    return $row;
}

try {
    if ($method === 'GET') {
        require_auth($pdo, ['consulta', 'editor', 'admin']);

        if ($targetId > 0) {
            $stmt = $pdo->prepare('
                SELECT v.*, CONCAT(p.nombre, " ", p.apellidos) AS persona_nombre, p.dni AS persona_dni
                FROM vehiculos v
                LEFT JOIN personas p ON p.id = v.persona_id
                WHERE v.id = ?
                LIMIT 1
            ');
            $stmt->execute([$targetId]);
            $vehiculo = $stmt->fetch();
            if (!$vehiculo) {
                json_error('Vehículo no encontrado', 404);
            }
            $vehiculo = format_vehiculo_row($vehiculo);

            $docsStmt = $pdo->prepare('
                SELECT d.*,
                    CONCAT(p.nombre, " ", p.apellidos) AS persona_nombre,
                    p.dni AS persona_dni,
                    v.matricula AS vehiculo_matricula,
                    v.marca AS vehiculo_marca,
                    v.modelo AS vehiculo_modelo
                FROM documentos d
                LEFT JOIN personas p ON p.id = d.persona_id
                LEFT JOIN vehiculos v ON v.id = d.vehiculo_id
                WHERE d.vehiculo_id = ?
                ORDER BY d.id DESC
            ');
            $docsStmt->execute([$targetId]);
            $vehiculo['documentos'] = array_map('format_doc_row', $docsStmt->fetchAll());

            $mulStmt = $pdo->prepare('
                SELECT m.*, CONCAT(p.nombre, " ", p.apellidos) AS persona_nombre, p.dni AS persona_dni
                FROM multas m
                INNER JOIN personas p ON p.id = m.persona_id
                WHERE m.vehiculo_id = ?
                ORDER BY m.fecha_infraccion DESC, m.id DESC
            ');
            $mulStmt->execute([$targetId]);
            $vehiculo['multas'] = array_map('format_multa_row', $mulStmt->fetchAll());

            json_response($vehiculo);
        }

        $personaId = isset($_GET['persona_id']) ? (int) $_GET['persona_id'] : 0;
        $q = trim((string) ($_GET['q'] ?? ''));

        $sql = '
            SELECT v.*,
                CONCAT(p.nombre, " ", p.apellidos) AS persona_nombre,
                p.dni AS persona_dni,
                (SELECT COUNT(*) FROM multas m WHERE m.vehiculo_id = v.id) AS total_multas,
                (SELECT COUNT(*) FROM documentos d WHERE d.vehiculo_id = v.id) AS total_documentos
            FROM vehiculos v
            LEFT JOIN personas p ON p.id = v.persona_id
            WHERE 1=1
        ';
        $params = [];

        if ($personaId > 0) {
            $sql .= ' AND v.persona_id = ?';
            $params[] = $personaId;
        }
        if ($q !== '') {
            $like = '%' . $q . '%';
            $sql .= ' AND (v.matricula LIKE ? OR v.marca LIKE ? OR v.modelo LIKE ? OR v.bastidor LIKE ? OR p.nombre LIKE ? OR p.apellidos LIKE ?)';
            array_push($params, $like, $like, $like, $like, $like, $like);
        }

        $sql .= ' ORDER BY v.matricula ASC';
        $stmt = $pdo->prepare($sql);
        $stmt->execute($params);
        $rows = array_map('format_vehiculo_row', $stmt->fetchAll());
        json_response($rows);
    }

    require_auth($pdo, ['editor', 'admin']);

    if ($method === 'POST') {
        $data = read_json_body();
        $matricula = strtoupper(trim((string) ($data['matricula'] ?? '')));
        $marca = trim((string) ($data['marca'] ?? ''));
        $modelo = trim((string) ($data['modelo'] ?? ''));

        if ($matricula === '' || $marca === '' || $modelo === '') {
            json_error('Matrícula, marca y modelo son obligatorios.', 422);
        }

        $personaId = !empty($data['persona_id']) ? (int) $data['persona_id'] : null;
        $anio = !empty($data['anio']) ? (int) $data['anio'] : null;
        $estado = in_array($data['estado'] ?? '', ESTADOS_VEHICULO, true) ? (string) $data['estado'] : 'Activo';

        $stmt = $pdo->prepare('
            INSERT INTO vehiculos (persona_id, matricula, marca, modelo, anio, color, bastidor, fecha_itv, fecha_seguro, seguro_compania, num_poliza, estado, notas)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ');
        $stmt->execute([
            $personaId,
            $matricula,
            $marca,
            $modelo,
            $anio,
            trim((string) ($data['color'] ?? '')),
            strtoupper(trim((string) ($data['bastidor'] ?? ''))),
            !empty($data['fecha_itv']) ? (string) $data['fecha_itv'] : null,
            !empty($data['fecha_seguro']) ? (string) $data['fecha_seguro'] : null,
            trim((string) ($data['seguro_compania'] ?? '')),
            strtoupper(trim((string) ($data['num_poliza'] ?? ''))),
            $estado,
            trim((string) ($data['notas'] ?? '')),
        ]);

        $newId = (int) $pdo->lastInsertId();
        $row = $pdo->prepare('SELECT * FROM vehiculos WHERE id = ?');
        $row->execute([$newId]);
        json_response(format_vehiculo_row($row->fetch()), 201);
    }

    if ($method === 'PUT') {
        if ($targetId <= 0) {
            json_error('ID inválido', 400);
        }
        $data = read_json_body();
        $matricula = strtoupper(trim((string) ($data['matricula'] ?? '')));
        $marca = trim((string) ($data['marca'] ?? ''));
        $modelo = trim((string) ($data['modelo'] ?? ''));

        if ($matricula === '' || $marca === '' || $modelo === '') {
            json_error('Matrícula, marca y modelo son obligatorios.', 422);
        }

        $personaId = !empty($data['persona_id']) ? (int) $data['persona_id'] : null;
        $anio = !empty($data['anio']) ? (int) $data['anio'] : null;
        $estado = in_array($data['estado'] ?? '', ESTADOS_VEHICULO, true) ? (string) $data['estado'] : 'Activo';

        $stmt = $pdo->prepare('
            UPDATE vehiculos
            SET persona_id = ?, matricula = ?, marca = ?, modelo = ?, anio = ?, color = ?, bastidor = ?, fecha_itv = ?, fecha_seguro = ?, seguro_compania = ?, num_poliza = ?, estado = ?, notas = ?
            WHERE id = ?
        ');
        $stmt->execute([
            $personaId,
            $matricula,
            $marca,
            $modelo,
            $anio,
            trim((string) ($data['color'] ?? '')),
            strtoupper(trim((string) ($data['bastidor'] ?? ''))),
            !empty($data['fecha_itv']) ? (string) $data['fecha_itv'] : null,
            !empty($data['fecha_seguro']) ? (string) $data['fecha_seguro'] : null,
            trim((string) ($data['seguro_compania'] ?? '')),
            strtoupper(trim((string) ($data['num_poliza'] ?? ''))),
            $estado,
            trim((string) ($data['notas'] ?? '')),
            $targetId,
        ]);

        $row = $pdo->prepare('SELECT * FROM vehiculos WHERE id = ?');
        $row->execute([$targetId]);
        $updated = $row->fetch();
        if (!$updated) {
            json_error('Vehículo no encontrado', 404);
        }
        json_response(format_vehiculo_row($updated));
    }

    if ($method === 'DELETE') {
        if ($targetId <= 0) {
            json_error('ID inválido', 400);
        }
        // Limpiar documentos exclusivos del vehículo (sin persona asociada) para no dejar huérfanos
        $orphanStmt = $pdo->prepare('SELECT id, archivo_url FROM documentos WHERE vehiculo_id = ? AND persona_id IS NULL');
        $orphanStmt->execute([$targetId]);
        foreach ($orphanStmt->fetchAll() as $doc) {
            safe_delete_stored_file((string) ($doc['archivo_url'] ?? ''));
            $delDoc = $pdo->prepare('DELETE FROM documentos WHERE id = ?');
            $delDoc->execute([(int) $doc['id']]);
        }

        $stmt = $pdo->prepare('DELETE FROM vehiculos WHERE id = ?');
        $stmt->execute([$targetId]);
        json_response(['deleted' => true, 'id' => $targetId]);
    }

    json_error('Método no permitido', 405);
} catch (PDOException $e) {
    if ($e->getCode() === '23000') {
        json_error('Ya existe un vehículo con esa matrícula.', 409);
    }
    json_error('Error de base de datos', 500);
}
