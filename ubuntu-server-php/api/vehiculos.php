<?php
declare(strict_types=1);

require_once __DIR__ . '/../config/db.php';

$pdo = get_db();
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

try {
    if ($method === 'GET') {
        require_auth($pdo, ['consulta', 'editor', 'admin']);
        $personaId = isset($_GET['persona_id']) ? (int) $_GET['persona_id'] : 0;
        if ($personaId > 0) {
            $stmt = $pdo->prepare('
                SELECT v.*, CONCAT(p.nombre, " ", p.apellidos) AS persona_nombre, p.dni AS persona_dni
                FROM vehiculos v
                LEFT JOIN personas p ON p.id = v.persona_id
                WHERE v.persona_id = ?
                ORDER BY v.id DESC
            ');
            $stmt->execute([$personaId]);
            json_response($stmt->fetchAll());
        }

        $stmt = $pdo->query('
            SELECT v.*, CONCAT(p.nombre, " ", p.apellidos) AS persona_nombre, p.dni AS persona_dni,
                (SELECT COUNT(*) FROM multas m WHERE m.vehiculo_id = v.id) AS total_multas
            FROM vehiculos v
            LEFT JOIN personas p ON p.id = v.persona_id
            ORDER BY v.matricula ASC
        ');
        json_response($stmt->fetchAll());
    }

    require_auth($pdo, ['editor', 'admin']);

    if ($method === 'POST') {
        $data = read_json_body();
        $matricula = strtoupper(trim((string) ($data['matricula'] ?? '')));
        $marca = trim((string) ($data['marca'] ?? ''));
        $modelo = trim((string) ($data['modelo'] ?? ''));

        if ($matricula === '' || $marca === '' || $modelo === '') {
            json_error('Matrícula, marca y modelo son obligatorios', 422);
        }

        $personaId = !empty($data['persona_id']) ? (int) $data['persona_id'] : null;
        $anio = !empty($data['anio']) ? (int) $data['anio'] : null;
        $estado = in_array($data['estado'] ?? '', ['Activo', 'Baja temporal', 'Vendido'], true)
            ? $data['estado']
            : 'Activo';

        $stmt = $pdo->prepare('
            INSERT INTO vehiculos (persona_id, matricula, marca, modelo, anio, color, bastidor, fecha_itv, seguro_compania, estado, notas)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ');
        $stmt->execute([
            $personaId,
            $matricula,
            $marca,
            $modelo,
            $anio,
            trim((string) ($data['color'] ?? '')),
            strtoupper(trim((string) ($data['bastidor'] ?? ''))),
            ($data['fecha_itv'] ?? '') !== '' ? $data['fecha_itv'] : null,
            trim((string) ($data['seguro_compania'] ?? '')),
            $estado,
            trim((string) ($data['notas'] ?? '')),
        ]);

        $newId = (int) $pdo->lastInsertId();
        $row = $pdo->prepare('SELECT * FROM vehiculos WHERE id = ?');
        $row->execute([$newId]);
        json_response($row->fetch(), 201);
    }

    if ($method === 'PUT') {
        $id = (int) ($_GET['id'] ?? 0);
        if ($id <= 0) {
            json_error('ID inválido', 400);
        }
        $data = read_json_body();
        $matricula = strtoupper(trim((string) ($data['matricula'] ?? '')));
        $marca = trim((string) ($data['marca'] ?? ''));
        $modelo = trim((string) ($data['modelo'] ?? ''));

        if ($matricula === '' || $marca === '' || $modelo === '') {
            json_error('Matrícula, marca y modelo son obligatorios', 422);
        }

        $personaId = !empty($data['persona_id']) ? (int) $data['persona_id'] : null;
        $anio = !empty($data['anio']) ? (int) $data['anio'] : null;
        $estado = in_array($data['estado'] ?? '', ['Activo', 'Baja temporal', 'Vendido'], true)
            ? $data['estado']
            : 'Activo';

        $stmt = $pdo->prepare('
            UPDATE vehiculos
            SET persona_id = ?, matricula = ?, marca = ?, modelo = ?, anio = ?, color = ?, bastidor = ?, fecha_itv = ?, seguro_compania = ?, estado = ?, notas = ?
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
            ($data['fecha_itv'] ?? '') !== '' ? $data['fecha_itv'] : null,
            trim((string) ($data['seguro_compania'] ?? '')),
            $estado,
            trim((string) ($data['notas'] ?? '')),
            $id,
        ]);

        $row = $pdo->prepare('SELECT * FROM vehiculos WHERE id = ?');
        $row->execute([$id]);
        json_response($row->fetch() ?: ['id' => $id]);
    }

    if ($method === 'DELETE') {
        $id = (int) ($_GET['id'] ?? 0);
        if ($id <= 0) {
            json_error('ID inválido', 400);
        }
        $stmt = $pdo->prepare('DELETE FROM vehiculos WHERE id = ?');
        $stmt->execute([$id]);
        json_response(['deleted' => true, 'id' => $id]);
    }

    json_error('Método no permitido', 405);
} catch (PDOException $e) {
    if ($e->getCode() === '23000') {
        json_error('Ya existe un vehículo con esa matrícula', 409);
    }
    json_error('Error de base de datos', 500);
}
