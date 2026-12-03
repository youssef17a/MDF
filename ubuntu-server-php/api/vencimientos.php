<?php
declare(strict_types=1);

require_once dirname(__DIR__) . '/config/reminders.php';

$pdo = get_db();
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

if ($method !== 'GET') {
    json_error('Método no permitido', 405);
}

require_auth($pdo, ['consulta', 'editor', 'admin']);

$cfg = get_smtp_settings_raw($pdo);
$defaultDays = max(1, min(90, (int) ($cfg['days_before'] ?? 7)));
json_response(collect_family_expirations($pdo, $defaultDays));
