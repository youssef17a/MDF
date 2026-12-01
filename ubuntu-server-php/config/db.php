<?php
declare(strict_types=1);

header('Content-Type: application/json; charset=utf-8');
header('X-Content-Type-Options: nosniff');

function get_db(): PDO
{
    static $pdo = null;
    if ($pdo instanceof PDO) {
        return $pdo;
    }

    $host = getenv('EXPEDIENTE_DB_HOST') ?: '127.0.0.1';
    $port = getenv('EXPEDIENTE_DB_PORT') ?: '3306';
    $name = getenv('EXPEDIENTE_DB_NAME') ?: 'expediente_db';
    $user = getenv('EXPEDIENTE_DB_USER') ?: 'expediente_user';
    $pass = getenv('EXPEDIENTE_DB_PASS') ?: '';

    $envFile = dirname(__DIR__) . '/.env.php';
    if ($pass === '' && is_file($envFile)) {
        $cfg = require $envFile;
        if (is_array($cfg)) {
            $host = $cfg['host'] ?? $host;
            $port = $cfg['port'] ?? $port;
            $name = $cfg['name'] ?? $name;
            $user = $cfg['user'] ?? $user;
            $pass = $cfg['pass'] ?? $pass;
        }
    }

    $dsn = sprintf('mysql:host=%s;port=%s;dbname=%s;charset=utf8mb4', $host, $port, $name);
    $pdo = new PDO($dsn, $user, $pass, [
        PDO::ATTR_ERRMODE            => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        PDO::ATTR_EMULATE_PREPARES   => false,
    ]);

    return $pdo;
}

function read_json_body(): array
{
    $raw = file_get_contents('php://input');
    if ($raw === false || trim($raw) === '') {
        return [];
    }
    $decoded = json_decode($raw, true);
    return is_array($decoded) ? $decoded : [];
}

function json_response(mixed $data, int $status = 200): never
{
    http_response_code($status);
    echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function json_error(string $message, int $status = 400): never
{
    json_response(['error' => $message], $status);
}

function get_bearer_token(): ?string
{
    $header = $_SERVER['HTTP_AUTHORIZATION'] ?? '';
    if ($header === '' && function_exists('apache_request_headers')) {
        $headers = apache_request_headers();
        $header = $headers['Authorization'] ?? $headers['authorization'] ?? '';
    }
    if (preg_match('/^Bearer\s+([A-Za-z0-9\-_]+)$/i', trim($header), $m)) {
        return $m[1];
    }
    return null;
}

function require_auth(PDO $pdo, array $allowedRoles = ['consulta', 'editor', 'admin']): array
{
    $token = get_bearer_token();
    if (!$token) {
        json_error('No autenticado', 401);
    }

    $hash = hash('sha256', $token);
    $stmt = $pdo->prepare('
        SELECT u.id, u.username, u.nombre_completo, u.rol, u.activo
        FROM sesiones s
        INNER JOIN usuarios u ON u.id = s.usuario_id
        WHERE s.token_hash = ? AND s.expires_at > NOW() AND u.activo = 1
        LIMIT 1
    ');
    $stmt->execute([$hash]);
    $user = $stmt->fetch();

    if (!$user) {
        json_error('Sesión expirada o inválida', 401);
    }
    if (!in_array($user['rol'], $allowedRoles, true)) {
        json_error('No tienes permisos suficientes para esta acción', 403);
    }

    return $user;
}
