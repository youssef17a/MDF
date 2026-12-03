<?php
declare(strict_types=1);

require_once dirname(__DIR__) . '/config/reminders.php';

$pdo = get_db();
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$action = $routeAction ?? '';

require_auth($pdo, ['admin']);

function public_smtp_response(PDO $pdo, array $cfg): array
{
    $daysBefore = max(1, min(90, (int) ($cfg['days_before'] ?? 7)));
    $notifyBirthdays = !isset($cfg['notify_birthdays']) || !empty($cfg['notify_birthdays']);
    $exp = collect_family_expirations($pdo, $daysBefore);
    $dueNow = array_values(array_filter($exp['items'], function (array $it) use ($daysBefore) {
        $d = (int) $it['dias_restantes'];
        $w = max(1, (int) ($it['avisar_dias_antes'] ?? $daysBefore));
        return $d >= 0 && $d <= $w;
    }));
    $dueBirthdays = $notifyBirthdays
        ? array_values(array_filter($exp['birthdays'], fn(array $b) => (int) $b['dias_restantes'] >= 0 && (int) $b['dias_restantes'] <= $daysBefore))
        : [];

    return [
        'enabled'                => !empty($cfg['enabled']),
        'host'                   => (string) ($cfg['host'] ?? ''),
        'port'                   => (int) ($cfg['port'] ?? 587),
        'encryption'             => (string) ($cfg['encryption'] ?? 'tls'),
        'username'               => (string) ($cfg['username'] ?? ''),
        'has_password'           => !empty($cfg['password_enc']),
        'from_email'             => (string) ($cfg['from_email'] ?? ''),
        'from_name'              => (string) ($cfg['from_name'] ?? 'MDF — Archivo Familiar'),
        'recipients'             => (string) ($cfg['recipients'] ?? ''),
        'days_before'            => $daysBefore,
        'send_on_expiry_day'     => !isset($cfg['send_on_expiry_day']) || !empty($cfg['send_on_expiry_day']),
        'notify_affected_person' => !isset($cfg['notify_affected_person']) || !empty($cfg['notify_affected_person']),
        'notify_birthdays'       => $notifyBirthdays,
        'last_run_at'            => $cfg['last_run_at'] ?? null,
        'last_status'            => $cfg['last_status'] ?? null,
        'last_message'           => $cfg['last_message'] ?? null,
        'pending_due_count'      => count($dueNow) + count($dueBirthdays),
    ];
}

