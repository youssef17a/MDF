<?php
declare(strict_types=1);

require_once dirname(__DIR__) . '/config/db.php';

try {
    $uriPath = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/';

    // Extraer la ruta relativa tras /api
    if (preg_match('#^/api(?:/(.*))?$#', $uriPath, $m)) {
        $rel = trim((string) ($m[1] ?? ''), '/');
    } else {
        $rel = trim($uriPath, '/');
    }

    $segments = $rel === '' ? [] : explode('/', $rel);
    $resource = $segments[0] ?? '';
    $seg1 = $segments[1] ?? '';
    $seg2 = $segments[2] ?? '';

    // Variables compartidas con los controladores
    $routeAction = '';
    $routeId = null;
    $routeSub = '';

    switch ($resource) {
        case 'auth':
            $routeAction = $seg1;
            require __DIR__ . '/auth.php';
            break;

        case 'stats':
            require __DIR__ . '/stats.php';
            break;

        case 'admin':
            if ($seg1 === 'users') {
                $routeId = ctype_digit($seg2) ? (int) $seg2 : null;
                require __DIR__ . '/usuarios.php';
                break;
            }
            if ($seg1 === 'smtp') {
                $routeAction = $seg2; // '' | 'test' | 'run-reminders'
                require __DIR__ . '/smtp.php';
                break;
            }
            json_error('Ruta de administración no encontrada', 404);

        case 'usuarios':
            $routeId = ctype_digit($seg1) ? (int) $seg1 : null;
            require __DIR__ . '/usuarios.php';
            break;

        case 'personas':
            $routeId = ctype_digit($seg1) ? (int) $seg1 : null;
            $routeSub = $seg2;
            require __DIR__ . '/personas.php';
            break;

        case 'documentos':
            $routeId = ctype_digit($seg1) ? (int) $seg1 : null;
            $routeSub = $seg2;
            require __DIR__ . '/documentos.php';
            break;

        case 'vehiculos':
            $routeId = ctype_digit($seg1) ? (int) $seg1 : null;
            require __DIR__ . '/vehiculos.php';
            break;

        case 'multas':
            $routeId = ctype_digit($seg1) ? (int) $seg1 : null;
            $routeSub = $seg2;
            require __DIR__ . '/multas.php';
            break;

        case 'recordatorios':
            $routeId = ctype_digit($seg1) ? (int) $seg1 : null;
            $routeSub = $seg2;
            require __DIR__ . '/recordatorios.php';
            break;

        case 'vencimientos':
            $routeAction = $seg1; // '' | 'silence' | 'unsilence'
            require __DIR__ . '/vencimientos.php';
            break;

        case 'files':
            $routeAction = $seg1; // documento | multa
            $routeId = ctype_digit($seg2) ? (int) $seg2 : null;
            require __DIR__ . '/files.php';
            break;

        case 'ubuntu-kit':
            $routeAction = $seg1; // '' | bundle
            require __DIR__ . '/system.php';
            break;

        default:
            json_error('Endpoint no encontrado', 404);
    }
} catch (Throwable $e) {
    error_log('[MDF API ERROR] ' . $e->getMessage());
    json_error('Error interno del servidor', 500);
}
