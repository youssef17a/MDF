<?php
declare(strict_types=1);

require_once dirname(__DIR__) . '/config/reminders.php';

$pdo = get_db();
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$action = $routeAction ?? '';

if ($method === 'GET') {
    require_auth($pdo, ['consulta', 'editor', 'admin']);
    $cfg = get_smtp_settings_raw($pdo);
    $defaultDays = max(1, min(90, (int) ($cfg['days_before'] ?? 7)));
    json_response(collect_family_expirations($pdo, $defaultDays));
}

if ($method === 'POST' && ($action === 'silence' || $action === 'unsilence')) {
    require_auth($pdo, ['editor', 'admin']);
    $data = read_json_body();
    $rawKey = trim((string) ($data['key'] ?? $data['item_key'] ?? ''));
    $itemKey = $rawKey;
    $targetDate = substr(trim((string) ($data['target_date'] ?? '')), 0, 10);
    $docId = isset($data['documento_id']) && ctype_digit((string) $data['documento_id'])
        ? (int) $data['documento_id']
        : 0;
    if ($docId === 0 && preg_match('/^(?:documento:|doc-)(\d+)$/', $rawKey, $m)) {
        $docId = (int) $m[1];
        $itemKey = 'documento:' . $docId;
    }
    if ($itemKey === '' && $docId > 0) {
        $itemKey = 'documento:' . $docId;
    }

    if ($itemKey === '') {
        json_error('Falta la clave del elemento para actualizar el aviso.', 422);
    }

    $cfg = get_smtp_settings_raw($pdo);
    $defaultDays = max(1, min(90, (int) ($cfg['days_before'] ?? 7)));

    if ($action === 'silence') {
        if ($docId > 0) {
            $pdo->prepare('UPDATE documentos SET aviso_silenciado = 1 WHERE id = ?')->execute([$docId]);
            if ($targetDate === '') {
                $q = $pdo->prepare('SELECT fecha_caducidad FROM documentos WHERE id = ? LIMIT 1');
                $q->execute([$docId]);
                $fc = $q->fetchColumn();
                if ($fc) {
                    $targetDate = substr((string) $fc, 0, 10);
                }
            }
        }
        if ($targetDate === '') {
            json_error('Se requiere la fecha de vencimiento para silenciar el aviso.', 422);
        }
        $motivo = substr(trim((string) ($data['motivo'] ?? 'Ya renovado / aviso silenciado manualmente')), 0, 250);
        $stmt = $pdo->prepare('
            INSERT INTO avisos_silenciados (item_key, target_date, motivo)
            VALUES (?, ?, ?)
            ON DUPLICATE KEY UPDATE motivo = VALUES(motivo)
        ');
        $stmt->execute([$itemKey, $targetDate, $motivo]);
        json_response(collect_family_expirations($pdo, $defaultDays));
    }

    if ($docId > 0) {
        $pdo->prepare('UPDATE documentos SET aviso_silenciado = 0 WHERE id = ?')->execute([$docId]);
    }
    if ($targetDate !== '') {
        $stmt = $pdo->prepare('DELETE FROM avisos_silenciados WHERE (item_key = ? OR item_key = ?) AND target_date = ?');
        $stmt->execute([$itemKey, $rawKey, $targetDate]);
    } else {
        $stmt = $pdo->prepare('DELETE FROM avisos_silenciados WHERE item_key = ? OR item_key = ?');
        $stmt->execute([$itemKey, $rawKey]);
    }
    json_response(collect_family_expirations($pdo, $defaultDays));
}

json_error('Método o ruta no permitida', 405);

