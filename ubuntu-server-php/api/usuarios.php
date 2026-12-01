<?php
declare(strict_types=1);

require_once dirname(__DIR__) . '/config/db.php';

$pdo = get_db();
$admin = require_auth($pdo, ['admin']);
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$targetId = $routeId ?? (isset($_GET['id']) && ctype_digit((string) $_GET['id']) ? (int) $_GET['id'] : 0);

const ROLES_VALIDOS = ['consulta', 'editor', 'admin'];

try {
    if ($method === 'GET') {
        $rows = $pdo->query('SELECT id, username, nombre_completo, rol, activo, created_at FROM usuarios ORDER BY id ASC')->fetchAll();
        foreach ($rows as &$r) {
            $r['id'] = (int) $r['id'];
            $r['activo'] = (int) $r['activo'];
        }
        unset($r);
        json_response($rows);
    }

    if ($method === 'POST') {
        $data = read_json_body();
        $username = strtolower(trim((string) ($data['username'] ?? '')));
        $nombre = trim((string) ($data['nombre_completo'] ?? ''));
        $password = (string) ($data['password'] ?? '');
        $rol = in_array($data['rol'] ?? '', ROLES_VALIDOS, true) ? (string) $data['rol'] : 'consulta';

        if (mb_strlen($username) < 3 || $nombre === '' || strlen($password) < 6) {
            json_error('Usuario (mín. 3), nombre completo y contraseña (mín. 6 caracteres) son obligatorios.', 422);
        }

        $hash = hash_user_password($password);
        $stmt = $pdo->prepare('INSERT INTO usuarios (username, nombre_completo, password_hash, rol, activo) VALUES (?, ?, ?, ?, 1)');
        $stmt->execute([$username, $nombre, $hash, $rol]);

        $newId = (int) $pdo->lastInsertId();
        $row = $pdo->prepare('SELECT id, username, nombre_completo, rol, activo, created_at FROM usuarios WHERE id = ?');
        $row->execute([$newId]);
        $created = $row->fetch();
        if ($created) {
            $created['id'] = (int) $created['id'];
            $created['activo'] = (int) $created['activo'];
        }
        json_response($created, 201);
    }

    if ($method === 'PUT' || $method === 'PATCH') {
        if ($targetId <= 0) {
            json_error('ID inválido', 400);
        }
        $data = read_json_body();

        if (array_key_exists('rol', $data)) {
            $rol = (string) $data['rol'];
            if (!in_array($rol, ROLES_VALIDOS, true)) {
                json_error('Rol no válido', 422);
            }
            if ($targetId === (int) $admin['id'] && $rol !== 'admin') {
                json_error('No puedes quitarte el rol de administrador a ti mismo.', 400);
            }
            $stmt = $pdo->prepare('UPDATE usuarios SET rol = ? WHERE id = ?');
            $stmt->execute([$rol, $targetId]);
        }

        if (array_key_exists('nombre_completo', $data)) {
            $nombre = trim((string) $data['nombre_completo']);
            if ($nombre !== '') {
                $stmt = $pdo->prepare('UPDATE usuarios SET nombre_completo = ? WHERE id = ?');
                $stmt->execute([$nombre, $targetId]);
            }
        }

        if (array_key_exists('activo', $data)) {
            $activo = $data['activo'] ? 1 : 0;
            if ($targetId === (int) $admin['id'] && $activo === 0) {
                json_error('No puedes desactivar tu propio usuario.', 400);
            }
            $stmt = $pdo->prepare('UPDATE usuarios SET activo = ? WHERE id = ?');
            $stmt->execute([$activo, $targetId]);
            if ($activo === 0) {
                $delSess = $pdo->prepare('DELETE FROM sesiones WHERE usuario_id = ?');
                $delSess->execute([$targetId]);
            }
        }

        if (isset($data['password']) && (string) $data['password'] !== '') {
            $pass = (string) $data['password'];
            if (strlen($pass) < 6) {
                json_error('La contraseña debe tener al menos 6 caracteres.', 422);
            }
            $hash = hash_user_password($pass);
            $stmt = $pdo->prepare('UPDATE usuarios SET password_hash = ? WHERE id = ?');
            $stmt->execute([$hash, $targetId]);
        }

        $row = $pdo->prepare('SELECT id, username, nombre_completo, rol, activo, created_at FROM usuarios WHERE id = ?');
        $row->execute([$targetId]);
        $updated = $row->fetch();
        if (!$updated) {
            json_error('Usuario no encontrado', 404);
        }
        $updated['id'] = (int) $updated['id'];
        $updated['activo'] = (int) $updated['activo'];
        json_response($updated);
    }

    if ($method === 'DELETE') {
        if ($targetId <= 0) {
            json_error('ID inválido', 400);
        }
        if ($targetId === (int) $admin['id']) {
            json_error('No puedes eliminar tu propio usuario administrador.', 400);
        }
        $stmt = $pdo->prepare('DELETE FROM usuarios WHERE id = ?');
        $stmt->execute([$targetId]);
        json_response(['deleted' => true, 'id' => $targetId]);
    }

    json_error('Método no permitido', 405);
} catch (PDOException $e) {
    if ($e->getCode() === '23000') {
        json_error('Ya existe un usuario con ese identificador.', 409);
    }
    json_error('Error de base de datos', 500);
}
