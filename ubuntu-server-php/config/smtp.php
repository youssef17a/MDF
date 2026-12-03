<?php
declare(strict_types=1);

/**
 * Cliente SMTP nativo sin dependencias externas para MDF (PHP 8.x).
 * Soporta SSL implícito (puerto 465), STARTTLS (puerto 587) y plano (puerto 25).
 */
function smtp_read_response($socket): array
{
    $code = 0;
    $lines = [];
    while (($line = fgets($socket, 2048)) !== false) {
        $trimmed = rtrim($line, "\r\n");
        $lines[] = $trimmed;
        if (preg_match('/^(\d{3})([\s-])/', $trimmed, $m)) {
            $code = (int) $m[1];
            if ($m[2] === ' ') {
                break;
            }
        } else {
            break;
        }
    }
    return [$code, implode("\n", $lines)];
}

function smtp_expect($socket, array $expectedCodes, string $step): string
{
    [$code, $msg] = smtp_read_response($socket);
    if (!in_array($code, $expectedCodes, true)) {
        throw new RuntimeException(sprintf('Error SMTP en %s (código %d): %s', $step, $code, $msg));
    }
    return $msg;
}

function smtp_write_cmd($socket, string $cmd): void
{
    $written = fwrite($socket, $cmd . "\r\n");
    if ($written === false) {
        throw new RuntimeException('No se pudo escribir en el socket SMTP.');
    }
}

function smtp_dot_stuff(string $text): string
{
    $normalized = str_replace(["\r\n", "\r"], "\n", $text);
    $lines = explode("\n", $normalized);
    foreach ($lines as &$line) {
        if (str_starts_with($line, '.')) {
            $line = '.' . $line;
        }
    }
    unset($line);
    return implode("\r\n", $lines);
}

