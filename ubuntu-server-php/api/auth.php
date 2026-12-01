<?php
declare(strict_types=1);

require_once dirname(__DIR__) . '/config/db.php';

$pdo = get_db();
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$action = $routeAction ?? ($_GET['action'] ?? '');

function issue_session(PDO $pdo, int $userId): string
{
    $token = bin2hex(random_bytes(32));
    $hash = hash('sha256', $token);
    $stmt = $pdo->prepare('INSERT INTO sesiones (token_hash, usuario_id, expires_at) VALUES (?, ?, DATE_ADD(NOW(), INTERVAL 7 DAY))');
    $stmt->execute([$hash, $userId]);
    return $token;
}

function get_client_ip(): string
{
    $ip = (string) ($_SERVER['REMOTE_ADDR'] ?? '0.0.0.0');
    return substr($ip, 0, 45);
}

if ($method === 'GET' && $action === 'status') {
    $count = (int) $pdo->query('SELECT COUNT(*) FROM usuarios')->fetchColumn();
    json_response([
        'needsSetup'     => $count === 0,
        'hasEnvPasscode' => false,
    ]);
}

if ($method === 'GET' && $action === 'me') {
    $user = require_auth($pdo);
    json_response(['user' => $user]);
}

if ($method === 'POST' && $action === 'setup') {
    $count = (int) $pdo->query('SELECT COUNT(*) FROM usuarios')->fetchColumn();
    if ($count > 0) {
        json_error('El administrador inicial ya fue creado. Inicia sesión.', 409);
    }

    $data = read_json_body();
    $username = strtolower(trim((string) ($data['username'] ?? 'admin')));
    $nombre = trim((string) ($data['nombre_completo'] ?? 'Administrador'));
    $password = (string) ($data['password'] ?? '');

    if ($username === '' || mb_strlen($username) < 3) {
        json_error('El nombre de usuario debe tener al menos 3 caracteres.', 422);
    }
    if (strlen($password) < 6) {
        json_error('La contraseña debe tener al menos 6 caracteres.', 422);
    }

    $hash = hash_user_password($password);
    $stmt = $pdo->prepare('INSERT INTO usuarios (username, nombre_completo, password_hash, rol, activo) VALUES (?, ?, ?, "admin", 1)');
    $stmt->execute([$username, $nombre !== '' ? $nombre : 'Administrador', $hash]);

    $userId = (int) $pdo->lastInsertId();
    $token = issue_session($pdo, $userId);

    json_response([
        'token' => $token,
        'user'  => [
            'id'              => $userId,
            'username'        => $username,
            'nombre_completo' => $nombre !== '' ? $nombre : 'Administrador',
            'rol'             => 'admin',
        ],
    ], 201);
}

if ($method === 'POST' && $action === 'login') {
    $data = read_json_body();
    $username = strtolower(trim((string) ($data['username'] ?? '')));
    $password = (string) ($data['password'] ?? '');
    $clientIp = get_client_ip();

    if ($username === '' || $password === '') {
        json_error('Introduce usuario y contraseña.', 422);
    }

    // Limpiar intentos caducados (>15 min) y aplicar protección anti fuerza bruta
    $pdo->exec('DELETE FROM login_intentos WHERE attempted_at < DATE_SUB(NOW(), INTERVAL 15 MINUTE)');

    $checkUser = $pdo->prepare('
        SELECT COUNT(*) FROM login_intentos
        WHERE ip_address = ? AND username = ? AND attempted_at >= DATE_SUB(NOW(), INTERVAL 15 MINUTE)
    ');
    $checkUser->execute([$clientIp, $username]);
    $recentUserFails = (int) $checkUser->fetchColumn();

    $checkIp = $pdo->prepare('
        SELECT COUNT(*) FROM login_intentos
        WHERE ip_address = ? AND attempted_at >= DATE_SUB(NOW(), INTERVAL 15 MINUTE)
    ');
    $checkIp->execute([$clientIp]);
    $recentIpFails = (int) $checkIp->fetchColumn();

    if ($recentUserFails >= 5 || $recentIpFails >= 15) {
        json_error('Demasiados intentos fallidos. Espera 15 minutos antes de volver a intentarlo.', 429);
    }

    $stmt = $pdo->prepare('SELECT id, username, nombre_completo, password_hash, rol, activo FROM usuarios WHERE username = ? LIMIT 1');
    $stmt->execute([$username]);
    $user = $stmt->fetch();

    if (!$user || (int) $user['activo'] !== 1 || !password_verify($password, (string) $user['password_hash'])) {
        $log = $pdo->prepare('INSERT INTO login_intentos (ip_address, username) VALUES (?, ?)');
        $log->execute([$clientIp, substr($username, 0, 80)]);
        json_error('Usuario o contraseña incorrectos.', 401);
    }

    // Limpiar intentos previos al autenticar correctamente
    $clr = $pdo->prepare('DELETE FROM login_intentos WHERE ip_address = ? AND username = ?');
    $clr->execute([$clientIp, $username]);

    // Actualizar hash a Argon2id si se usaba un algoritmo anterior
    $algo = defined('PASSWORD_ARGON2ID') ? PASSWORD_ARGON2ID : PASSWORD_DEFAULT;
    if (password_needs_rehash((string) $user['password_hash'], $algo)) {
        $rehash = hash_user_password($password);
        $upd = $pdo->prepare('UPDATE usuarios SET password_hash = ? WHERE id = ?');
        $upd->execute([$rehash, (int) $user['id']]);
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

    if (!$row || !password_verify($current, (string) $row['password_hash'])) {
        json_error('La contraseña actual no es correcta.', 401);
    }

    $newHash = hash_user_password($next);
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
