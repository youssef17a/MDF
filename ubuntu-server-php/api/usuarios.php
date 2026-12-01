<?php
declare(strict_types=1);

require_once __DIR__ . '/../config/db.php';

$pdo = get_db();
$admin = require_auth($pdo, ['admin']);
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

const ROLES_VALIDOS = ['consulta', 'editor', 'admin'];

try {
    if ($method === 'GET') {
        $rows = $pdo->query('SELECT id, username, nombre_completo, rol, activo, created_at FROM usuarios ORDER BY id ASC')->fetchAll();
        json_response($rows);
    }

    if ($method === 'POST') {
        $data = read_json_body();
        $username = strtolower(trim((string) ($data['username'] ?? '')));
        $nombre = trim((string) ($data['nombre_completo'] ?? ''));
        $password = (string) ($data['password'] ?? '');
        $rol = in_array($data['rol'] ?? '', ROLES_VALIDOS, true) ? $data['rol'] : 'consulta';

        if ($username === '' || $nombre === '' || strlen($password) < 6) {
            json_error('Usuario, nombre completo y contraseña (mín. 6 caracteres) son obligatorios.', 422);
        }

        $hash = password_hash($password, PASSWORD_DEFAULT);
        $stmt = $pdo->prepare('INSERT INTO usuarios (username, nombre_completo, password_hash, rol, activo) VALUES (?, ?, ?, ?, 1)');
        $stmt->execute([$username, $nombre, $hash, $rol]);

        $newId = (int) $pdo->lastInsertId();
        $row = $pdo->prepare('SELECT id, username, nombre_completo, rol, activo, created_at FROM usuarios WHERE id = ?');
        $row->execute([$newId]);
        json_response($row->fetch(), 201);
    }

    if ($method === 'PUT' || $method === 'PATCH') {
        $id = (int) ($_GET['id'] ?? 0);
        if ($id <= 0) {
            json_error('ID inválido', 400);
        }
        $data = read_json_body();

        if (!empty($data['password'])) {
            if (strlen((string) $data['password']) < 6) {
                json_error('La contraseña debe tener al menos 6 caracteres.', 422);
            }
            $hash = password_hash((string) $data['password'], PASSWORD_DEFAULT);
            $stmt = $pdo->prepare('UPDATE usuarios SET password_hash = ? WHERE id = ?');
            $stmt->execute([$hash, $id]);
        }

        if (isset($data['rol']) && in_array($data['rol'], ROLES_VALIDOS, true)) {
            $stmt = $pdo->prepare('UPDATE usuarios SET rol = ? WHERE id = ?');
            $stmt->execute([$data['rol'], $id]);
        }

        if (isset($data['activo'])) {
            if ($id === (int) $admin['id'] && !$data['activo']) {
                json_error('No puedes desactivar tu propio usuario administrador.', 400);
            }
            $stmt = $pdo->prepare('UPDATE usuarios SET activo = ? WHERE id = ?');
            $stmt->execute([$data['activo'] ? 1 : 0, $id]);
        }

        $row = $pdo->prepare('SELECT id, username, nombre_completo, rol, activo, created_at FROM usuarios WHERE id = ?');
        $row->execute([$id]);
        json_response($row->fetch());
    }

    if ($method === 'DELETE') {
        $id = (int) ($_GET['id'] ?? 0);
        if ($id <= 0 || $id === (int) $admin['id']) {
            json_error('No se puede eliminar este usuario.', 400);
        }
        $stmt = $pdo->prepare('DELETE FROM usuarios WHERE id = ?');
        $stmt->execute([$id]);
        json_response(['deleted' => true, 'id' => $id]);
    }

    json_error('Método no permitido', 405);
} catch (PDOException $e) {
    if ($e->getCode() === '23000') {
        json_error('Ese nombre de usuario ya existe.', 409);
    }
    json_error('Error de base de datos', 500);
}
