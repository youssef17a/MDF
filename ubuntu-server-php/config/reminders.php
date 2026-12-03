<?php
declare(strict_types=1);

require_once __DIR__ . '/db.php';
require_once __DIR__ . '/smtp.php';

function compute_days_diff(?string $dateStr): ?int
{
    if ($dateStr === null || trim($dateStr) === '') {
        return null;
    }
    $target = DateTimeImmutable::createFromFormat('Y-m-d', substr(trim($dateStr), 0, 10));
    if (!$target) {
        return null;
    }
    $today = new DateTimeImmutable('today');
    $diff = $today->diff($target->setTime(0, 0, 0));
    return (int) $diff->format('%r%a');
}

function collect_family_expirations(PDO $pdo, int $defaultAdvanceDays = 7): array
{
    $items = [];
    $silenced = [];
    $birthdays = [];

    $silencedMap = [];
    try {
        foreach ($pdo->query('SELECT item_key, target_date, motivo FROM avisos_silenciados')->fetchAll() as $s) {
            $mapKey = (string) $s['item_key'] . '::' . substr((string) $s['target_date'], 0, 10);
            $silencedMap[$mapKey] = (string) ($s['motivo'] ?? '');
        }
    } catch (Throwable $e) {
        // Ignorar si la tabla aún no ha sido migrada
    }

    $pushItem = function (array $item, bool $docSilenced = false) use (&$items, &$silenced, $silencedMap): void {
        $mapKey = $item['key'] . '::' . $item['fecha_objetivo'];
        $hasMap = array_key_exists($mapKey, $silencedMap);
        if ($docSilenced || $hasMap) {
            $item['silenciado'] = true;
            $item['motivo_silencio'] = $hasMap && $silencedMap[$mapKey] !== ''
                ? $silencedMap[$mapKey]
                : 'Ya renovado / Enterado';
            $silenced[] = $item;
        } else {
            $item['silenciado'] = false;
            $items[] = $item;
        }
    };

    // 1. Personas: DNI, Pasaporte, Carnet de conducir y Cumpleaños
    $personas = $pdo->query('SELECT id, nombre, apellidos, parentesco, dni, email, fecha_nacimiento, fecha_validez, pasaporte_num, pasaporte_validez, carnet_validez FROM personas ORDER BY apellidos ASC, nombre ASC')->fetchAll();
    foreach ($personas as $p) {
        $fullName = trim($p['nombre'] . ' ' . $p['apellidos']);
        $pid = (int) $p['id'];
        $pEmail = trim((string) ($p['email'] ?? '')) ?: null;

        $checks = [
            ['sub' => 'dni', 'tipo' => 'DNI', 'fecha' => $p['fecha_validez'], 'label' => 'DNI (' . $p['dni'] . ') — ' . $fullName],
            ['sub' => 'pasaporte', 'tipo' => 'Pasaporte', 'fecha' => $p['pasaporte_validez'], 'label' => 'Pasaporte' . ($p['pasaporte_num'] ? ' (' . $p['pasaporte_num'] . ')' : '') . ' — ' . $fullName],
            ['sub' => 'carnet', 'tipo' => 'Carnet Conducir', 'fecha' => $p['carnet_validez'], 'label' => 'Carnet de Conducir — ' . $fullName],
        ];
        foreach ($checks as $c) {
            $days = compute_days_diff($c['fecha'] !== null ? (string) $c['fecha'] : null);
            if ($days !== null) {
                $pushItem([
                    'key'                => 'persona-' . $c['sub'] . ':' . $pid,
                    'tipo'               => $c['tipo'],
                    'titulo'             => $c['label'],
                    'fecha_objetivo'     => substr((string) $c['fecha'], 0, 10),
                    'dias_restantes'     => $days,
                    'avisar_dias_antes'  => $defaultAdvanceDays,
                    'persona_id'         => $pid,
                    'persona_nombre'     => $fullName,
                    'persona_email'      => $pEmail,
                    'vehiculo_id'        => null,
                    'vehiculo_matricula' => null,
                    'documento_id'       => null,
                    'recordatorio_id'    => null,
                ]);
            }
        }

        // Próximos cumpleaños
        if (!empty($p['fecha_nacimiento'])) {
            $dob = DateTimeImmutable::createFromFormat('Y-m-d', substr((string) $p['fecha_nacimiento'], 0, 10));
            if ($dob) {
                $today = new DateTimeImmutable('today');
                $nextBday = DateTimeImmutable::createFromFormat('Y-m-d', $today->format('Y') . '-' . $dob->format('m-d'));
                if ($nextBday && $nextBday < $today) {
                    $nextBday = $nextBday->modify('+1 year');
                }
                if ($nextBday) {
                    $bDays = (int) $today->diff($nextBday)->format('%r%a');
                    $age = (int) $nextBday->format('Y') - (int) $dob->format('Y');
                    if ($bDays >= 0 && $bDays <= 45) {
                        $birthdays[] = [
                            'persona_id'     => $pid,
                            'persona_nombre' => $fullName,
                            'persona_email'  => $pEmail,
                            'parentesco'     => $p['parentesco'] ?? '',
                            'fecha'          => $nextBday->format('Y-m-d'),
                            'dias_restantes' => $bDays,
                            'cumple_anios'   => $age,
                        ];
                    }
                }
            }
        }
    }

    // 2. Vehículos: ITV y Seguro
    $vehiculos = $pdo->query('
        SELECT v.id, v.persona_id, v.matricula, v.marca, v.modelo, v.fecha_itv, v.fecha_seguro, v.seguro_compania, v.estado,
               CONCAT(p.nombre, " ", p.apellidos) AS persona_nombre,
               p.email AS persona_email
        FROM vehiculos v
        LEFT JOIN personas p ON p.id = v.persona_id
        WHERE v.estado != "Vendido"
    ')->fetchAll();

    foreach ($vehiculos as $v) {
        $vid = (int) $v['id'];
        $pid = $v['persona_id'] !== null ? (int) $v['persona_id'] : null;
        $pEmail = trim((string) ($v['persona_email'] ?? '')) ?: null;
        $vehDesc = trim($v['matricula'] . ' (' . $v['marca'] . ' ' . $v['modelo'] . ')');

        $itvDays = compute_days_diff($v['fecha_itv'] !== null ? (string) $v['fecha_itv'] : null);
        if ($itvDays !== null) {
            $pushItem([
                'key'                => 'vehiculo-itv:' . $vid,
                'tipo'               => 'ITV',
                'titulo'             => 'ITV — ' . $vehDesc,
                'fecha_objetivo'     => substr((string) $v['fecha_itv'], 0, 10),
                'dias_restantes'     => $itvDays,
                'avisar_dias_antes'  => $defaultAdvanceDays,
                'persona_id'         => $pid,
                'persona_nombre'     => $v['persona_nombre'] ?? null,
                'persona_email'      => $pEmail,
                'vehiculo_id'        => $vid,
                'vehiculo_matricula' => $v['matricula'],
                'documento_id'       => null,
                'recordatorio_id'    => null,
            ]);
        }

        $segDays = compute_days_diff($v['fecha_seguro'] !== null ? (string) $v['fecha_seguro'] : null);
        if ($segDays !== null) {
            $pushItem([
                'key'                => 'vehiculo-seguro:' . $vid,
                'tipo'               => 'Seguro Vehículo',
                'titulo'             => 'Seguro' . ($v['seguro_compania'] ? ' (' . $v['seguro_compania'] . ')' : '') . ' — ' . $vehDesc,
                'fecha_objetivo'     => substr((string) $v['fecha_seguro'], 0, 10),
                'dias_restantes'     => $segDays,
                'avisar_dias_antes'  => $defaultAdvanceDays,
                'persona_id'         => $pid,
                'persona_nombre'     => $v['persona_nombre'] ?? null,
                'persona_email'      => $pEmail,
                'vehiculo_id'        => $vid,
                'vehiculo_matricula' => $v['matricula'],
                'documento_id'       => null,
                'recordatorio_id'    => null,
            ]);
        }
    }

    // 3. Documentos con fecha de caducidad (incluye dueño vía vehículo si solo está vinculado al vehículo)
    $docs = $pdo->query('
        SELECT d.id,
               COALESCE(d.persona_id, v.persona_id) AS resolved_persona_id,
               d.vehiculo_id, d.titulo, d.tipo, d.fecha_caducidad, d.aviso_silenciado,
               COALESCE(CONCAT(p.nombre, " ", p.apellidos), CONCAT(vp.nombre, " ", vp.apellidos)) AS persona_nombre,
               COALESCE(NULLIF(TRIM(p.email), ""), NULLIF(TRIM(vp.email), "")) AS persona_email,
               v.matricula AS vehiculo_matricula
        FROM documentos d
        LEFT JOIN personas p ON p.id = d.persona_id
        LEFT JOIN vehiculos v ON v.id = d.vehiculo_id
        LEFT JOIN personas vp ON vp.id = v.persona_id
        WHERE d.fecha_caducidad IS NOT NULL
    ')->fetchAll();

    foreach ($docs as $d) {
        $did = (int) $d['id'];
        $docDays = compute_days_diff((string) $d['fecha_caducidad']);
        if ($docDays !== null) {
            $owner = $d['persona_nombre'] ?: ($d['vehiculo_matricula'] ?: '');
            $pushItem([
                'key'                => 'documento:' . $did,
                'tipo'               => 'Documento (' . $d['tipo'] . ')',
                'titulo'             => $d['titulo'] . ($owner ? ' — ' . $owner : ''),
                'fecha_objetivo'     => substr((string) $d['fecha_caducidad'], 0, 10),
                'dias_restantes'     => $docDays,
                'avisar_dias_antes'  => $defaultAdvanceDays,
                'persona_id'         => $d['resolved_persona_id'] !== null ? (int) $d['resolved_persona_id'] : null,
                'persona_nombre'     => $d['persona_nombre'] ?? null,
                'persona_email'      => !empty($d['persona_email']) ? trim((string) $d['persona_email']) : null,
                'vehiculo_id'        => $d['vehiculo_id'] !== null ? (int) $d['vehiculo_id'] : null,
                'vehiculo_matricula' => $d['vehiculo_matricula'] ?? null,
                'documento_id'       => $did,
                'recordatorio_id'    => null,
            ], !empty($d['aviso_silenciado']));
        }
    }

    // 4. Recordatorios personalizados familiares pendientes
    $recs = $pdo->query('
        SELECT r.*,
               COALESCE(r.persona_id, v.persona_id) AS resolved_persona_id,
               COALESCE(CONCAT(p.nombre, " ", p.apellidos), CONCAT(vp.nombre, " ", vp.apellidos)) AS persona_nombre,
               COALESCE(NULLIF(TRIM(p.email), ""), NULLIF(TRIM(vp.email), "")) AS persona_email,
               v.matricula AS vehiculo_matricula
        FROM recordatorios r
        LEFT JOIN personas p ON p.id = r.persona_id
        LEFT JOIN vehiculos v ON v.id = r.vehiculo_id
        LEFT JOIN personas vp ON vp.id = v.persona_id
        WHERE r.completado = 0
    ')->fetchAll();

    foreach ($recs as $r) {
        $rid = (int) $r['id'];
        $recDays = compute_days_diff((string) $r['fecha_vencimiento']);
        if ($recDays !== null) {
            $pushItem([
                'key'                => 'recordatorio:' . $rid,
                'tipo'               => 'Recordatorio · ' . $r['categoria'],
                'titulo'             => $r['titulo'],
                'fecha_objetivo'     => substr((string) $r['fecha_vencimiento'], 0, 10),
                'dias_restantes'     => $recDays,
                'avisar_dias_antes'  => max(1, (int) ($r['avisar_dias_antes'] ?? $defaultAdvanceDays)),
                'persona_id'         => $r['resolved_persona_id'] !== null ? (int) $r['resolved_persona_id'] : null,
                'persona_nombre'     => $r['persona_nombre'] ?? null,
                'persona_email'      => !empty($r['persona_email']) ? trim((string) $r['persona_email']) : null,
                'vehiculo_id'        => $r['vehiculo_id'] !== null ? (int) $r['vehiculo_id'] : null,
                'vehiculo_matricula' => $r['vehiculo_matricula'] ?? null,
                'documento_id'       => null,
                'recordatorio_id'    => $rid,
            ]);
        }
    }

    usort($items, fn(array $a, array $b) => $a['dias_restantes'] <=> $b['dias_restantes']);
    usort($silenced, fn(array $a, array $b) => $a['dias_restantes'] <=> $b['dias_restantes']);
    usort($birthdays, fn(array $a, array $b) => $a['dias_restantes'] <=> $b['dias_restantes']);

    $expired = 0;
    $urgent7 = 0;
    $soon30 = 0;
    foreach ($items as $it) {
        if ($it['dias_restantes'] < 0) {
            $expired++;
        } elseif ($it['dias_restantes'] <= 7) {
            $urgent7++;
        } elseif ($it['dias_restantes'] <= 30) {
            $soon30++;
        }
    }

    return [
        'items'     => $items,
        'silenced'  => $silenced,
        'birthdays' => $birthdays,
        'counts'    => [
            'expired'     => $expired,
            'urgent7'     => $urgent7,
            'soon30'      => $soon30,
            'totalUrgent' => $expired + $urgent7,
            'silenced'    => count($silenced),
        ],
    ];
}

function get_smtp_settings_raw(PDO $pdo): array
{
    $row = $pdo->query('SELECT * FROM smtp_config WHERE id = 1 LIMIT 1')->fetch();
    if (!$row) {
        $pdo->exec("INSERT IGNORE INTO smtp_config (id, enabled, port, encryption, from_name, days_before, send_on_expiry_day, notify_affected_person, notify_birthdays) VALUES (1, 0, 587, 'tls', 'MDF — Archivo Familiar', 7, 1, 1, 1)");
        $row = $pdo->query('SELECT * FROM smtp_config WHERE id = 1 LIMIT 1')->fetch() ?: [];
    }
    return $row;
}

function build_expirations_email_content(array $items, array $birthdays, string $headline, string $intro): array
{
    $lines = [
        'MDF — Archivo Familiar: ' . $headline,
        str_repeat('=', 62),
        '',
        $intro,
        '',
    ];
    $htmlRows = '';

    foreach ($items as $it) {
        $d = (int) $it['dias_restantes'];
        $statusTxt = $d < 0 ? ('Caducado hace ' . abs($d) . ' días') : ($d === 0 ? 'CADUCA HOY' : ('Caduca en ' . $d . ' días'));
        $lines[] = sprintf('• [%s] %s — Fecha: %s (%s)', $it['tipo'], $it['titulo'], $it['fecha_objetivo'], $statusTxt);

        $badgeColor = $d <= 0 ? '#dc2626' : '#d97706';
        $htmlRows .= sprintf(
            '<tr><td style="padding:10px 12px;border-bottom:1px solid #27272a;color:#f4f4f5;font-size:13px;"><strong>%s</strong><br><span style="color:#a1a1aa;font-size:12px;">%s</span></td><td style="padding:10px 12px;border-bottom:1px solid #27272a;color:#e4e4d7;font-family:monospace;font-size:13px;white-space:nowrap;">%s</td><td style="padding:10px 12px;border-bottom:1px solid #27272a;font-size:12px;font-weight:600;color:%s;white-space:nowrap;">%s</td></tr>',
            htmlspecialchars((string) $it['titulo'], ENT_QUOTES, 'UTF-8'),
            htmlspecialchars((string) $it['tipo'], ENT_QUOTES, 'UTF-8'),
            htmlspecialchars((string) $it['fecha_objetivo'], ENT_QUOTES, 'UTF-8'),
            $badgeColor,
            htmlspecialchars($statusTxt, ENT_QUOTES, 'UTF-8')
        );
    }

    $bdayHtml = '';
    if (count($birthdays) > 0) {
        $lines[] = '';
        $lines[] = 'Próximos cumpleaños familiares:';
        $bRows = '';
        foreach ($birthdays as $b) {
            $bd = (int) $b['dias_restantes'];
            $bStatus = $bd === 0 ? '¡ES HOY!' : ('En ' . $bd . ' días');
            $par = !empty($b['parentesco']) ? (' (' . $b['parentesco'] . ')') : '';
            $lines[] = sprintf('• Cumpleaños de %s%s — %s (cumple %d años, %s)', $b['persona_nombre'], $par, $b['fecha'], (int) $b['cumple_anios'], $bStatus);
            $bRows .= sprintf(
                '<tr><td style="padding:10px 12px;border-bottom:1px solid #27272a;color:#f4f4f5;font-size:13px;"><strong>%s</strong>%s<br><span style="color:#a1a1aa;font-size:12px;">Cumple %d años</span></td><td style="padding:10px 12px;border-bottom:1px solid #27272a;color:#e4e4d7;font-family:monospace;font-size:13px;white-space:nowrap;">%s</td><td style="padding:10px 12px;border-bottom:1px solid #27272a;font-size:12px;font-weight:600;color:#10b981;white-space:nowrap;">%s</td></tr>',
                htmlspecialchars((string) $b['persona_nombre'], ENT_QUOTES, 'UTF-8'),
                htmlspecialchars($par, ENT_QUOTES, 'UTF-8'),
                (int) $b['cumple_anios'],
                htmlspecialchars((string) $b['fecha'], ENT_QUOTES, 'UTF-8'),
                htmlspecialchars($bStatus, ENT_QUOTES, 'UTF-8')
            );
        }
        $bdayHtml = '<h2 style="margin:20px 0 10px;color:#34d399;font-size:15px;">Próximos cumpleaños familiares</h2>'
            . '<table style="width:100%;border-collapse:collapse;background:#09090B;border:1px solid #27272a;border-radius:8px;">'
            . '<thead><tr style="background:#18181b;text-align:left;"><th style="padding:10px 12px;color:#a1a1aa;font-size:12px;">Familiar</th><th style="padding:10px 12px;color:#a1a1aa;font-size:12px;">Fecha</th><th style="padding:10px 12px;color:#a1a1aa;font-size:12px;">Aviso</th></tr></thead>'
            . '<tbody>' . $bRows . '</tbody></table>';
    }

    $lines[] = '';
    $lines[] = 'Accede a MDF para revisar o renovar los registros correspondientes.';

    $expTableHtml = '';
    if (count($items) > 0) {
        $expTableHtml = '<table style="width:100%;border-collapse:collapse;background:#09090B;border:1px solid #27272a;border-radius:8px;">'
            . '<thead><tr style="background:#18181b;text-align:left;"><th style="padding:10px 12px;color:#a1a1aa;font-size:12px;">Concepto</th><th style="padding:10px 12px;color:#a1a1aa;font-size:12px;">Fecha</th><th style="padding:10px 12px;color:#a1a1aa;font-size:12px;">Estado</th></tr></thead>'
            . '<tbody>' . $htmlRows . '</tbody></table>';
    }

    $htmlBody = '<!DOCTYPE html><html><body style="margin:0;padding:24px;background:#09090B;font-family:Arial,sans-serif;color:#f4f4f5;">'
        . '<div style="max-width:640px;margin:0 auto;background:#121216;border:1px solid #27272a;border-radius:12px;overflow:hidden;">'
        . '<div style="background:#dc2626;padding:18px 24px;"><h1 style="margin:0;color:#ffffff;font-size:18px;">' . htmlspecialchars($headline, ENT_QUOTES, 'UTF-8') . '</h1></div>'
        . '<div style="padding:20px 24px;">'
        . '<p style="margin:0 0 16px;color:#d4d4d8;font-size:14px;">' . htmlspecialchars($intro, ENT_QUOTES, 'UTF-8') . '</p>'
        . $expTableHtml
        . $bdayHtml
        . '<p style="margin:18px 0 0;color:#71717a;font-size:12px;">Mensaje automático generado por tu servidor MDF — Archivo Familiar.</p>'
        . '</div></div></body></html>';

    return [implode("\n", $lines), $htmlBody];
}

function dispatch_due_reminders(PDO $pdo, bool $force = false): array
{
    $cfg = get_smtp_settings_raw($pdo);
    $enabled = !empty($cfg['enabled']);
    if (!$force && !$enabled) {
        return ['ok' => true, 'skipped' => true, 'reason' => 'SMTP desactivado', 'sentCount' => 0, 'itemsSent' => []];
    }

    $daysBefore = max(1, min(90, (int) ($cfg['days_before'] ?? 7)));
    $sendOnDueDay = !isset($cfg['send_on_expiry_day']) || !empty($cfg['send_on_expiry_day']);
    $notifyAffectedPerson = !isset($cfg['notify_affected_person']) || !empty($cfg['notify_affected_person']);
    $notifyBirthdays = !isset($cfg['notify_birthdays']) || !empty($cfg['notify_birthdays']);
    $recipients = array_values(array_filter(array_map('trim', explode(',', (string) ($cfg['recipients'] ?? '')))));

    if (empty($cfg['host']) || empty($cfg['from_email']) || count($recipients) === 0) {
        $msg = 'Configuración SMTP incompleta (servidor, remitente o destinatarios vacíos).';
        if ($force) {
            throw new RuntimeException($msg);
        }
        return ['ok' => false, 'reason' => $msg, 'sentCount' => 0, 'itemsSent' => []];
    }

    $data = collect_family_expirations($pdo, $daysBefore);
    $toNotify = [];
    $birthdaysToNotify = [];

    $checkStmt = $pdo->prepare('SELECT id FROM notificaciones_enviadas WHERE item_key = ? AND target_date = ? AND milestone = ? LIMIT 1');

    foreach ($data['items'] as $item) {
        $days = (int) $item['dias_restantes'];
        $window = max(1, (int) ($item['avisar_dias_antes'] ?? $daysBefore));
        $milestone = null;

        if ($days === 0 && $sendOnDueDay) {
            $milestone = 'due_day';
        } elseif ($days >= 0 && $days <= $window) {
            $milestone = 'advance';
        } elseif ($force && $days < 0 && $days >= -30) {
            $milestone = 'expired_recent';
        }

        if ($milestone === null) {
            continue;
        }

        if (!$force) {
            $checkStmt->execute([$item['key'], $item['fecha_objetivo'], $milestone]);
            if ($checkStmt->fetch()) {
                continue;
            }
        }

        $item['milestone'] = $milestone;
        $toNotify[] = $item;
    }

    if ($notifyBirthdays) {
        foreach ($data['birthdays'] as $b) {
            $bDays = (int) $b['dias_restantes'];
            $milestone = null;
            if ($bDays === 0 && $sendOnDueDay) {
                $milestone = 'due_day';
            } elseif ($bDays >= 0 && $bDays <= $daysBefore) {
                $milestone = 'advance';
            }
            if ($milestone === null) {
                continue;
            }
            $bKey = 'cumpleanos:' . (int) $b['persona_id'];
            if (!$force) {
                $checkStmt->execute([$bKey, $b['fecha'], $milestone]);
                if ($checkStmt->fetch()) {
                    continue;
                }
            }
            $b['key'] = $bKey;
            $b['milestone'] = $milestone;
            $birthdaysToNotify[] = $b;
        }
    }

    $totalEvents = count($toNotify) + count($birthdaysToNotify);
    if ($totalEvents === 0) {
        $upd = $pdo->prepare('UPDATE smtp_config SET last_run_at = NOW(), last_status = ?, last_message = ? WHERE id = 1');
        $upd->execute(['ok', 'Comprobado: no hay vencimientos ni cumpleaños pendientes de notificar.']);
        return [
            'ok'                 => true,
            'checked'            => count($data['items']),
            'sentCount'          => 0,
            'itemsSent'          => [],
            'birthdaysSent'      => [],
            'personalEmailsSent' => [],
        ];
    }

    $smtpPayload = [
        'host'       => $cfg['host'],
        'port'       => (int) $cfg['port'],
        'encryption' => $cfg['encryption'],
        'username'   => $cfg['username'],
        'password'   => decrypt_secret($cfg['password_enc'] ?? null),
        'from_email' => $cfg['from_email'],
        'from_name'  => $cfg['from_name'] ?: 'MDF — Archivo Familiar',
    ];

    $personalEmailsSent = [];

    try {
        // 1. Resumen completo a Destinatarios de alertas (siempre recibe todo)
        $subjectParts = [];
        if (count($toNotify) > 0) {
            $subjectParts[] = count($toNotify) . ' vencimiento(s)';
        }
        if (count($birthdaysToNotify) > 0) {
            $subjectParts[] = count($birthdaysToNotify) . ' cumpleaños';
        }
        $subject = 'MDF Aviso: ' . implode(' y ', $subjectParts) . ' próximo(s)';
        $intro = sprintf(
            'Resumen familiar MDF con %d vencimiento(s) y %d cumpleaños próximo(s):',
            count($toNotify),
            count($birthdaysToNotify)
        );
        [$textBody, $htmlBody] = build_expirations_email_content($toNotify, $birthdaysToNotify, 'MDF — Recordatorios Familiares', $intro);
        send_smtp_email($smtpPayload, $recipients, $subject, $textBody, $htmlBody);

        // 2. Aviso individual privado a cada persona afectada que tenga correo en su ficha
        if ($notifyAffectedPerson && count($toNotify) > 0) {
            $generalLower = array_map(fn(string $r) => mb_strtolower(trim($r)), $recipients);
            $byPersonEmail = [];
            foreach ($toNotify as $it) {
                $email = trim((string) ($it['persona_email'] ?? ''));
                if ($email === '' || !filter_var($email, FILTER_VALIDATE_EMAIL)) {
                    continue;
                }
                $emailLower = mb_strtolower($email);
                if (in_array($emailLower, $generalLower, true)) {
                    continue; // Ya incluido en el resumen general enviado a su correo
                }
                if (!isset($byPersonEmail[$emailLower])) {
                    $byPersonEmail[$emailLower] = [
                        'email'  => $email,
                        'nombre' => (string) ($it['persona_nombre'] ?: 'Familiar'),
                        'items'  => [],
                    ];
                }
                $byPersonEmail[$emailLower]['items'][] = $it;
            }

            foreach ($byPersonEmail as $group) {
                $pCount = count($group['items']);
                $pSubject = sprintf('MDF Aviso personal (%s): %d documento(s) o trámite(s) por caducar', $group['nombre'], $pCount);
                $pIntro = sprintf(
                    'Hola %s, te recordamos que tienes %d elemento(s) próximo(s) a caducar en tu ficha de MDF:',
                    $group['nombre'],
                    $pCount
                );
                [$pText, $pHtml] = build_expirations_email_content($group['items'], [], 'MDF — Aviso Personal', $pIntro);
                send_smtp_email($smtpPayload, [$group['email']], $pSubject, $pText, $pHtml);
                $personalEmailsSent[] = [
                    'email'  => $group['email'],
                    'nombre' => $group['nombre'],
                    'count'  => $pCount,
                ];
            }
        }

        // 3. Registrar notificaciones enviadas para evitar duplicados
        $insStmt = $pdo->prepare('INSERT IGNORE INTO notificaciones_enviadas (item_key, target_date, milestone) VALUES (?, ?, ?)');
        foreach ($toNotify as $it) {
            $insStmt->execute([$it['key'], $it['fecha_objetivo'], $it['milestone']]);
        }
        foreach ($birthdaysToNotify as $b) {
            $insStmt->execute([$b['key'], $b['fecha'], $b['milestone']]);
        }

        $summaryMsg = sprintf(
            'Enviado a %d destinatario(s) generales (%d vencimientos, %d cumpleaños)%s.',
            count($recipients),
            count($toNotify),
            count($birthdaysToNotify),
            count($personalEmailsSent) > 0 ? (' + ' . count($personalEmailsSent) . ' aviso(s) personal(es)') : ''
        );

        $upd = $pdo->prepare('UPDATE smtp_config SET last_run_at = NOW(), last_status = ?, last_message = ? WHERE id = 1');
        $upd->execute(['ok', $summaryMsg]);

        return [
            'ok'                 => true,
            'checked'            => count($data['items']),
            'sentCount'          => $totalEvents,
            'itemsSent'          => $toNotify,
            'birthdaysSent'      => $birthdaysToNotify,
            'personalEmailsSent' => $personalEmailsSent,
            'generalRecipients'  => $recipients,
        ];
    } catch (Throwable $e) {
        $upd = $pdo->prepare('UPDATE smtp_config SET last_run_at = NOW(), last_status = ?, last_message = ? WHERE id = 1');
        $upd->execute(['error', substr($e->getMessage(), 0, 500)]);
        throw $e;
    }
}

function send_persona_profile_email(PDO $pdo, int $personaId, array $options): array
{
    $stmt = $pdo->prepare('SELECT * FROM personas WHERE id = ? LIMIT 1');
    $stmt->execute([$personaId]);
    $persona = $stmt->fetch();
    if (!$persona) {
        throw new RuntimeException('Persona no encontrada.');
    }

    $cfg = get_smtp_settings_raw($pdo);
    if (empty($cfg['host']) || empty($cfg['from_email'])) {
        throw new RuntimeException('El correo SMTP aún no está configurado. Pide a un administrador que configure el servidor en Administración -> Correo SMTP.');
    }

    $rawTo = $options['toEmails'] ?? [];
    $recipients = [];
    foreach ($rawTo as $addr) {
        $e = trim((string) $addr);
        if ($e !== '' && filter_var($e, FILTER_VALIDATE_EMAIL)) {
            $recipients[] = $e;
        }
    }
    if (count($recipients) === 0) {
        throw new InvalidArgumentException('Debes indicar al menos un correo electrónico destinatario válido.');
    }

    $includePersonal = !isset($options['includePersonal']) || !empty($options['includePersonal']);
    $includeExpirations = !isset($options['includeExpirations']) || !empty($options['includeExpirations']);
    $includeMedical = !isset($options['includeMedical']) || !empty($options['includeMedical']);
    $includeVehicles = !isset($options['includeVehicles']) || !empty($options['includeVehicles']);
    $customMessage = trim((string) ($options['customMessage'] ?? ''));

    $docsStmt = $pdo->prepare('SELECT id, titulo, tipo, fecha_documento, fecha_caducidad, aviso_silenciado FROM documentos WHERE persona_id = ? ORDER BY es_principal_dni DESC, id DESC');
    $docsStmt->execute([$personaId]);
    $docs = $docsStmt->fetchAll();

    $vehStmt = $pdo->prepare('SELECT matricula, marca, modelo, anio, bastidor, fecha_itv, fecha_seguro, seguro_compania, num_poliza, estado FROM vehiculos WHERE persona_id = ? ORDER BY id DESC');
    $vehStmt->execute([$personaId]);
    $vehiculos = $vehStmt->fetchAll();

    $fullName = trim((string) ($persona['nombre'] ?? '') . ' ' . (string) ($persona['apellidos'] ?? ''));
    $textLines = [
        'MDF — Archivo Familiar: Ficha de ' . $fullName,
        str_repeat('=', 62),
        '',
    ];
    $htmlSections = [];

    if ($customMessage !== '') {
        $textLines[] = $customMessage;
        $textLines[] = '';
        $htmlSections[] = '<div style="margin-bottom:16px;padding:12px 14px;border-radius:8px;background:#18181b;border-left:3px solid #dc2626;color:#e4e4d7;font-size:13px;">'
            . htmlspecialchars($customMessage, ENT_QUOTES, 'UTF-8') . '</div>';
    }

    $fmtDateStatus = function (?string $dateStr): string {
        $raw = trim((string) ($dateStr ?? ''));
        if ($raw === '') {
            return 'Sin fecha';
        }
        $diff = compute_days_diff($raw);
        if ($diff === null) {
            return $raw;
        }
        if ($diff < 0) {
            return $raw . ' (Caducado hace ' . abs($diff) . 'd)';
        }
        if ($diff === 0) {
            return $raw . ' (Caduca hoy)';
        }
        if ($diff <= 30) {
            return $raw . ' (en ' . $diff . 'd)';
        }
        return $raw;
    };

    $renderSection = function (string $title, array $rows) use (&$textLines, &$htmlSections): void {
        $textLines[] = mb_strtoupper($title);
        $trs = '';
        foreach ($rows as [$k, $v]) {
            $textLines[] = sprintf('• %s: %s', $k, $v);
            $trs .= sprintf(
                '<tr><td style="padding:8px 12px;border-bottom:1px solid #27272a;color:#a1a1aa;font-size:12px;width:40%%;">%s</td><td style="padding:8px 12px;border-bottom:1px solid #27272a;color:#f4f4f5;font-size:13px;">%s</td></tr>',
                htmlspecialchars((string) $k, ENT_QUOTES, 'UTF-8'),
                htmlspecialchars((string) $v, ENT_QUOTES, 'UTF-8')
            );
        }
        $textLines[] = '';
        $htmlSections[] = '<h2 style="margin:18px 0 8px;color:#f87171;font-size:14px;">'
            . htmlspecialchars($title, ENT_QUOTES, 'UTF-8')
            . '</h2><table style="width:100%;border-collapse:collapse;background:#09090B;border:1px solid #27272a;"><tbody>'
            . $trs . '</tbody></table>';
    };

    if ($includePersonal) {
        $domParts = array_filter([
            $persona['direccion'] ?? '',
            $persona['codigo_postal'] ?? '',
            $persona['ciudad'] ?? '',
        ], fn($x) => trim((string) $x) !== '');
        $dom = count($domParts) > 0 ? implode(', ', $domParts) : '—';
        $pRows = [
            ['Nombre completo', $fullName],
            ['Parentesco', (string) ($persona['parentesco'] ?: '—')],
            ['DNI / NIE', (string) ($persona['dni'] ?: '—')],
            ['Nº Soporte (IDES)', (string) ($persona['num_soporte'] ?: '—')],
            ['Fecha de nacimiento', (string) ($persona['fecha_nacimiento'] ?: '—')],
            ['Lugar de nacimiento', (string) ($persona['lugar_nacimiento'] ?: '—')],
            ['Nacionalidad', (string) ($persona['nacionalidad'] ?: '—')],
            ['Teléfono', (string) ($persona['telefono'] ?: '—')],
            ['Correo electrónico', (string) ($persona['email'] ?: '—')],
            ['Domicilio', $dom],
        ];
        if (!empty($persona['notas'])) {
            $pRows[] = ['Notas', (string) $persona['notas']];
        }
        $renderSection('Datos personales y de contacto', $pRows);
    }

    if ($includeExpirations) {
        $expRows = [
            ['Caducidad DNI', $fmtDateStatus($persona['fecha_validez'] ?? null)],
            ['Pasaporte' . (!empty($persona['pasaporte_num']) ? ' (' . $persona['pasaporte_num'] . ')' : ''), $fmtDateStatus($persona['pasaporte_validez'] ?? null)],
            ['Caducidad Carnet Conducir', $fmtDateStatus($persona['carnet_validez'] ?? null)],
        ];
        foreach ($docs as $d) {
            $tag = '[' . $d['tipo'] . '] ' . $d['titulo'];
            if (!empty($d['fecha_caducidad'])) {
                $val = $fmtDateStatus((string) $d['fecha_caducidad']) . (!empty($d['aviso_silenciado']) ? ' [Silenciado]' : '');
            } elseif (!empty($d['fecha_documento'])) {
                $val = 'Emitido: ' . $d['fecha_documento'];
            } else {
                $val = 'Archivado sin caducidad';
            }
            $expRows[] = [$tag, $val];
        }
        $renderSection('Fechas de caducidad y documentos', $expRows);
    }

    if ($includeMedical) {
        $renderSection('Salud y emergencias', [
            ['Nº Seguridad Social', (string) ($persona['seguridad_social'] ?: '—')],
            ['Número TSI', (string) ($persona['seguro_medico'] ?: '—')],
            ['Grupo sanguíneo', (string) ($persona['grupo_sanguineo'] ?: '—')],
            ['Alergias / Avisos', (string) ($persona['alergias'] ?: 'Ninguna registrada')],
        ]);
    }

    if ($includeVehicles && count($vehiculos) > 0) {
        $vehRows = [];
        foreach ($vehiculos as $v) {
            $desc = sprintf(
                'Estado: %s · ITV: %s · Seguro: %s%s · Cad. seguro: %s',
                $v['estado'],
                $fmtDateStatus($v['fecha_itv'] ?? null),
                $v['seguro_compania'] ?: 'Sin indicar',
                !empty($v['num_poliza']) ? ' (Pól. ' . $v['num_poliza'] . ')' : '',
                $fmtDateStatus($v['fecha_seguro'] ?? null)
            );
            $vehRows[] = [$v['matricula'] . ' (' . $v['marca'] . ' ' . $v['modelo'] . ')', $desc];
        }
        $renderSection('Vehículos asignados', $vehRows);
    }

    $smtpPayload = [
        'host'       => $cfg['host'],
        'port'       => (int) $cfg['port'],
        'encryption' => $cfg['encryption'],
        'username'   => $cfg['username'],
        'password'   => decrypt_secret($cfg['password_enc'] ?? null),
        'from_email' => $cfg['from_email'],
        'from_name'  => $cfg['from_name'] ?: 'MDF — Archivo Familiar',
    ];

    $subject = 'MDF — Ficha y fechas de ' . $fullName;
    $htmlBody = '<!DOCTYPE html><html><body style="margin:0;padding:24px;background:#09090B;font-family:Arial,sans-serif;color:#f4f4f5;">'
        . '<div style="max-width:660px;margin:0 auto;background:#121216;border:1px solid #27272a;border-radius:12px;overflow:hidden;">'
        . '<div style="background:#dc2626;padding:18px 24px;"><h1 style="margin:0;color:#ffffff;font-size:18px;">MDF — Ficha familiar de ' . htmlspecialchars($fullName, ENT_QUOTES, 'UTF-8') . '</h1></div>'
        . '<div style="padding:20px 24px;">' . implode('', $htmlSections)
        . '<p style="margin:20px 0 0;color:#71717a;font-size:12px;">Enviado desde MDF — Archivo Familiar.</p>'
        . '</div></div></body></html>';

    send_smtp_email($smtpPayload, $recipients, $subject, implode("\n", $textLines), $htmlBody);
    return ['ok' => true, 'sentTo' => $recipients];
}

