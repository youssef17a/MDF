<?php
declare(strict_types=1);

require_once dirname(__DIR__) . '/config/db.php';

$pdo = get_db();
require_auth($pdo, ['admin']);

$action = $routeAction ?? '';
$baseDir = dirname(__DIR__);

$kitFiles = [
    'schema.sql',
    'config/config.example.php',
    'config/db.php',
    'config/smtp.php',
    'config/reminders.php',
    'migrations/migrate.php',
    'cli/send_reminders.php',
    'apache/mdf.conf',
    'public/.htaccess',
    'public/api.php',
    'api/router.php',
    'api/auth.php',
    'api/stats.php',
    'api/usuarios.php',
    'api/personas.php',
    'api/documentos.php',
    'api/vehiculos.php',
    'api/multas.php',
    'api/recordatorios.php',
    'api/vencimientos.php',
    'api/smtp.php',
    'api/files.php',
];

if ($action === 'bundle') {
    header('Content-Type: text/plain; charset=utf-8');
    header('Content-Disposition: attachment; filename="mdf_php_arquitectura.txt"');
    echo "# MDF — Archivos desplegados en Ubuntu Server\n";
    echo "# Para instalar o actualizar desde Git, usa install.sh y update.sh en la raíz del repositorio.\n";
    exit;
}

$files = [];
foreach ($kitFiles as $rel) {
    $full = $baseDir . '/' . $rel;
    $content = is_file($full) ? (file_get_contents($full) ?: '') : '';
    $files[] = ['path' => $rel, 'content' => $content];
}

json_response(['files' => $files]);
