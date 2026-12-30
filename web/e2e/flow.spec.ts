import { expect, type Page, test } from '@playwright/test';

const shot = (page: Page, name: string) =>
  process.env.SHOTS ? page.screenshot({ path: `${process.env.SHOTS}/${name}.png`, fullPage: true }) : undefined;

async function signIn(page: Page, who: string) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(`${who}@koya.example`);
  await page.getByLabel('Password').fill('preview');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Proposals' })).toBeVisible();
}
const as = async (browser: import('@playwright/test').Browser, who: string) => {
  const page = await (await browser.newContext()).newPage();
  await signIn(page, who);
  return page;
};

async function newProposal(page: Page, company: string, extra: Record<string, string> = {}) {
  await page.getByRole('link', { name: 'New proposal' }).click();
  const fields: Record<string, string> = {
    'Client contact': 'Amara Obi',
    Company: company,
    'Client email': 'amara@lumen.example',
    'Date of call': '2026-12-20',
    'What the client needs': 'New clinical staff wait about three weeks for access to the systems they need.',
    'Project scope': 'An onboarding portal with one request form, and a status page for managers.',
    'Recommended services or deliverables': 'Portal build, staff training, 30 days of support',
    ...extra,
  };
  for (const [label, value] of Object.entries(fields)) await page.getByLabel(label, { exact: label === 'Company' }).fill(value);
  await page.getByRole('button', { name: 'Save and continue' }).click();
  await expect(page.getByRole('heading', { name: company, level: 1 })).toBeVisible();
}

test('from call notes to a delivered proposal', async ({ browser }) => {
  const sam = await as(browser, 'sam');
  await newProposal(sam, 'Lumen Health');
  await shot(sam, '1-details');

  // Supporting material, then a draft with the price and timeline missing (PRD 2, 3)
  await sam.getByRole('button', { name: 'Paste text' }).click();
  await sam.getByLabel('Text', { exact: true }).fill('Abuja goes first.');
  await sam.getByRole('button', { name: 'Add text' }).click();
  await expect(sam.getByText('Pasted notes').first()).toBeVisible();
  await sam.getByRole('button', { name: 'Remove Pasted notes' }).click();
  await expect(sam.getByRole('button', { name: 'Remove Pasted notes' })).toHaveCount(0);
  await sam.getByRole('button', { name: 'Write the proposal' }).click();
  await expect(sam.getByText('[To be confirmed: pricing]')).toBeVisible();
  await expect(sam.getByText('What price or price range should this proposal quote?')).toBeVisible();
  await expect(sam.getByRole('button', { name: 'Submit for approval' })).toBeDisabled();
  await shot(sam, '2-gaps');

  // Fill the gaps, one by hand and one with a suggestion that is only saved when accepted (PRD 4)
  await sam.getByRole('button', { name: 'Edit Timeline' }).click();
  await sam.getByLabel('Timeline text').fill('We expect this to take 8 weeks.');
  await sam.getByRole('button', { name: 'Save section' }).click();
  await expect(sam.getByText('We expect this to take 8 weeks.')).toBeVisible();
  await sam.getByRole('button', { name: 'Edit Pricing' }).click();
  await sam.getByLabel('Pricing text').fill('The estimated cost is ₦4,500,000.');
  await sam.getByRole('button', { name: 'Save section' }).click();
  await expect(sam.getByText(/Check ₦4,500,000/)).toBeVisible();
  await sam.getByRole('button', { name: 'Rewrite Next steps' }).click();
  await sam.getByLabel('What should change?').fill('mention a kickoff call');
  await sam.getByRole('button', { name: 'Suggest a new version' }).click();
  await expect(sam.getByText('Suggested version, not saved yet')).toBeVisible();
  await shot(sam, '3-suggestion');
  await sam.getByRole('button', { name: 'Use this version' }).click();
  await expect(sam.getByText('Suggested version, not saved yet')).toHaveCount(0);
  await expect(sam.getByText('Revised: mention a kickoff call')).toBeVisible();
  await expect(sam.getByText('We expect this to take 8 weeks.')).toBeVisible();

  await sam.getByRole('button', { name: 'Submit for approval' }).click();
  await expect(sam.getByText('Waiting for an approver.')).toBeVisible();
  await expect(sam.getByRole('button', { name: 'Approve and send' })).toHaveCount(0);
  await expect(sam.getByRole('button', { name: 'Edit Pricing' })).toHaveCount(0);

  // The approver sends it back, then approves (PRD 5, 6)
  const ava = await as(browser, 'ava');
  await ava.getByRole('link', { name: 'Lumen Health' }).click();
  await ava.getByRole('button', { name: 'Request changes' }).click();
  await ava.getByLabel('What needs to change?').fill('Say when support starts.');
  await ava.getByRole('dialog').getByRole('button', { name: 'Request changes' }).click();
  await expect(ava.getByText('Changes requested', { exact: true }).first()).toBeVisible();

  await sam.reload();
  await expect(sam.getByRole('blockquote')).toContainText('Say when support starts.');
  await sam.getByRole('button', { name: 'Submit for approval' }).click();
  await expect(sam.getByText('Waiting for an approver.')).toBeVisible();

  await ava.reload();
  await ava.getByRole('button', { name: 'Approve and send' }).click();
  // Both must be on screen together: this is the last check before the email leaves
  await expect(ava.getByRole('dialog').getByText('amara@lumen.example')).toBeInViewport({ ratio: 1 });
  await expect(ava.getByRole('dialog').getByRole('button', { name: 'Approve and send' })).toBeInViewport({ ratio: 1 });
  await shot(ava, '4-approve');
  await ava.getByRole('dialog').getByRole('button', { name: 'Approve and send' }).click();
  await expect(ava.getByText(/Sent to amara@lumen.example/)).toBeVisible();
  await shot(ava, '5-sent');

  // What the client gets, signed out
  const link = await ava.getByRole('link', { name: 'See what the client sees' }).getAttribute('href');
  const client = await (await browser.newContext()).newPage();
  await client.goto(link!);
  await expect(client.getByRole('heading', { name: 'Proposal for Lumen Health' })).toBeVisible();
  await expect(client.getByText('₦4,500,000')).toBeVisible();
  await expect(client.getByText(/Edit|Rewrite|Activity/)).toHaveCount(0);
  await shot(client, '6-client');
  const pdf = await client.request.get((await client.getByRole('link', { name: 'Open as PDF' }).getAttribute('href'))!);
  expect((await pdf.body()).subarray(0, 5).toString()).toBe('%PDF-');
  expect((await client.goto('/p/not-a-real-link'))!.status()).toBe(404);
});

