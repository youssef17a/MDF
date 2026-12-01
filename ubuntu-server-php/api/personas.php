<?php
declare(strict_types=1);

require_once __DIR__ . '/../config/db.php';

$pdo = get_db();
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

try {
    if ($method === 'GET') {
        require_auth($pdo, ['consulta', 'editor', 'admin']);
        if (isset($_GET['id'])) {
            $id = (int) $_GET['id'];
            $stmt = $pdo->prepare('SELECT * FROM personas WHERE id = ?');
            $stmt->execute([$id]);
            $persona = $stmt->fetch();
            if (!$persona) {
                json_error('Persona no encontrada', 404);
            }

            $docsStmt = $pdo->prepare('SELECT * FROM documentos WHERE persona_id = ? ORDER BY es_principal_dni DESC, created_at DESC');
            $docsStmt->execute([$id]);

            $vehStmt = $pdo->prepare('SELECT * FROM vehiculos WHERE persona_id = ? ORDER BY created_at DESC');
            $vehStmt->execute([$id]);

            $mulStmt = $pdo->prepare('
                SELECT m.*, v.matricula AS vehiculo_matricula
                FROM multas m
                LEFT JOIN vehiculos v ON v.id = m.vehiculo_id
                WHERE m.persona_id = ?
                ORDER BY m.fecha_infraccion DESC, m.id DESC
            ');
            $mulStmt->execute([$id]);

            $persona['documentos'] = $docsStmt->fetchAll();
            $persona['vehiculos'] = $vehStmt->fetchAll();
            $persona['multas'] = $mulStmt->fetchAll();
            json_response($persona);
        }

        $q = trim((string) ($_GET['q'] ?? ''));
        if ($q !== '') {
            $like = '%' . $q . '%';
            $stmt = $pdo->prepare('
                SELECT p.*,
                    (SELECT COUNT(*) FROM documentos d WHERE d.persona_id = p.id) AS total_documentos,
                    (SELECT COUNT(*) FROM vehiculos v WHERE v.persona_id = p.id) AS total_vehiculos,
                    (SELECT COUNT(*) FROM multas m WHERE m.persona_id = p.id) AS total_multas
                FROM personas p
                WHERE p.nombre LIKE ? OR p.apellidos LIKE ? OR p.dni LIKE ? OR p.num_soporte LIKE ? OR p.telefono LIKE ? OR p.email LIKE ?
                ORDER BY p.apellidos ASC, p.nombre ASC
            ');
            $stmt->execute([$like, $like, $like, $like, $like, $like]);
        } else {
            $stmt = $pdo->query('
                SELECT p.*,
                    (SELECT COUNT(*) FROM documentos d WHERE d.persona_id = p.id) AS total_documentos,
                    (SELECT COUNT(*) FROM vehiculos v WHERE v.persona_id = p.id) AS total_vehiculos,
                    (SELECT COUNT(*) FROM multas m WHERE m.persona_id = p.id) AS total_multas
                FROM personas p
                ORDER BY p.apellidos ASC, p.nombre ASC
            ');
        }
        json_response($stmt->fetchAll());
    }

    require_auth($pdo, ['editor', 'admin']);

    if ($method === 'POST') {
        $data = read_json_body();
        $nombre = trim((string) ($data['nombre'] ?? ''));
        $apellidos = trim((string) ($data['apellidos'] ?? ''));
        $dni = strtoupper(trim((string) ($data['dni'] ?? '')));

        if ($nombre === '' || $apellidos === '' || $dni === '') {
            json_error('Nombre, apellidos y DNI son obligatorios', 422);
        }

        $stmt = $pdo->prepare('
            INSERT INTO personas (nombre, apellidos, dni, num_soporte, fecha_nacimiento, fecha_validez, lugar_nacimiento, nacionalidad, sexo, telefono, email, direccion, ciudad, codigo_postal, notas)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ');
        $stmt->execute([
            $nombre,
            $apellidos,
            $dni,
            strtoupper(trim((string) ($data['num_soporte'] ?? ''))),
            ($data['fecha_nacimiento'] ?? '') !== '' ? $data['fecha_nacimiento'] : null,
            ($data['fecha_validez'] ?? '') !== '' ? $data['fecha_validez'] : null,
            trim((string) ($data['lugar_nacimiento'] ?? '')),
            trim((string) ($data['nacionalidad'] ?? '')),
            trim((string) ($data['sexo'] ?? '')),
            trim((string) ($data['telefono'] ?? '')),
            trim((string) ($data['email'] ?? '')),
            trim((string) ($data['direccion'] ?? '')),
            trim((string) ($data['ciudad'] ?? '')),
            trim((string) ($data['codigo_postal'] ?? '')),
            trim((string) ($data['notas'] ?? '')),
        ]);

        $newId = (int) $pdo->lastInsertId();
        $row = $pdo->prepare('SELECT * FROM personas WHERE id = ?');
        $row->execute([$newId]);
        json_response($row->fetch(), 201);
    }

    if ($method === 'PUT') {
        $id = (int) ($_GET['id'] ?? 0);
        if ($id <= 0) {
            json_error('ID inválido', 400);
        }
        $data = read_json_body();
        $nombre = trim((string) ($data['nombre'] ?? ''));
        $apellidos = trim((string) ($data['apellidos'] ?? ''));
        $dni = strtoupper(trim((string) ($data['dni'] ?? '')));

        if ($nombre === '' || $apellidos === '' || $dni === '') {
            json_error('Nombre, apellidos y DNI son obligatorios', 422);
        }

        $stmt = $pdo->prepare('
            UPDATE personas
            SET nombre = ?, apellidos = ?, dni = ?, num_soporte = ?, fecha_nacimiento = ?, fecha_validez = ?, lugar_nacimiento = ?, nacionalidad = ?, sexo = ?, telefono = ?, email = ?, direccion = ?, ciudad = ?, codigo_postal = ?, notas = ?
            WHERE id = ?
        ');
        $stmt->execute([
            $nombre,
            $apellidos,
            $dni,
            strtoupper(trim((string) ($data['num_soporte'] ?? ''))),
            ($data['fecha_nacimiento'] ?? '') !== '' ? $data['fecha_nacimiento'] : null,
            ($data['fecha_validez'] ?? '') !== '' ? $data['fecha_validez'] : null,
            trim((string) ($data['lugar_nacimiento'] ?? '')),
            trim((string) ($data['nacionalidad'] ?? '')),
            trim((string) ($data['sexo'] ?? '')),
            trim((string) ($data['telefono'] ?? '')),
            trim((string) ($data['email'] ?? '')),
            trim((string) ($data['direccion'] ?? '')),
            trim((string) ($data['ciudad'] ?? '')),
            trim((string) ($data['codigo_postal'] ?? '')),
            trim((string) ($data['notas'] ?? '')),
            $id,
        ]);

        $row = $pdo->prepare('SELECT * FROM personas WHERE id = ?');
        $row->execute([$id]);
        json_response($row->fetch() ?: ['id' => $id]);
    }

    if ($method === 'DELETE') {
        $id = (int) ($_GET['id'] ?? 0);
        if ($id <= 0) {
            json_error('ID inválido', 400);
        }

        $uploadsBase = realpath(dirname(__DIR__) . '/uploads');
        $docsStmt = $pdo->prepare('SELECT archivo_url FROM documentos WHERE persona_id = ?');
        $docsStmt->execute([$id]);
        foreach ($docsStmt->fetchAll() as $doc) {
            $rel = ltrim((string) $doc['archivo_url'], '/');
            if ($uploadsBase && str_starts_with($rel, 'uploads/')) {
                $target = realpath(dirname(__DIR__) . '/' . $rel);
                if ($target && str_starts_with($target, $uploadsBase . DIRECTORY_SEPARATOR) && is_file($target)) {
                    @unlink($target);
                }
            }
        }

        $stmt = $pdo->prepare('DELETE FROM personas WHERE id = ?');
        $stmt->execute([$id]);
        json_response(['deleted' => true, 'id' => $id]);
    }

    json_error('Método no permitido', 405);
} catch (PDOException $e) {
    if ($e->getCode() === '23000') {
        json_error('Ya existe una persona registrada con ese DNI', 409);
    }
    json_error('Error de base de datos', 500);
}
