import { Server } from 'node:http';
import { checkEnv } from '../src/config.js';
import { GmailMailer } from '../src/delivery/mailer.js';

describe('settings', () => {
  const settings = {
    WEB_URL: 'https://proposals.example', SUPABASE_URL: 'x', SUPABASE_SECRET_KEY: 'x', ANTHROPIC_API_KEY: 'x',
    DATABASE_URL: '', GMAIL_USER: '', GMAIL_APP_PASSWORD: '',
  };
  beforeEach(() => Object.entries(settings).forEach(([k, v]) => vi.stubEnv(k, v)));
  afterEach(() => vi.unstubAllEnvs());

  it('names every missing setting', () => {
    vi.stubEnv('SUPABASE_URL', '');
    vi.stubEnv('WEB_URL', '');
    expect(checkEnv).toThrow(/WEB_URL, SUPABASE_URL/);
  });
  it('refuses to send clients localhost links from Vercel, and allows them on a laptop', () => {
    expect(checkEnv).not.toThrow();
    vi.stubEnv('WEB_URL', 'http://localhost:3000');
    expect(checkEnv).not.toThrow();
    vi.stubEnv('VERCEL', '1');
    expect(checkEnv).toThrow(/WEB_URL.*localhost/);
  });
  it('finishes starting on Vercel, which takes over listen and never says it is done', async () => {
    vi.stubEnv('SUPABASE_URL', 'https://db.example');
    const listen = vi.spyOn(Server.prototype, 'listen').mockReturnThis();
    await import('../src/main.js');
    expect(listen).toHaveBeenCalledOnce();
    listen.mockRestore();
  });
  it('starts without Gmail, and says so when something has to be sent', async () => {
    const mailer = new GmailMailer();
    await expect(mailer.send({ to: 'c@x.co', replyTo: 's@x.co', subject: 'S', text: 'Hello' }))
      .rejects.toMatchObject({ maybeSent: false, message: expect.stringMatching(/not set up/) });
  });
});
