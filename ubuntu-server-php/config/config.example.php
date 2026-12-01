<?php
/**
 * Plantilla de configuración de MDF para Ubuntu Server.
 * NO almacenar credenciales reales en este archivo dentro de Git.
 * Durante la instalación, install.sh genera /etc/mdf/config.php fuera de DocumentRoot
 * con permisos 0640 (root:www-data) y contraseña aleatoria segura.
 */
return [
    'db' => [
        'host'    => '127.0.0.1',
        'port'    => '3306',
        'name'    => 'mdf_db',
        'user'    => 'mdf_user',
        'pass'    => 'REEMPLAZAR_CON_CONTRASENA_SEGURA',
        'charset' => 'utf8mb4',
    ],
    'storage' => [
        'uploads_dir'    => '/var/lib/mdf/uploads',
        'max_file_bytes' => 15 * 1024 * 1024, // 15 MB
    ],
    'security' => [
        'session_ttl_days'       => 7,
        'login_max_attempts_user'=> 5,
        'login_max_attempts_ip'  => 15,
        'login_window_minutes'   => 15,
    ],
];
