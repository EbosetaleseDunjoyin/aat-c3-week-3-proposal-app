import net from 'node:net';
import nodemailer from 'nodemailer';
import { MailError, sendVia } from '../src/delivery/mailer.js';

/** A tiny SMTP server that misbehaves at one stage. */
async function attempt(stage: string) {
  let delivered = 0;
  let connections = 0;
  const server = net.createServer((socket) => {
    connections++;
    let inData = false;
    socket.on('error', () => {});
    if (stage === 'greeting-drop') return socket.destroy();
    socket.write('220 hi\r\n');
    socket.on('data', (chunk) => {
      for (const line of chunk.toString().split('\r\n')) {
        if (inData) {
          if (line !== '.') continue;
          inData = false;
          if (stage === 'body-rejected') { socket.write('550 spam\r\n'); continue; }
          delivered++;
          if (stage === 'dropped-after-body') return socket.destroy();
          if (stage === 'silent-after-body') return;
          socket.write('250 ok\r\n');
          continue;
        }
        const command = line.split(' ')[0].toUpperCase();
        if (command === 'EHLO') socket.write('250-x\r\n250 AUTH PLAIN\r\n');
        else if (command === 'AUTH') socket.write(stage === 'bad-login' ? '535 no\r\n' : '235 ok\r\n');
        else if (command === 'RCPT') socket.write(stage === 'bad-recipient' ? '550 no such user\r\n' : '250 ok\r\n');
        else if (command === 'DATA') { inData = true; socket.write('354 go\r\n'); }
        else if (command) socket.write('250 ok\r\n');
      }
    });
  });
  await new Promise<void>((r) => server.listen(0, r));
  const { port } = server.address() as net.AddressInfo;
  const transport = nodemailer.createTransport({
    host: '127.0.0.1', port, ignoreTLS: true, auth: { user: 'a', pass: 'b' }, socketTimeout: 500, connectionTimeout: 500,
  });
  const error = await sendVia(transport, {
    from: { name: 'K', address: 'k@x.co' }, to: 'c@x.co', replyTo: 's@x.co', subject: 'S', text: 'Hello',
  }).then(() => null, (e: MailError) => e);
  server.close();
  return { delivered, connections, error };
}

describe('knowing whether the client got the email', () => {
  it('sends one message', async () => {
    expect(await attempt('fine')).toMatchObject({ delivered: 1, error: null });
  });
  it.each(['greeting-drop', 'bad-login', 'bad-recipient', 'body-rejected'])('%s: certainly not sent', async (stage) => {
    const { delivered, error } = await attempt(stage);
    expect(delivered).toBe(0);
    expect(error).toMatchObject({ maybeSent: false });
  });
  it.each(['dropped-after-body', 'silent-after-body'])('%s: may have been sent', async (stage) => {
    const { delivered, error } = await attempt(stage);
    expect(delivered).toBe(1);
    expect(error).toMatchObject({ maybeSent: true });
  });
});
