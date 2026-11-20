// The real SMTP path (nodemailer) against a tiny fake SMTP server on this machine. Nothing is sent anywhere else.
import net from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { env } from '../src/config/env.js';
import { resetPasswordMail, verifyEmailMail } from '../src/modules/mail/mail.templates.js';
import { resetSmtpTransport, sendViaSmtp } from '../src/modules/mail/mailer.service.js';

const received = [];
let server;
let refuseNext = false;

/** Speaks just enough SMTP (EHLO, MAIL, RCPT, DATA, QUIT) to accept one message per connection. */
function startFakeSmtp() {
  return new Promise((resolve) => {
    server = net.createServer((socket) => {
      let data = '';
      let inData = false;
      const message = { from: '', to: [], raw: '' };
      socket.write('220 fake.local ESMTP\r\n');
      socket.on('data', (chunk) => {
        data += chunk.toString('utf8');
        while (data.length) {
          if (inData) {
            const end = data.indexOf('\r\n.\r\n');
            if (end === -1) return;
            message.raw = data.slice(0, end);
            data = data.slice(end + 5);
            inData = false;
            received.push({ ...message });
            socket.write('250 queued\r\n');
            continue;
          }
          const eol = data.indexOf('\r\n');
          if (eol === -1) return;
          const line = data.slice(0, eol);
          data = data.slice(eol + 2);
          if (/^EHLO|^HELO/i.test(line)) socket.write('250 fake.local\r\n');
          else if (/^MAIL FROM:/i.test(line)) {
            if (refuseNext) {
              refuseNext = false;
              socket.write('550 sender refused\r\n');
              continue;
            }
            message.from = /<([^>]*)>/.exec(line)?.[1] ?? '';
            socket.write('250 ok\r\n');
          } else if (/^RCPT TO:/i.test(line)) {
            message.to.push(/<([^>]*)>/.exec(line)?.[1] ?? '');
            socket.write('250 ok\r\n');
          } else if (/^DATA/i.test(line)) {
            inData = true;
            socket.write('354 go ahead\r\n');
          } else if (/^QUIT/i.test(line)) {
            socket.write('221 bye\r\n');
            socket.end();
          } else socket.write('250 ok\r\n');
        }
      });
    });
    server.listen(0, '127.0.0.1', () => resolve(server.address().port));
  });
}

const original = { ...env.mail };

beforeAll(async () => {
  const port = await startFakeSmtp();
  Object.assign(env.mail, { host: '127.0.0.1', port, secure: false, user: '', pass: '', from: 'Estate CRM <no-reply@estate.test>' });
  resetSmtpTransport();
});

afterAll(async () => {
  Object.assign(env.mail, original);
  resetSmtpTransport();
  await new Promise((resolve) => server.close(resolve));
});

/** Decodes quoted-printable text so a long line broken by the mail library can be searched. */
const decoded = (raw) => raw.replace(/=\r?\n/g, '').replace(/=([0-9A-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));

describe('real SMTP delivery', () => {
  it('delivers a reset email with the right sender, recipient, subject and link, in both text and HTML', async () => {
    const mail = resetPasswordMail({ name: 'Meera', token: 'abc123token', minutes: 60 });
    await sendViaSmtp({ from: env.mail.from, to: 'meera@test.local', ...mail });

    expect(received).toHaveLength(1);
    const msg = received[0];
    expect(msg.from).toBe('no-reply@estate.test');
    expect(msg.to).toEqual(['meera@test.local']);
    expect(msg.raw).toMatch(/Subject: Reset your Estate CRM password/);
    expect(msg.raw).toMatch(/Content-Type: multipart\/alternative/);
    const body = decoded(msg.raw);
    expect(body).toContain(`${env.appUrl}/reset-password?token=abc123token`);
    expect(body).toMatch(/text\/plain/);
    expect(body).toMatch(/text\/html/);
  });

  it('delivers a verification email whose link points at the admin site', async () => {
    received.length = 0;
    await sendViaSmtp({ from: env.mail.from, to: 'new@test.local', ...verifyEmailMail({ name: 'New User', token: 'verifytoken99', hours: 24 }) });
    expect(decoded(received[0].raw)).toContain(`${env.appUrl}/verify-email?token=verifytoken99`);
  });

  it('rejects when the server refuses the message, so callers can report the failure', async () => {
    refuseNext = true;
    await expect(sendViaSmtp({ from: env.mail.from, to: 'x@test.local', subject: 'Hi', text: 'hello' })).rejects.toThrow(/refused|550/);
  });

  it('rejects when nothing is listening instead of hanging', async () => {
    Object.assign(env.mail, { port: 1 }); // nothing listens on port 1
    resetSmtpTransport();
    await expect(sendViaSmtp({ from: env.mail.from, to: 'x@test.local', subject: 'Hi', text: 'hello' })).rejects.toThrow();
    Object.assign(env.mail, { port: server.address().port });
    resetSmtpTransport();
  });
});
