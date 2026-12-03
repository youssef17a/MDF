import crypto from 'node:crypto';
import net from 'node:net';
import os from 'node:os';
import tls from 'node:tls';

export interface SmtpPayload {
  host: string;
  port: number;
  encryption: 'tls' | 'ssl' | 'none';
  username: string;
  password: string;
  from_email: string;
  from_name: string;
}

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function dotStuff(text: string): string {
  return text
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((line) => (line.startsWith('.') ? `.${line}` : line))
    .join('\r\n');
}

function wrapBase64(str: string): string {
  const b64 = Buffer.from(str, 'utf8').toString('base64');
  return b64.match(/.{1,76}/g)?.join('\r\n') || '';
}

class SmtpLineReader {
  private buffer = '';
  private queue: string[] = [];
  private waiter: (() => void) | null = null;
  private ended = false;
  private err: Error | null = null;

  constructor(private socket: net.Socket | tls.TLSSocket) {
    this.attach(socket);
  }

  attach(socket: net.Socket | tls.TLSSocket) {
    this.socket = socket;
    socket.on('data', (chunk: Buffer) => {
      this.buffer += chunk.toString('utf8');
      let idx = this.buffer.indexOf('\n');
      while (idx !== -1) {
        const line = this.buffer.slice(0, idx).replace(/\r$/, '');
        this.buffer = this.buffer.slice(idx + 1);
        this.queue.push(line);
        idx = this.buffer.indexOf('\n');
      }
      if (this.waiter) {
        const w = this.waiter;
        this.waiter = null;
        w();
      }
    });
    socket.on('error', (e: Error) => {
      this.err = e;
      if (this.waiter) {
        const w = this.waiter;
        this.waiter = null;
        w();
      }
    });
    socket.on('close', () => {
      this.ended = true;
      if (this.waiter) {
        const w = this.waiter;
        this.waiter = null;
        w();
      }
    });
  }

  private async nextLine(): Promise<string> {
    while (this.queue.length === 0) {
      if (this.err) throw this.err;
      if (this.ended) throw new Error('Conexión cerrada por el servidor SMTP.');
      await new Promise<void>((resolve) => {
        this.waiter = resolve;
      });
    }
    return this.queue.shift()!;
  }

  async readResponse(): Promise<{ code: number; message: string }> {
    const lines: string[] = [];
    let code = 0;
    while (true) {
      const line = await this.nextLine();
      lines.push(line);
      const m = /^(\d{3})([\s-])/.exec(line);
      if (m) {
        code = Number(m[1]);
        if (m[2] === ' ') break;
      } else {
        break;
      }
    }
    return { code, message: lines.join('\n') };
  }
}

async function expectCode(reader: SmtpLineReader, expected: number[], step: string): Promise<string> {
  const { code, message } = await reader.readResponse();
  if (!expected.includes(code)) {
    throw new Error(`Error SMTP en ${step} (código ${code}): ${message}`);
  }
  return message;
}

function writeCmd(socket: net.Socket | tls.TLSSocket, cmd: string): Promise<void> {
  return new Promise((resolve, reject) => {
    socket.write(cmd + '\r\n', (err) => (err ? reject(err) : resolve()));
  });
}

