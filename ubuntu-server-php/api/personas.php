<?php
declare(strict_types=1);

require_once dirname(__DIR__) . '/config/db.php';
require_once dirname(__DIR__) . '/config/reminders.php';

$pdo = get_db();
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$targetId = $routeId ?? (isset($_GET['id']) && ctype_digit((string) $_GET['id']) ? (int) $_GET['id'] : 0);
$subAction = $routeSub ?? '';

function format_persona_list_row(array $row): array
{
    $row['id'] = (int) $row['id'];
    $row['total_documentos'] = (int) ($row['total_documentos'] ?? 0);
    $row['total_vehiculos'] = (int) ($row['total_vehiculos'] ?? 0);
    $row['total_multas'] = (int) ($row['total_multas'] ?? 0);
    $dniDocId = isset($row['dni_doc_id']) && $row['dni_doc_id'] !== null ? (int) $row['dni_doc_id'] : 0;
    unset($row['dni_doc_id']);
    $row['dni_preview_url'] = $dniDocId > 0 ? ('/api/files/documento/' . $dniDocId) : null;
    return $row;
}

try {
    if ($method === 'GET') {
        require_auth($pdo, ['consulta', 'editor', 'admin']);
        if ($targetId > 0) {
            $stmt = $pdo->prepare('SELECT * FROM personas WHERE id = ?');
            $stmt->execute([$targetId]);
            $persona = $stmt->fetch();
            if (!$persona) {
                json_error('Persona no encontrada', 404);
            }
            $persona['id'] = (int) $persona['id'];

            $docsStmt = $pdo->prepare('
                SELECT d.*, v.matricula AS vehiculo_matricula, v.marca AS vehiculo_marca, v.modelo AS vehiculo_modelo
                FROM documentos d
                LEFT JOIN vehiculos v ON v.id = d.vehiculo_id
                WHERE d.persona_id = ?
                ORDER BY d.es_principal_dni DESC, d.id DESC
            ');
            $docsStmt->execute([$targetId]);
            $docs = array_map('format_doc_row', $docsStmt->fetchAll());

            $vehStmt = $pdo->prepare('
                SELECT v.*,
                    (SELECT COUNT(*) FROM documentos d WHERE d.vehiculo_id = v.id) AS total_documentos
                FROM vehiculos v
                WHERE v.persona_id = ?
                ORDER BY v.id DESC
            ');
            $vehStmt->execute([$targetId]);
            $vehiculos = $vehStmt->fetchAll();
            foreach ($vehiculos as &$v) {
                $v['id'] = (int) $v['id'];
                $v['persona_id'] = $v['persona_id'] !== null ? (int) $v['persona_id'] : null;
                $v['anio'] = $v['anio'] !== null ? (int) $v['anio'] : null;
                $v['total_documentos'] = (int) ($v['total_documentos'] ?? 0);
            }
            unset($v);

            $mulStmt = $pdo->prepare('
                SELECT m.*, v.matricula AS vehiculo_matricula, v.marca AS vehiculo_marca, v.modelo AS vehiculo_modelo
                FROM multas m
                LEFT JOIN vehiculos v ON v.id = m.vehiculo_id
                WHERE m.persona_id = ?
                ORDER BY m.fecha_infraccion DESC, m.id DESC
            ');
            $mulStmt->execute([$targetId]);
            $multas = array_map('format_multa_row', $mulStmt->fetchAll());

            $persona['documentos'] = $docs;
            $persona['vehiculos'] = $vehiculos;
            $persona['multas'] = $multas;
            json_response($persona);
        }

        $q = trim((string) ($_GET['q'] ?? ''));
        $baseSelect = "
            SELECT p.*,
                (SELECT COUNT(*) FROM documentos d WHERE d.persona_id = p.id) AS total_documentos,
                (SELECT COUNT(*) FROM vehiculos v WHERE v.persona_id = p.id) AS total_vehiculos,
                (SELECT COUNT(*) FROM multas m WHERE m.persona_id = p.id) AS total_multas,
                (SELECT d.id FROM documentos d WHERE d.persona_id = p.id AND (d.es_principal_dni = 1 OR d.tipo = 'DNI') ORDER BY d.es_principal_dni DESC, d.id ASC LIMIT 1) AS dni_doc_id
            FROM personas p
        ";
        if ($q !== '') {
            $like = '%' . $q . '%';
            $stmt = $pdo->prepare($baseSelect . '
                WHERE p.nombre LIKE ? OR p.apellidos LIKE ? OR p.parentesco LIKE ? OR p.dni LIKE ? OR p.num_soporte LIKE ? OR p.pasaporte_num LIKE ? OR p.telefono LIKE ? OR p.email LIKE ? OR p.ciudad LIKE ?
                ORDER BY p.apellidos ASC, p.nombre ASC
            ');
            $stmt->execute([$like, $like, $like, $like, $like, $like, $like, $like, $like]);
        } else {
            $stmt = $pdo->query($baseSelect . ' ORDER BY p.apellidos ASC, p.nombre ASC');
        }
        $rows = array_map('format_persona_list_row', $stmt->fetchAll());
        json_response($rows);
    }

    require_auth($pdo, ['editor', 'admin']);

    if ($method === 'POST' && $subAction === 'send-email') {
        if ($targetId <= 0) {
            json_error('ID inválido', 400);
        }
        $data = read_json_body();
        try {
            $rawInput = $data['to_emails'] ?? '';
            $toEmails = is_array($rawInput)
                ? array_values(array_filter(array_map(fn($s) => trim((string) $s), $rawInput)))
                : array_values(array_filter(array_map('trim', explode(',', (string) $rawInput))));
            if (count($toEmails) === 0) {
                $smtpCfg = get_smtp_settings_raw($pdo);
                $toEmails = array_values(array_filter(array_map('trim', explode(',', (string) ($smtpCfg['recipients'] ?? '')))));
            }
            $res = send_persona_profile_email($pdo, $targetId, [
                'toEmails' => $toEmails,
                'includePersonal' => !array_key_exists('include_personal', $data) || !empty($data['include_personal']),
                'includeExpirations' => !array_key_exists('include_expirations', $data) || !empty($data['include_expirations']),
                'includeMedical' => !array_key_exists('include_medical', $data) || !empty($data['include_medical']),
                'includeVehicles' => !array_key_exists('include_vehicles', $data) || !empty($data['include_vehicles']),
                'customMessage' => isset($data['custom_message']) ? (string) $data['custom_message'] : null,
            ]);
            json_response($res);
        } catch (Throwable $e) {
            json_error($e->getMessage() ?: 'Error enviando ficha por correo.', 400);
        }
    }

    if ($method === 'POST') {
        $data = read_json_body();
        $nombre = trim((string) ($data['nombre'] ?? ''));
        $apellidos = trim((string) ($data['apellidos'] ?? ''));
        $dni = strtoupper(trim((string) ($data['dni'] ?? '')));

        if ($nombre === '' || $apellidos === '' || $dni === '') {
            json_error('Nombre, apellidos y número de DNI son obligatorios.', 422);
        }

        $stmt = $pdo->prepare('
            INSERT INTO personas (
                nombre, apellidos, parentesco, dni, num_soporte, fecha_nacimiento, fecha_validez,
                pasaporte_num, pasaporte_validez, carnet_validez, seguridad_social, seguro_medico,
                grupo_sanguineo, alergias, lugar_nacimiento, nacionalidad, sexo,
                telefono, email, direccion, ciudad, codigo_postal, notas
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ');
        $stmt->execute([
            $nombre,
            $apellidos,
            trim((string) ($data['parentesco'] ?? '')),
            $dni,
            strtoupper(trim((string) ($data['num_soporte'] ?? ''))),
            !empty($data['fecha_nacimiento']) ? (string) $data['fecha_nacimiento'] : null,
            !empty($data['fecha_validez']) ? (string) $data['fecha_validez'] : null,
            strtoupper(trim((string) ($data['pasaporte_num'] ?? ''))),
            !empty($data['pasaporte_validez']) ? (string) $data['pasaporte_validez'] : null,
            !empty($data['carnet_validez']) ? (string) $data['carnet_validez'] : null,
            strtoupper(trim((string) ($data['seguridad_social'] ?? ''))),
            trim((string) ($data['numero_tsi'] ?? $data['seguro_medico'] ?? '')),
            strtoupper(trim((string) ($data['grupo_sanguineo'] ?? ''))),
            trim((string) ($data['alergias'] ?? '')),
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
        $created = $row->fetch();
        if ($created) {
            $created['id'] = (int) $created['id'];
        }
        json_response($created, 201);
    }

    if ($method === 'PUT') {
        if ($targetId <= 0) {
            json_error('ID inválido', 400);
        }
        $data = read_json_body();
        $nombre = trim((string) ($data['nombre'] ?? ''));
        $apellidos = trim((string) ($data['apellidos'] ?? ''));
        $dni = strtoupper(trim((string) ($data['dni'] ?? '')));

        if ($nombre === '' || $apellidos === '' || $dni === '') {
            json_error('Nombre, apellidos y número de DNI son obligatorios.', 422);
        }

        $stmt = $pdo->prepare('
            UPDATE personas
            SET nombre = ?, apellidos = ?, parentesco = ?, dni = ?, num_soporte = ?, fecha_nacimiento = ?, fecha_validez = ?,
                pasaporte_num = ?, pasaporte_validez = ?, carnet_validez = ?, seguridad_social = ?, seguro_medico = ?,
                grupo_sanguineo = ?, alergias = ?, lugar_nacimiento = ?, nacionalidad = ?, sexo = ?,
                telefono = ?, email = ?, direccion = ?, ciudad = ?, codigo_postal = ?, notas = ?
            WHERE id = ?
        ');
        $stmt->execute([
            $nombre,
            $apellidos,
            trim((string) ($data['parentesco'] ?? '')),
            $dni,
            strtoupper(trim((string) ($data['num_soporte'] ?? ''))),
            !empty($data['fecha_nacimiento']) ? (string) $data['fecha_nacimiento'] : null,
            !empty($data['fecha_validez']) ? (string) $data['fecha_validez'] : null,
            strtoupper(trim((string) ($data['pasaporte_num'] ?? ''))),
            !empty($data['pasaporte_validez']) ? (string) $data['pasaporte_validez'] : null,
            !empty($data['carnet_validez']) ? (string) $data['carnet_validez'] : null,
            strtoupper(trim((string) ($data['seguridad_social'] ?? ''))),
            trim((string) ($data['numero_tsi'] ?? $data['seguro_medico'] ?? '')),
            strtoupper(trim((string) ($data['grupo_sanguineo'] ?? ''))),
            trim((string) ($data['alergias'] ?? '')),
            trim((string) ($data['lugar_nacimiento'] ?? '')),
            trim((string) ($data['nacionalidad'] ?? '')),
            trim((string) ($data['sexo'] ?? '')),
            trim((string) ($data['telefono'] ?? '')),
            trim((string) ($data['email'] ?? '')),
            trim((string) ($data['direccion'] ?? '')),
            trim((string) ($data['ciudad'] ?? '')),
            trim((string) ($data['codigo_postal'] ?? '')),
            trim((string) ($data['notas'] ?? '')),
            $targetId,
        ]);

        $row = $pdo->prepare('SELECT * FROM personas WHERE id = ?');
        $row->execute([$targetId]);
        $updated = $row->fetch();
        if (!$updated) {
            json_error('Persona no encontrada', 404);
        }
        $updated['id'] = (int) $updated['id'];
        json_response($updated);
    }

    if ($method === 'DELETE') {
        if ($targetId <= 0) {
            json_error('ID inválido', 400);
        }

        $docsStmt = $pdo->prepare('SELECT archivo_url FROM documentos WHERE persona_id = ?');
        $docsStmt->execute([$targetId]);
        foreach ($docsStmt->fetchAll() as $doc) {
            safe_delete_stored_file((string) ($doc['archivo_url'] ?? ''));
        }

        $multaStmt = $pdo->prepare('SELECT archivo_url FROM multas WHERE persona_id = ?');
        $multaStmt->execute([$targetId]);
        foreach ($multaStmt->fetchAll() as $m) {
            safe_delete_stored_file($m['archivo_url'] !== null ? (string) $m['archivo_url'] : null);
        }

        $stmt = $pdo->prepare('DELETE FROM personas WHERE id = ?');
        $stmt->execute([$targetId]);
        json_response(['deleted' => true, 'id' => $targetId]);
    }

    json_error('Método no permitido', 405);
} catch (PDOException $e) {
    if ($e->getCode() === '23000') {
        json_error('Ya existe una persona registrada con ese DNI.', 409);
    }
    json_error('Error de base de datos', 500);
}
