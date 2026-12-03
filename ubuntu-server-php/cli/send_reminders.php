<?php
declare(strict_types=1);

if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    exit('Solo ejecutable desde línea de comandos.');
}

require_once dirname(__DIR__) . '/config/reminders.php';

try {
    $pdo = get_db();
    $res = dispatch_due_reminders($pdo, false);
    if (!empty($res['skipped'])) {
        echo "[MDF] Recordatorios SMTP desactivados.\n";
        exit(0);
    }
    echo sprintf("[MDF] Comprobación completada. Avisos enviados: %d\n", (int) ($res['sentCount'] ?? 0));
    exit(0);
} catch (Throwable $e) {
    fwrite(STDERR, '[MDF ERROR] ' . $e->getMessage() . "\n");
    exit(1);
}
