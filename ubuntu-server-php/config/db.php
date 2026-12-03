<?php
declare(strict_types=1);

function load_mdf_config(): array
{
    static $config = null;
    if ($config !== null) {
        return $config;
    }

    $paths = [];
    $envPath = getenv('MDF_CONFIG_PATH');
    if (is_string($envPath) && $envPath !== '') {
        $paths[] = $envPath;
    }
    $paths[] = '/etc/mdf/config.php';

    foreach ($paths as $candidate) {
        if (is_file($candidate) && is_readable($candidate)) {
            $loaded = require $candidate;
            if (is_array($loaded)) {
                $config = $loaded;
                return $config;
            }
        }
    }

    http_response_code(500);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode(['error' => 'Configuración de MDF no encontrada en /etc/mdf/config.php.']);
    exit;
}

function get_storage_dir(): string
{
    $cfg = load_mdf_config();
    $dir = (string) ($cfg['storage']['uploads_dir'] ?? '/var/lib/mdf/uploads');
    if (!is_dir($dir)) {
        @mkdir($dir, 0750, true);
    }
    return rtrim($dir, DIRECTORY_SEPARATOR);
}

function get_max_file_bytes(): int
{
    $cfg = load_mdf_config();
    return (int) ($cfg['storage']['max_file_bytes'] ?? (15 * 1024 * 1024));
}

function get_db(): PDO
{
    static $pdo = null;
    if ($pdo instanceof PDO) {
        return $pdo;
    }

    $cfg = load_mdf_config();
    $db = $cfg['db'] ?? [];
    $host = (string) ($db['host'] ?? '127.0.0.1');
    $port = (string) ($db['port'] ?? '3306');
    $name = (string) ($db['name'] ?? 'mdf_db');
    $user = (string) ($db['user'] ?? 'mdf_user');
    $pass = (string) ($db['pass'] ?? '');
    $charset = (string) ($db['charset'] ?? 'utf8mb4');

    $dsn = sprintf('mysql:host=%s;port=%s;dbname=%s;charset=%s', $host, $port, $name, $charset);
    $pdo = new PDO($dsn, $user, $pass, [
        PDO::ATTR_ERRMODE            => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        PDO::ATTR_EMULATE_PREPARES   => false,
    ]);

    return $pdo;
}

function send_security_headers(): void
{
    header('Content-Type: application/json; charset=utf-8');
    header('X-Content-Type-Options: nosniff');
    header('Cache-Control: no-store, private');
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
    send_security_headers();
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
    $header = $_SERVER['HTTP_AUTHORIZATION'] ?? $_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ?? '';
    if ($header === '' && function_exists('apache_request_headers')) {
        $headers = apache_request_headers();
        if (is_array($headers)) {
            $header = $headers['Authorization'] ?? $headers['authorization'] ?? '';
        }
    }
    if (preg_match('/^Bearer\s+([A-Za-z0-9\-_]+)$/i', trim((string) $header), $m)) {
        return $m[1];
    }
    return null;
}

function hash_user_password(string $password): string
{
    $algo = defined('PASSWORD_ARGON2ID') ? PASSWORD_ARGON2ID : PASSWORD_DEFAULT;
    return password_hash($password, $algo);
}

function require_auth(PDO $pdo, array $allowedRoles = ['consulta', 'editor', 'admin']): array
{
    $token = get_bearer_token();
    if (!$token) {
        json_error('Debes iniciar sesión para continuar.', 401);
    }

    // Limpieza periódica de sesiones caducadas
    if (random_int(1, 25) === 1) {
        $pdo->exec('DELETE FROM sesiones WHERE expires_at <= NOW()');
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
        json_error('Sesión expirada o no válida.', 401);
    }
    if (!in_array($user['rol'], $allowedRoles, true)) {
        json_error('No tienes permisos suficientes para realizar esta acción.', 403);
    }

    $user['id'] = (int) $user['id'];
    $user['activo'] = (int) $user['activo'];
    return $user;
}

function normalize_rotation_deg(mixed $deg): float
{
    $val = is_numeric($deg) ? (float) $deg : 0.0;
    if (!is_finite($val)) {
        return 0.0;
    }
    $norm = fmod(fmod($val, 360.0) + 360.0, 360.0);
    if ($norm > 180.0) {
        $norm -= 360.0;
    }
    return round($norm, 2);
}

function format_doc_row(array $row): array
{
    $row['id'] = (int) $row['id'];
    $row['persona_id'] = isset($row['persona_id']) && $row['persona_id'] !== null ? (int) $row['persona_id'] : null;
    $row['vehiculo_id'] = isset($row['vehiculo_id']) && $row['vehiculo_id'] !== null ? (int) $row['vehiculo_id'] : null;
    $row['es_principal_dni'] = (int) ($row['es_principal_dni'] ?? 0);
    $row['crop_x'] = (float) ($row['crop_x'] ?? 0);
    $row['crop_y'] = (float) ($row['crop_y'] ?? 0);
    $row['crop_w'] = (float) ($row['crop_w'] ?? 100);
    $row['crop_h'] = (float) ($row['crop_h'] ?? 100);
    $row['rotacion'] = round((float) ($row['rotacion'] ?? 0), 2);
    $row['pagina_pdf'] = (int) ($row['pagina_pdf'] ?? 1);
    $row['aviso_silenciado'] = (int) ($row['aviso_silenciado'] ?? 0);
    $row['archivo_url'] = '/api/files/documento/' . $row['id'];
    return $row;
}

