# Koya proposals

Turns discovery-call notes into a client proposal. Claude writes the draft, a salesperson revises it, an approver approves it, and the client gets a private link by email. Every step is logged.

- [One-page documentation](docs/documentation.md) ([PDF](docs/documentation.pdf))
- [Full guide](docs/guide.md) to how each part behaves
- [Testing evidence](docs/testing-evidence.md)
- [Design and decisions](docs/design.md)
- [Project brief](PRD.md) and its reference files in `assets/`

`web/` is the Next.js app, `api/` is the NestJS API, and `supabase/schema.sql` is the database.

## Try it without any accounts

Needs Node 22 or later. The database is in memory, Claude's answers are canned, and emails are printed instead of sent.

```bash
cd api && npm install && npm run preview     # terminal 1
cd web && npm install && npm run preview     # terminal 2
```

Open http://localhost:3000 and sign in with the password `preview` as `sam@koya.example` (salesperson), `ava@koya.example` (approver) or `ada@koya.example` (admin). A client email that starts with `fail` shows what a delivery failure looks like.

## Set it up for real

1. **Supabase.** Create a project and run `supabase/schema.sql` in the SQL Editor. Run it again whenever that file changes; it is safe to repeat. Under Authentication, turn off new sign-ups.
2. **First admin.** In Authentication → Users, add yourself with a password. Then run this in the SQL Editor:
   ```sql
   insert into profiles (user_id, full_name, email, role)
   select id, 'Your Name', email, 'admin' from auth.users where email = 'you@example.com';
   ```
   Add everyone else from the Team page. When someone leaves, set their role to removed there.
3. **Gmail (optional for now).** Without it everything works except the email: an approved proposal stays approved, and *Send again* delivers it once Gmail is set up. Turn on 2-step verification for the sending account and create an [app password](https://myaccount.google.com/apppasswords).
4. **Settings.** Copy `api/.env.example` to `api/.env` and `web/.env.example` to `web/.env.local`, and fill them in.
5. **Run.** `npm run dev` in `api/` (port 4000) and in `web/` (port 3000).

## Tests

| Command | What it checks |
|---|---|
| `npm test` in `api/` | The whole API against an in-memory Postgres, with Claude, Gmail and storage made to fail on purpose |
| `npm run test:e2e` in `web/` | The main journeys in a browser, in preview mode. First run `npx playwright install --only-shell chromium` |
| `npm run test:live` in `api/` | Thirty-two tests with real Claude calls, good and bad. Needs `api/.env` and costs about $0.35 with Sonnet 5.6 |

GitHub runs the first two on every push and pull request (`.github/workflows/tests.yml`). They need no keys.

## Deploy to Vercel

Create two projects from this repository, one with the root directory `api` and one with `web`. Add the same settings as in the env files. Only the API gets Supabase settings. In the API project, `WEB_URL` is the web app's address. In the web project, `NEXT_PUBLIC_API_URL` is the API's address.

Whenever `supabase/schema.sql` has changed, run it in the SQL Editor before the new code goes live.

To keep a push with failing tests from going live, connect both projects to GitHub and add the two jobs, *API* and *Web app in a browser*, under [Deployment Checks](https://vercel.com/docs/deployment-checks) in each project's settings.