export async function sendSmtpEmail(
  cfg: SmtpPayload,
  toEmails: string[],
  subject: string,
  textBody: string,
  htmlBody: string
): Promise<void> {
  const host = String(cfg.host || '').trim();
  const port = Number(cfg.port || 587);
  const enc = cfg.encryption || 'tls';
  const username = String(cfg.username || '').trim();
  const password = String(cfg.password || '');
  const fromEmail = String(cfg.from_email || username).trim();
  const fromName = String(cfg.from_name || 'MDF — Archivo Familiar').trim();

  if (!host || !Number.isInteger(port) || port <= 0 || port > 65535) {
    throw new Error('Servidor o puerto SMTP no válidos.');
  }
  if (!isValidEmail(fromEmail)) {
    throw new Error('Correo remitente SMTP no válido.');
  }
  const cleanRecipients = toEmails.map((e) => e.trim()).filter(isValidEmail);
  if (cleanRecipients.length === 0) {
    throw new Error('Debes indicar al menos un destinatario válido.');
  }

  let socket: net.Socket | tls.TLSSocket = await new Promise((resolve, reject) => {
    const onErr = (e: Error) => reject(new Error(`No se pudo conectar con ${host}:${port} (${e.message})`));
    if (enc === 'ssl') {
      const s = tls.connect({ host, port, servername: host, rejectUnauthorized: true }, () => {
        s.removeListener('error', onErr);
        resolve(s);
      });
      s.setTimeout(18000, () => s.destroy(new Error('Timeout de conexión SMTP')));
      s.once('error', onErr);
    } else {
      const s = net.connect({ host, port }, () => {
        s.removeListener('error', onErr);
        resolve(s);
      });
      s.setTimeout(18000, () => s.destroy(new Error('Timeout de conexión SMTP')));
      s.once('error', onErr);
    }
  });

  const reader = new SmtpLineReader(socket);

  try {
    await expectCode(reader, [220], 'saludo inicial');
    const ehloHost = (os.hostname() || 'localhost').replace(/[^A-Za-z0-9.-]/g, '') || 'localhost';
    await writeCmd(socket, `EHLO ${ehloHost}`);
    const ehloResp = await expectCode(reader, [250], 'EHLO');

    if (enc === 'tls') {
      if (!/STARTTLS/i.test(ehloResp)) {
        throw new Error('El servidor SMTP no anunció soporte STARTTLS en ese puerto.');
      }
      await writeCmd(socket, 'STARTTLS');
      await expectCode(reader, [220], 'STARTTLS');

      socket = await new Promise<tls.TLSSocket>((resolve, reject) => {
        const plain = socket as net.Socket;
        plain.removeAllListeners('data');
        plain.removeAllListeners('error');
        plain.removeAllListeners('close');
        const upgraded = tls.connect(
          { socket: plain, host, servername: host, rejectUnauthorized: true },
          () => resolve(upgraded)
        );
        upgraded.setTimeout(18000, () => upgraded.destroy(new Error('Timeout TLS SMTP')));
        upgraded.once('error', (err) => reject(err));
      });
      reader.attach(socket);

      await writeCmd(socket, `EHLO ${ehloHost}`);
      await expectCode(reader, [250], 'EHLO tras STARTTLS');
    }

    if (username && password) {
      await writeCmd(socket, 'AUTH LOGIN');
      await expectCode(reader, [334], 'AUTH LOGIN');
      await writeCmd(socket, Buffer.from(username, 'utf8').toString('base64'));
      await expectCode(reader, [334], 'usuario SMTP');
      await writeCmd(socket, Buffer.from(password, 'utf8').toString('base64'));
      await expectCode(reader, [235], 'contraseña SMTP');
    }

    await writeCmd(socket, `MAIL FROM:<${fromEmail}>`);
    await expectCode(reader, [250], 'MAIL FROM');

    for (const rcpt of cleanRecipients) {
      await writeCmd(socket, `RCPT TO:<${rcpt}>`);
      await expectCode(reader, [250, 251], 'RCPT TO');
    }

    await writeCmd(socket, 'DATA');
    await expectCode(reader, [354], 'DATA');

    const boundary = `mdf_bnd_${crypto.randomBytes(12).toString('hex')}`;
    const encodedSubject = `=?UTF-8?B?${Buffer.from(subject, 'utf8').toString('base64')}?=`;
    const encodedFrom = `=?UTF-8?B?${Buffer.from(fromName, 'utf8').toString('base64')}?=`;

    const headers = [
      `Date: ${new Date().toUTCString()}`,
      `From: ${encodedFrom} <${fromEmail}>`,
      `To: ${cleanRecipients.join(', ')}`,
      `Subject: ${encodedSubject}`,
      'MIME-Version: 1.0',
      `Content-Type: multipart/alternative; boundary="${boundary}"`,
      'X-Mailer: MDF-Archivo-Familiar',
    ];

    const payload =
      headers.join('\r\n') +
      '\r\n\r\n' +
      `--${boundary}\r\n` +
      'Content-Type: text/plain; charset=UTF-8\r\n' +
      'Content-Transfer-Encoding: base64\r\n\r\n' +
      wrapBase64(textBody) +
      '\r\n\r\n' +
      `--${boundary}\r\n` +
      'Content-Type: text/html; charset=UTF-8\r\n' +
      'Content-Transfer-Encoding: base64\r\n\r\n' +
      wrapBase64(htmlBody) +
      '\r\n\r\n' +
      `--${boundary}--`;

    await new Promise<void>((resolve, reject) => {
      socket.write(`${dotStuff(payload)}\r\n.\r\n`, (err) => (err ? reject(err) : resolve()));
    });
    await expectCode(reader, [250], 'confirmación DATA');
    await writeCmd(socket, 'QUIT').catch(() => {});
  } finally {
    socket.destroy();
  }
}
