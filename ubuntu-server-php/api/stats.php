<?php
declare(strict_types=1);

require_once dirname(__DIR__) . '/config/db.php';

$pdo = get_db();
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

if ($method !== 'GET') {
    json_error('Método no permitido', 405);
}

require_auth($pdo, ['consulta', 'editor', 'admin']);

$personasCount = (int) $pdo->query('SELECT COUNT(*) FROM personas')->fetchColumn();
$docsCount = (int) $pdo->query('SELECT COUNT(*) FROM documentos')->fetchColumn();
$vehiculosCount = (int) $pdo->query('SELECT COUNT(*) FROM vehiculos')->fetchColumn();

$multasRow = $pdo->query("
    SELECT
        COUNT(*) AS total,
        COALESCE(SUM(CASE WHEN estado = 'Pendiente' THEN 1 ELSE 0 END), 0) AS pendientes
    FROM multas
")->fetch() ?: ['total' => 0, 'pendientes' => 0];

$recientesRows = $pdo->query("
    SELECT m.*,
        CONCAT(p.nombre, ' ', p.apellidos) AS persona_nombre,
        p.dni AS persona_dni,
        v.matricula AS vehiculo_matricula
    FROM multas m
    INNER JOIN personas p ON p.id = m.persona_id
    LEFT JOIN vehiculos v ON v.id = m.vehiculo_id
    ORDER BY m.fecha_infraccion DESC, m.id DESC
    LIMIT 6
")->fetchAll();

$recientes = array_map('format_multa_row', $recientesRows);

json_response([
    'personas'        => $personasCount,
    'documentos'      => $docsCount,
    'vehiculos'       => $vehiculosCount,
    'multas'          => [
        'total'      => (int) $multasRow['total'],
        'pendientes' => (int) $multasRow['pendientes'],
    ],
    'recientesMultas' => $recientes,
]);