test('an admin approves their own, and a failed email is clear and recoverable', async ({ browser }) => {
  const ada = await as(browser, 'ada');
  await newProposal(ada, 'Brightside Schools', { 'Client email': 'fail@brightside.example', Timeline: '6 weeks', Pricing: '$8,000' });
  await ada.getByRole('button', { name: 'Write the proposal' }).click();
  await ada.getByRole('button', { name: 'Submit for approval' }).click();
  await ada.getByRole('button', { name: 'Approve and send' }).click();
  await ada.getByRole('dialog').getByRole('button', { name: 'Approve and send' }).click();
  await expect(ada.getByText(/It stopped while sending the email: Invalid login: 535/)).toBeVisible();
  await expect(ada.getByText('Self-approved by an admin')).toBeVisible();
  await shot(ada, '7-failed');
  await ada.setViewportSize({ width: 390, height: 800 });
  expect(await ada.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await shot(ada, '9-phone');
  await ada.getByRole('link', { name: 'Proposals', exact: true }).click();
  await expect(ada.getByText('Delivery problem')).toBeVisible();
  await shot(ada, '10-phone-register');
  await ada.setViewportSize({ width: 1280, height: 720 });
  await shot(ada, '11-register');
  await ada.getByRole('link', { name: 'Brightside Schools' }).click();

  // Correct the address, which needs a fresh approval
  await ada.getByRole('button', { name: 'Reopen for editing' }).click();
  await ada.getByRole('button', { name: 'Call details' }).click();
  await ada.getByLabel('Client email').fill('head@brightside.example');
  await ada.getByRole('button', { name: 'Save details' }).click();
  await expect(ada.getByLabel('Client email')).toHaveValue('head@brightside.example');
  await ada.getByRole('button', { name: 'Submit for approval' }).click();
  await ada.getByRole('button', { name: 'Approve and send' }).click();
  await ada.getByRole('dialog').getByRole('button', { name: 'Approve and send' }).click();
  await expect(ada.getByText(/Sent to head@brightside.example/)).toBeVisible();
});

test('text that is not saved is never lost or left out of a submission', async ({ browser }) => {
  const sam = await as(browser, 'sam');
  await newProposal(sam, 'Northwind Clinics', { Timeline: '6 weeks', Pricing: '$8,000' });
  await sam.getByRole('button', { name: 'Write the proposal' }).click();
  const submit = sam.getByRole('button', { name: 'Submit for approval' });
  await expect(submit).toBeEnabled();

  // Typed section text survives a look at the call details
  await sam.getByRole('button', { name: 'Edit Introduction' }).click();
  await sam.getByLabel('Introduction text').fill('Typed but not saved.');
  await expect(submit).toBeDisabled();
  await expect(sam.getByText('Save or close Introduction first')).toBeVisible();
  await expect(sam.getByRole('button', { name: 'Write it again' })).toBeDisabled();
  await sam.getByRole('button', { name: 'Call details' }).click();
  await expect(sam.getByLabel('Introduction text')).toBeHidden();
  await sam.getByRole('button', { name: 'Back to the proposal' }).click();
  await expect(sam.getByLabel('Introduction text')).toHaveValue('Typed but not saved.');
  await shot(sam, '12-unsaved');
  await sam.getByRole('button', { name: 'Save section' }).click();
  await expect(submit).toBeEnabled();

  // A corrected address has to be saved before the proposal can go for approval
  await sam.getByRole('button', { name: 'Call details' }).click();
  await sam.getByLabel('Client email').fill('new@northwind.example');
  await expect(submit).toBeDisabled();
  await expect(sam.getByText('Save or close Call details first')).toBeVisible();
  await sam.getByRole('button', { name: 'Save details' }).click();
  await submit.click();
  await expect(sam.getByText(/It goes to new@northwind.example/)).toBeVisible();
});

test('roles: only admins see Team, and a wrong password is explained', async ({ browser, page }) => {
  const sue = await as(browser, 'sue');
  await expect(sue.getByRole('link', { name: 'Team' })).toHaveCount(0);
  const ada = await as(browser, 'ada');
  await ada.getByRole('link', { name: 'Team' }).click();
  await expect(ada.getByRole('cell', { name: 'ava@koya.example' })).toBeVisible();
  await expect(ada.getByRole('link', { name: 'Claude billing page' })).toHaveAttribute('href', 'https://platform.claude.com/spending/billing');
  await shot(ada, '8-team');

  // Someone who leaves loses access at once
  await ada.getByLabel('Role for Sue').selectOption('removed');
  await expect(ada.getByText(/is now removed/)).toBeVisible();
  await sue.reload();
  await expect(sue.getByRole('alert').filter({ hasText: 'Your access has been removed' })).toBeVisible();
  await ada.getByLabel('Role for Sue').selectOption('salesperson');
  await expect(ada.getByText(/is now salesperson/)).toBeVisible();

  await page.goto('/');
  await expect(page).toHaveURL(/login/);
  await page.getByLabel('Email').fill('sam@koya.example');
  await page.getByLabel('Password').fill('wrong');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'do not match' })).toBeVisible();
});

