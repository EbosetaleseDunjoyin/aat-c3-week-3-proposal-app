import net from 'node:net';
import nodemailer from 'nodemailer';
import { asHtml } from '../src/delivery/email.js';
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

describe('the email as HTML', () => {
  beforeAll(() => void (process.env.WEB_URL = 'https://proposals.example/'));
  it('turns our own link into a button, and keeps the link for when that does not work', () => {
    const html = asHtml('Hi Amara,\n\nYou can view the proposal here: https://proposals.example/p/abc_-1\n\nBest regards,\nSam\n');
    expect(html).toMatch(/<p[^>]*>You can view the proposal here:<\/p>\s*<p[^>]*><a href="https:\/\/proposals\.example\/p\/abc_-1"[^>]*>View the proposal<\/a>/);
    expect(html.match(/href="https:\/\/proposals\.example\/p\/abc_-1"/g)).toHaveLength(2);
    expect(html).toContain('Best regards,<br>Sam');
    expect(asHtml('See it here: https://proposals.example/proposals/1')).toContain('>Open the proposal</a>');
  });
  it('shows what people typed as text, and only links to us', () => {
    const html = asHtml('<img src=x onerror="a()"> & more\n\nSee https://evil.example/p/1\n\nhttps://proposals.example/p/1 is ours');
    expect(html).not.toMatch(/<img|<a /);
    expect(html).toContain('&#60;img src=x onerror=&#34;a()&#34;&#62; &#38; more');
  });
});
