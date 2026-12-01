<?php
declare(strict_types=1);

require_once __DIR__ . '/../config/db.php';

$pdo = get_db();
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$action = $_GET['action'] ?? '';

function issue_session(PDO $pdo, int $userId): string
{
    $token = bin2hex(random_bytes(32));
    $hash = hash('sha256', $token);
    $stmt = $pdo->prepare('INSERT INTO sesiones (token_hash, usuario_id, expires_at) VALUES (?, ?, DATE_ADD(NOW(), INTERVAL 7 DAY))');
    $stmt->execute([$hash, $userId]);
    return $token;
}

if ($method === 'GET' && $action === 'status') {
    $count = (int) $pdo->query('SELECT COUNT(*) FROM usuarios')->fetchColumn();
    json_response(['needsSetup' => $count === 0]);
}

if ($method === 'GET' && $action === 'me') {
    $user = require_auth($pdo);
    json_response(['user' => $user]);
}

if ($method === 'POST' && $action === 'setup') {
    $count = (int) $pdo->query('SELECT COUNT(*) FROM usuarios')->fetchColumn();
    if ($count > 0) {
        json_error('El administrador inicial ya fue configurado.', 403);
    }

    $data = read_json_body();
    $username = strtolower(trim((string) ($data['username'] ?? 'admin')));
    $nombre = trim((string) ($data['nombre_completo'] ?? 'Administrador'));
    $password = (string) ($data['password'] ?? '');

    if ($username === '' || strlen($password) < 6) {
        json_error('Usuario obligatorio y contraseña de al menos 6 caracteres.', 422);
    }

    $hash = password_hash($password, PASSWORD_DEFAULT);
    $stmt = $pdo->prepare('INSERT INTO usuarios (username, nombre_completo, password_hash, rol, activo) VALUES (?, ?, ?, "admin", 1)');
    $stmt->execute([$username, $nombre, $hash]);
    $userId = (int) $pdo->lastInsertId();
    $token = issue_session($pdo, $userId);

    json_response([
        'token' => $token,
        'user'  => ['id' => $userId, 'username' => $username, 'nombre_completo' => $nombre, 'rol' => 'admin'],
    ], 201);
}

if ($method === 'POST' && $action === 'login') {
    $data = read_json_body();
    $username = strtolower(trim((string) ($data['username'] ?? '')));
    $password = (string) ($data['password'] ?? '');

    $stmt = $pdo->prepare('SELECT * FROM usuarios WHERE username = ? AND activo = 1 LIMIT 1');
    $stmt->execute([$username]);
    $user = $stmt->fetch();

    if (!$user || !password_verify($password, $user['password_hash'])) {
        json_error('Usuario o contraseña incorrectos.', 401);
    }

    $token = issue_session($pdo, (int) $user['id']);
    json_response([
        'token' => $token,
        'user'  => [
            'id'              => (int) $user['id'],
            'username'        => $user['username'],
            'nombre_completo' => $user['nombre_completo'],
            'rol'             => $user['rol'],
        ],
    ]);
}

if ($method === 'POST' && $action === 'change-password') {
    $user = require_auth($pdo);
    $data = read_json_body();
    $current = (string) ($data['current_password'] ?? '');
    $next = (string) ($data['new_password'] ?? '');

    if (strlen($next) < 6) {
        json_error('La nueva contraseña debe tener al menos 6 caracteres.', 422);
    }

    $stmt = $pdo->prepare('SELECT password_hash FROM usuarios WHERE id = ?');
    $stmt->execute([$user['id']]);
    $row = $stmt->fetch();

    if (!$row || !password_verify($current, $row['password_hash'])) {
        json_error('La contraseña actual no es correcta.', 401);
    }

    $newHash = password_hash($next, PASSWORD_DEFAULT);
    $upd = $pdo->prepare('UPDATE usuarios SET password_hash = ? WHERE id = ?');
    $upd->execute([$newHash, $user['id']]);

    json_response(['updated' => true]);
}

if ($method === 'POST' && $action === 'logout') {
    $token = get_bearer_token();
    if ($token) {
        $stmt = $pdo->prepare('DELETE FROM sesiones WHERE token_hash = ?');
        $stmt->execute([hash('sha256', $token)]);
    }
    json_response(['loggedOut' => true]);
}

json_error('Acción no válida', 404);