test('a session renews itself once, and signing out ends it in every tab', async ({ browser }) => {
  const sam = await as(browser, 'sam');
  const other = await sam.context().newPage();
  await other.goto('/');
  await expect(other.getByRole('heading', { name: 'Proposals' })).toBeVisible();

  // An access token that has run out is swapped for a new one, by one request only
  let renewals = 0;
  sam.context().on('request', (r) => void (r.method() === 'POST' && r.url().endsWith('/auth/refresh') && renewals++));
  await sam.evaluate(() => {
    const session = JSON.parse(localStorage.getItem('koya-session')!);
    localStorage.setItem('koya-session', JSON.stringify({ ...session, access_token: 'expired', expires_at: 0 }));
  });
  await Promise.all([sam.reload(), other.reload()]);
  await expect(sam.getByRole('heading', { name: 'Proposals' })).toBeVisible();
  await expect(other.getByRole('heading', { name: 'Proposals' })).toBeVisible();
  expect(renewals).toBe(1);

  await sam.getByRole('button', { name: 'Sign out' }).click();
  await expect(sam).toHaveURL(/login/);
  await expect(other).toHaveURL(/login/);

  // A session that cannot be renewed goes back to sign-in
  await signIn(sam, 'sam');
  await sam.evaluate(() => localStorage.setItem('koya-session', JSON.stringify({ access_token: 'x', refresh_token: 'x', expires_at: 0 })));
  await sam.reload();
  await expect(sam).toHaveURL(/login/);
});

test('a lost answer does not create a second proposal, and a shared client is pointed out', async ({ browser }) => {
  const ada = await as(browser, 'ada'); // not Sue, who loses access for a moment in another test
  await newProposal(ada, 'Harbour Foods', { 'Client email': 'kemi@harbour.example' });

  // The API saves Sam's proposal, but the answer never arrives, so Sam saves again
  const sam = await as(browser, 'sam');
  let lost = false;
  await sam.route('**/proposals', async (route) => {
    if (lost || route.request().method() !== 'POST') return route.continue();
    lost = true;
    await route.fetch();
    await route.abort();
  });
  await sam.getByRole('link', { name: 'New proposal' }).click();
  await sam.getByLabel('Client contact').fill('Kemi Ade');
  await sam.getByLabel('Company', { exact: true }).fill('Harbour Group');
  await sam.getByLabel('Client email').fill('Kemi@harbour.example');
  await sam.getByRole('button', { name: 'Save and continue' }).click();
  await expect(sam.getByText('The server could not be reached')).toBeVisible();
  await sam.getByRole('button', { name: 'Save and continue' }).click();
  await expect(sam.getByRole('heading', { name: 'Harbour Group', level: 1 })).toBeVisible();

  await expect(sam.getByRole('note')).toContainText('Harbour Foods, by Ada');
  await expect(sam.getByRole('note').getByRole('link')).toHaveCount(0);
  await shot(sam, '13-same-client');
  await sam.getByRole('link', { name: 'Proposals', exact: true }).click();
  await expect(sam.getByRole('link', { name: 'Harbour Group' })).toHaveCount(1);
});