function send_smtp_email(array $cfg, array $toEmails, string $subject, string $textBody, string $htmlBody): void
{
    $host = trim((string) ($cfg['host'] ?? ''));
    $port = (int) ($cfg['port'] ?? 587);
    $enc = strtolower(trim((string) ($cfg['encryption'] ?? 'tls')));
    $username = trim((string) ($cfg['username'] ?? ''));
    $password = (string) ($cfg['password'] ?? '');
    $fromEmail = trim((string) ($cfg['from_email'] ?? $username));
    $fromName = trim((string) ($cfg['from_name'] ?? 'MDF — Archivo Familiar'));

    if ($host === '' || $port <= 0 || $port > 65535) {
        throw new InvalidArgumentException('Servidor o puerto SMTP no válidos.');
    }
    if (!filter_var($fromEmail, FILTER_VALIDATE_EMAIL)) {
        throw new InvalidArgumentException('Correo remitente SMTP no válido.');
    }
    $cleanRecipients = [];
    foreach ($toEmails as $addr) {
        $e = trim((string) $addr);
        if ($e !== '' && filter_var($e, FILTER_VALIDATE_EMAIL)) {
            $cleanRecipients[] = $e;
        }
    }
    if (count($cleanRecipients) === 0) {
        throw new InvalidArgumentException('Debes indicar al menos un destinatario válido.');
    }

    $remote = ($enc === 'ssl' ? 'ssl://' : 'tcp://') . $host . ':' . $port;
    $ctx = stream_context_create([
        'ssl' => [
            'verify_peer'       => true,
            'verify_peer_name'  => true,
            'allow_self_signed' => false,
        ],
    ]);

    $errno = 0;
    $errstr = '';
    $socket = @stream_socket_client($remote, $errno, $errstr, 15, STREAM_CLIENT_CONNECT, $ctx);
    if (!$socket) {
        throw new RuntimeException(sprintf('No se pudo conectar con %s:%d (%s)', $host, $port, $errstr ?: (string) $errno));
    }
    stream_set_timeout($socket, 20);

    try {
        smtp_expect($socket, [220], 'saludo inicial');
        $ehloHost = preg_replace('/[^A-Za-z0-9.\-]/', '', (string) gethostname()) ?: 'localhost';
        smtp_write_cmd($socket, 'EHLO ' . $ehloHost);
        $ehloResp = smtp_expect($socket, [250], 'EHLO');

        if ($enc === 'tls') {
            if (stripos($ehloResp, 'STARTTLS') === false) {
                throw new RuntimeException('El servidor SMTP no anunció soporte STARTTLS en ese puerto.');
            }
            smtp_write_cmd($socket, 'STARTTLS');
            smtp_expect($socket, [220], 'STARTTLS');
            $cryptoOk = @stream_socket_enable_crypto($socket, true, STREAM_CRYPTO_METHOD_TLSv1_2_CLIENT | STREAM_CRYPTO_METHOD_TLSv1_3_CLIENT);
            if ($cryptoOk !== true) {
                throw new RuntimeException('Fallo al negociar cifrado TLS (STARTTLS) con el servidor SMTP.');
            }
            smtp_write_cmd($socket, 'EHLO ' . $ehloHost);
            smtp_expect($socket, [250], 'EHLO tras STARTTLS');
        }

        if ($username !== '' && $password !== '') {
            smtp_write_cmd($socket, 'AUTH LOGIN');
            smtp_expect($socket, [334], 'AUTH LOGIN');
            smtp_write_cmd($socket, base64_encode($username));
            smtp_expect($socket, [334], 'usuario SMTP');
            smtp_write_cmd($socket, base64_encode($password));
            smtp_expect($socket, [235], 'contraseña SMTP');
        }

        smtp_write_cmd($socket, 'MAIL FROM:<' . $fromEmail . '>');
        smtp_expect($socket, [250], 'MAIL FROM');

        foreach ($cleanRecipients as $rcpt) {
            smtp_write_cmd($socket, 'RCPT TO:<' . $rcpt . '>');
            smtp_expect($socket, [250, 251], 'RCPT TO');
        }

        smtp_write_cmd($socket, 'DATA');
        smtp_expect($socket, [354], 'DATA');

        $boundary = 'mdf_bnd_' . bin2hex(random_bytes(12));
        $encodedSubject = '=?UTF-8?B?' . base64_encode($subject) . '?=';
        $encodedFromName = '=?UTF-8?B?' . base64_encode($fromName) . '?=';

        $headers = [
            'Date: ' . date(DATE_RFC2822),
            'From: ' . $encodedFromName . ' <' . $fromEmail . '>',
            'To: ' . implode(', ', $cleanRecipients),
            'Subject: ' . $encodedSubject,
            'MIME-Version: 1.0',
            'Content-Type: multipart/alternative; boundary="' . $boundary . '"',
            'X-Mailer: MDF-Archivo-Familiar',
        ];

        $body = implode("\r\n", $headers) . "\r\n\r\n"
            . '--' . $boundary . "\r\n"
            . "Content-Type: text/plain; charset=UTF-8\r\n"
            . "Content-Transfer-Encoding: base64\r\n\r\n"
            . chunk_split(base64_encode($textBody), 76, "\r\n") . "\r\n"
            . '--' . $boundary . "\r\n"
            . "Content-Type: text/html; charset=UTF-8\r\n"
            . "Content-Transfer-Encoding: base64\r\n\r\n"
            . chunk_split(base64_encode($htmlBody), 76, "\r\n") . "\r\n"
            . '--' . $boundary . "--\r\n.";

        $written = fwrite($socket, smtp_dot_stuff(substr($body, 0, -2)) . "\r\n.\r\n");
        if ($written === false) {
            throw new RuntimeException('Error enviando cuerpo del correo SMTP.');
        }
        smtp_expect($socket, [250], 'confirmación DATA');
        smtp_write_cmd($socket, 'QUIT');
        @fclose($socket);
    } catch (Throwable $e) {
        @fclose($socket);
        throw $e;
    }
}