function format_multa_row(array $row): array
{
    $row['id'] = (int) $row['id'];
    $row['persona_id'] = (int) $row['persona_id'];
    $row['vehiculo_id'] = isset($row['vehiculo_id']) && $row['vehiculo_id'] !== null ? (int) $row['vehiculo_id'] : null;
    $row['archivo_url'] = !empty($row['archivo_url']) ? ('/api/files/multa/' . $row['id']) : null;
    return $row;
}

function safe_delete_stored_file(?string $storedName): void
{
    if ($storedName === null || $storedName === '') {
        return;
    }
    $storageDir = realpath(get_storage_dir());
    if (!$storageDir) {
        return;
    }
    $baseName = basename(ltrim($storedName, '/'));
    $target = realpath($storageDir . DIRECTORY_SEPARATOR . $baseName);
    if ($target && str_starts_with($target, $storageDir . DIRECTORY_SEPARATOR) && is_file($target)) {
        @unlink($target);
    }
}

function get_smtp_cipher_key(): string
{
    $cfg = load_mdf_config();
    $seed = (string) ($cfg['app']['smtp_secret'] ?? ($cfg['db']['pass'] ?? 'mdf-default-local-seed'));
    return hash_hmac('sha256', 'mdf-smtp-aes-key-v1', $seed, true);
}

function encrypt_secret(string $plaintext): string
{
    if ($plaintext === '') {
        return '';
    }
    $key = get_smtp_cipher_key();
    $iv = random_bytes(12);
    $tag = '';
    $cipher = openssl_encrypt($plaintext, 'aes-256-gcm', $key, OPENSSL_RAW_DATA, $iv, $tag);
    if ($cipher === false) {
        throw new RuntimeException('No se pudo cifrar el secreto SMTP.');
    }
    return base64_encode($iv . $tag . $cipher);
}

function decrypt_secret(?string $encoded): string
{
    if ($encoded === null || $encoded === '') {
        return '';
    }
    $raw = base64_decode($encoded, true);
    if ($raw === false || strlen($raw) <= 28) {
        return '';
    }
    $iv = substr($raw, 0, 12);
    $tag = substr($raw, 12, 16);
    $cipher = substr($raw, 28);
    $key = get_smtp_cipher_key();
    $plain = openssl_decrypt($cipher, 'aes-256-gcm', $key, OPENSSL_RAW_DATA, $iv, $tag);
    return $plain === false ? '' : $plain;
}

/**
 * Parsea peticiones PUT multipart/form-data (PHP solo rellena $_POST/$_FILES en POST).
 * Devuelve ['fields' => array, 'file' => ?array('tmp_name', 'name', 'size', 'cleanup')].
 */
function parse_multipart_put(): array
{
    $contentType = $_SERVER['CONTENT_TYPE'] ?? '';
    if (!preg_match('/boundary=(?:"([^"]+)"|([^\s;]+))/i', $contentType, $m)) {
        return ['fields' => read_json_body(), 'file' => null];
    }
    $boundary = $m[1] !== '' ? $m[1] : $m[2];
    $raw = file_get_contents('php://input');
    if ($raw === false || $raw === '') {
        return ['fields' => [], 'file' => null];
    }

    $fields = [];
    $file = null;
    $parts = explode('--' . $boundary, $raw);

    foreach ($parts as $part) {
        if ($part === '' || $part === "--\r\n" || $part === "--" || $part === "\r\n") {
            continue;
        }
        $part = ltrim($part, "\r\n");
        $sepPos = strpos($part, "\r\n\r\n");
        if ($sepPos === false) {
            continue;
        }
        $rawHeaders = substr($part, 0, $sepPos);
        $body = substr($part, $sepPos + 4);
        if (str_ends_with($body, "\r\n")) {
            $body = substr($body, 0, -2);
        }

        if (!preg_match('/name="([^"]+)"/', $rawHeaders, $nm)) {
            continue;
        }
        $fieldName = $nm[1];

        if (preg_match('/filename="([^"]*)"/', $rawHeaders, $fn)) {
            $origName = $fn[1];
            if ($origName !== '' && $body !== '') {
                $tmp = tempnam(sys_get_temp_dir(), 'mdf_put_');
                if ($tmp !== false) {
                    file_put_contents($tmp, $body);
                    $file = [
                        'name'     => basename($origName),
                        'tmp_name' => $tmp,
                        'size'     => strlen($body),
                    ];
                }
            }
        } else {
            $fields[$fieldName] = $body;
        }
    }

    return ['fields' => $fields, 'file' => $file];
}