try {
    if ($method === 'GET' && $action === '') {
        $cfg = get_smtp_settings_raw($pdo);
        json_response(public_smtp_response($pdo, $cfg));
    }

    if ($method === 'PUT' && $action === '') {
        $data = read_json_body();
        $cur = get_smtp_settings_raw($pdo);

        $enabled = !empty($data['enabled']) ? 1 : 0;
        $host = trim((string) ($data['host'] ?? ''));
        $port = max(1, min(65535, (int) ($data['port'] ?? 587)));
        $enc = in_array($data['encryption'] ?? 'tls', ['tls', 'ssl', 'none'], true) ? (string) $data['encryption'] : 'tls';
        $username = trim((string) ($data['username'] ?? ''));
        $fromEmail = trim((string) ($data['from_email'] ?? $username));
        $fromName = trim((string) ($data['from_name'] ?? 'MDF — Archivo Familiar')) ?: 'MDF — Archivo Familiar';
        $recipients = trim((string) ($data['recipients'] ?? ''));
        $daysBefore = max(1, min(90, (int) ($data['days_before'] ?? 7)));
        $sendOnDue = !array_key_exists('send_on_expiry_day', $data) || !empty($data['send_on_expiry_day']) ? 1 : 0;
        $notifyAffected = !array_key_exists('notify_affected_person', $data) || !empty($data['notify_affected_person']) ? 1 : 0;
        $notifyBirthdays = !array_key_exists('notify_birthdays', $data) || !empty($data['notify_birthdays']) ? 1 : 0;

        $passEnc = $cur['password_enc'] ?? null;
        if (!empty($data['clear_password'])) {
            $passEnc = null;
        } elseif (isset($data['password']) && (string) $data['password'] !== '') {
            $passEnc = encrypt_secret((string) $data['password']);
        }

        $stmt = $pdo->prepare('
            UPDATE smtp_config
            SET enabled = ?, host = ?, port = ?, encryption = ?, username = ?, password_enc = ?,
                from_email = ?, from_name = ?, recipients = ?, days_before = ?, send_on_expiry_day = ?,
                notify_affected_person = ?, notify_birthdays = ?
            WHERE id = 1
        ');
        $stmt->execute([
            $enabled,
            $host,
            $port,
            $enc,
            $username,
            $passEnc,
            $fromEmail,
            $fromName,
            $recipients,
            $daysBefore,
            $sendOnDue,
            $notifyAffected,
            $notifyBirthdays,
        ]);

        json_response(public_smtp_response($pdo, get_smtp_settings_raw($pdo)));
    }

    if ($method === 'POST' && $action === 'test') {
        $data = read_json_body();
        $cur = get_smtp_settings_raw($pdo);

        $host = trim((string) ($data['host'] ?? $cur['host'] ?? ''));
        $port = max(1, min(65535, (int) ($data['port'] ?? $cur['port'] ?? 587)));
        $enc = in_array($data['encryption'] ?? $cur['encryption'] ?? 'tls', ['tls', 'ssl', 'none'], true)
            ? (string) ($data['encryption'] ?? $cur['encryption'] ?? 'tls')
            : 'tls';
        $username = trim((string) ($data['username'] ?? $cur['username'] ?? ''));
        $password = (isset($data['password']) && (string) $data['password'] !== '')
            ? (string) $data['password']
            : decrypt_secret($cur['password_enc'] ?? null);
        $fromEmail = trim((string) ($data['from_email'] ?? $cur['from_email'] ?? $username));
        $fromName = trim((string) ($data['from_name'] ?? $cur['from_name'] ?? 'MDF — Archivo Familiar'));
        $testTo = trim((string) ($data['test_email'] ?? ''));
        $recipientsRaw = $testTo !== '' ? $testTo : (string) ($data['recipients'] ?? $cur['recipients'] ?? '');
        $toList = array_values(array_filter(array_map('trim', explode(',', $recipientsRaw))));

        send_smtp_email(
            [
                'host'       => $host,
                'port'       => $port,
                'encryption' => $enc,
                'username'   => $username,
                'password'   => $password,
                'from_email' => $fromEmail,
                'from_name'  => $fromName,
            ],
            $toList,
            'MDF — Prueba de conexión SMTP correcta',
            "Hola,\n\nLa configuración SMTP de MDF — Archivo Familiar funciona correctamente.\nRecibirás avisos automáticos antes de que caduquen DNI, pasaportes, ITV, seguros o recordatorios.",
            '<div style="background:#09090B;color:#f4f4f5;padding:20px;font-family:Arial,sans-serif;"><div style="max-width:520px;margin:0 auto;background:#121216;border:1px solid #27272a;border-radius:10px;padding:20px;"><h2 style="color:#ef4444;margin-top:0;">MDF — Prueba SMTP correcta</h2><p style="color:#d4d4d8;font-size:14px;">Tu servidor SMTP está correctamente configurado y enviará avisos automáticos antes de que caduquen documentos, ITV, pasaportes o seguros familiares.</p></div></div>'
        );

        json_response(['ok' => true, 'message' => 'Correo de prueba enviado a ' . implode(', ', $toList)]);
    }

    if ($method === 'POST' && $action === 'run-reminders') {
        $data = read_json_body();
        $force = !empty($data['force']);
        $res = dispatch_due_reminders($pdo, $force);
        json_response($res);
    }

    json_error('Ruta SMTP no encontrada', 404);
} catch (Throwable $e) {
    json_error($e->getMessage() ?: 'Error en operación SMTP.', 400);
}
