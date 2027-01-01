import { expect, type Locator, type Page, test } from '@playwright/test';
import { readFileSync, writeFileSync } from 'node:fs';

const shot = (page: Page, name: string) =>
  process.env.SHOTS ? page.screenshot({ path: `${process.env.SHOTS}/${name}.png`, fullPage: true }) : undefined;

/** Nothing sticks out sideways, for the page and for what is on it. A card that cuts its content off would hide it from the first check alone. */
async function fits(page: Page) {
  const wide = await page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    const scrolls = (el: Element | null): boolean => !!el && (/auto|scroll/.test(getComputedStyle(el).overflowX) || scrolls(el.parentElement));
    return [...document.querySelectorAll('body *')]
      .filter((el) => el.getBoundingClientRect().right > width + 1 && !scrolls(el.parentElement))
      .map((el) => `${el.tagName} ${el.textContent?.slice(0, 40)}`)
      .concat(document.documentElement.scrollWidth > width ? ['the page scrolls sideways'] : []);
  });
  expect(wide).toEqual([]);
}

/** The API allows 10 sign-ins per account in 15 minutes, so the tests share them out: only use ada or abe where an admin is needed. */
async function signIn(page: Page, who: string, password = 'preview') {
  await page.goto('/login');
  await page.getByLabel('Email').fill(`${who}@koya.example`);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Proposals', exact: true })).toBeVisible();
}
const as = async (browser: import('@playwright/test').Browser, who: string) => {
  const page = await (await browser.newContext()).newPage();
  await signIn(page, who);
  return page;
};

async function choose(page: Page, label: string, option: string | RegExp) {
  await page.getByLabel(label, { exact: true }).click();
  await page.getByRole('option', { name: option }).click();
}

/** Opens a page from the menu, which is behind a button below a laptop. */
async function goTo(page: Page, name: string) {
  const button = page.getByRole('button', { name: 'Menu', exact: true });
  if (await button.isVisible()) await button.click();
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name, exact: name === 'Proposals' }).click();
}
const filters = (page: Page) => page.getByRole('button', { name: /^Filters/ }).click();

/** Drags a real file from the computer over something and, unless told to stop there, lets go. */
async function drag(file: string, to: Locator, letGo = true) {
  await to.scrollIntoViewIfNeeded();
  const [page, box] = [to.page(), (await to.boundingBox())!];
  const browser = await page.context().newCDPSession(page);
  const at = { x: box.x + box.width / 2, y: box.y + box.height / 2, data: { items: [], files: [file], dragOperationsMask: 1 } };
  for (const type of ['dragEnter', 'dragOver', ...(letGo ? ['drop'] : [])] as const) await browser.send('Input.dispatchDragEvent', { type: type as 'drop', ...at });
}

/** Saves the call details, without having the proposal written unless asked. */
async function newProposal(page: Page, company: string, extra: Record<string, string> = {}, save = 'Save without writing') {
  await page.getByRole('link', { name: 'New proposal' }).click();
  const fields: Record<string, string> = {
    'Client name': 'Amara Obi',
    Company: company,
    'Client email': `amara@${company.split(/\W/)[0].toLowerCase()}.example`, // one client and call date is one proposal
    'Date of call': '2026-12-20',
    'What the client needs': 'New clinical staff wait about three weeks for access to the systems they need.',
    'Project scope': 'An onboarding portal with one request form, and a status page for managers.',
    'Recommended services or deliverables': 'Portal build, staff training, 30 days of support',
    ...extra,
  };
  for (const [label, value] of Object.entries(fields)) await page.getByLabel(label, { exact: label === 'Company' }).fill(value);
  await page.getByRole('button', { name: save }).click();
  await expect(page.getByRole('heading', { name: company, level: 1 })).toBeVisible();
}
const edit = (page: Page) => page.getByRole('button', { name: 'Edit', exact: true });
const saveEdit = (page: Page) => page.getByRole('button', { name: 'Save proposal' });
/** What the staff read out to the client. */
const passwordOf = async (page: Page) => (await page.getByText(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/).textContent())!;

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
  await sam.getByRole('button', { name: 'Write the proposal', exact: true }).click();
  await expect(sam.getByText('[To be confirmed: pricing]')).toBeVisible();
  await expect(sam.getByText('What price or price range should this proposal quote?')).toBeVisible();
  await expect(sam.getByRole('button', { name: 'Submit for approval' })).toBeDisabled();
  await shot(sam, '2-gaps');

  // The next step is on the left, stays in view, and each item opens what it is about
  const next = sam.getByRole('region', { name: 'Next step', exact: true });
  const left = async (el: Locator) => (await el.boundingBox())!.x;
  expect(await left(next)).toBeGreaterThan(await left(sam.getByRole('article')));
  await next.getByRole('button', { name: 'Timeline still has something to be confirmed.' }).click();
  await expect(sam.getByLabel('Timeline text')).toBeFocused();
  await expect(sam.getByRole('heading', { name: 'Timeline' })).toBeInViewport();
  await expect(next.getByRole('button', { name: 'Pricing still has something to be confirmed.' })).toBeInViewport();
  await shot(sam, '21-next-step');

  // Fill the gaps, one by hand and one with a suggestion that is only saved when accepted (PRD 4)
  await sam.getByLabel('Timeline text').fill('We expect this to take 8 weeks.');
  await next.getByRole('button', { name: 'Pricing still has something to be confirmed.' }).click(); // the same edit, further down
  await expect(sam.getByLabel('Pricing text')).toBeFocused();
  await expect(sam.getByLabel('Timeline text')).toHaveValue('We expect this to take 8 weeks.');
  await sam.getByLabel('Pricing text').fill(' ');
  await expect(saveEdit(sam)).toBeDisabled();
  await expect(sam.getByText('A section is empty.')).toBeVisible();
  await sam.getByLabel('Pricing text').fill('The estimated cost is ₦4,500,000.');
  await expect(saveEdit(sam)).toBeInViewport({ ratio: 1 }); // wherever they are in the text
  await expect(sam.getByRole('button', { name: /^Rewrite/ })).toHaveCount(0);
  await shot(sam, '30-one-edit');
  await saveEdit(sam).click();
  await expect(edit(sam)).toBeEnabled(); // saved, not only typed
  await expect(sam.getByText('We expect this to take 8 weeks.')).toBeVisible();
  await expect(sam.getByText('Timeline, Pricing', { exact: true })).toBeVisible(); // one line in the activity
  await expect(sam.getByText(/Check ₦4,500,000/)).toBeVisible();
  await sam.getByRole('button', { name: 'Rewrite Next steps' }).click();
  await sam.getByLabel('What should change?').fill('mention a kickoff call');
  await sam.getByRole('button', { name: 'Suggest a new version' }).click();
  await expect(sam.getByText('Suggested version, not saved yet')).toBeVisible();
  await expect(edit(sam)).toBeDisabled(); // one thing at a time
  await next.getByRole('button', { name: 'Next steps' }).click(); // goes to the suggestion, and does not accept it
  await sam.waitForTimeout(300);
  await shot(sam, '3-suggestion');
  await sam.getByRole('button', { name: 'Use this version' }).click();
  await expect(sam.getByText('Suggested version, not saved yet')).toHaveCount(0);
  await expect(sam.getByText('Revised: mention a kickoff call')).toBeVisible();
  await expect(sam.getByText('We expect this to take 8 weeks.')).toBeVisible();

  await sam.getByRole('button', { name: 'Submit for approval' }).click();
  await expect(sam.getByText('Waiting for an approver.')).toBeVisible();
  await expect(sam.getByRole('button', { name: 'Approve and send' })).toHaveCount(0);
  await expect(edit(sam)).toHaveCount(0);
  const password = await passwordOf(sam); // already, so it can reach the client before the email does
  await sam.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await sam.getByRole('button', { name: 'Copy' }).click();
  await expect(sam.getByRole('button', { name: 'Copied' })).toBeVisible();
  expect(await sam.evaluate(() => navigator.clipboard.readText())).toBe(password);
  await shot(sam, '31-password');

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
  await expect(ava.getByRole('dialog').getByText('sam@koya.example')).toBeVisible(); // who gets the client's reply
  await expect(ava.getByLabel('Email text')).toContainText('It opens with a password, which Sam will send you separately.');
  await expect(ava.getByLabel('Email text')).not.toContainText(password);
  await expect(ava.getByRole('dialog').getByText('Lumen Health proposal.pdf, locked with the client’s password')).toBeVisible();
  await shot(ava, '4-approve');
  await ava.getByRole('dialog').getByRole('button', { name: 'Approve and send' }).click();
  await expect(ava.getByText(/Sent to amara@lumen.example/)).toBeVisible();
  await shot(ava, '5-sent');

  // What the client gets, signed out
  const link = await ava.getByRole('link', { name: 'See what the client sees' }).getAttribute('href');
  const client = await (await browser.newContext()).newPage();
  await client.goto(link!);
  await expect(client.getByLabel('Password')).toBeVisible();
  expect(await client.content()).not.toMatch(/Lumen|Amara|4,500,000/); // nothing about the proposal, not even in the page's source
  await shot(client, '32-client-password');
  await client.getByLabel('Password').fill('wrong one');
  await client.getByRole('button', { name: 'Open the proposal' }).click();
  await expect(client.getByRole('alert').filter({ hasText: 'That password is not right.' })).toBeVisible();
  await client.getByLabel('Password').fill(password.toLowerCase().replace('-', ' – ')); // as a phone might type it
  await client.getByLabel('Password').press('Enter');
  await expect(client.getByRole('heading', { name: 'Proposal for Lumen Health' })).toBeVisible();
  await expect(client.getByText('₦4,500,000')).toBeVisible();
  await expect(client.getByText(/Edit|Rewrite|Activity/)).toHaveCount(0);
  await shot(client, '6-client');
  await client.setViewportSize({ width: 360, height: 740 });
  await fits(client);
  await shot(client, '6-client-phone');
  const [pdf] = await Promise.all([client.waitForEvent('download'), client.getByRole('button', { name: 'Download as PDF' }).click()]);
  expect(pdf.suggestedFilename()).toBe('Lumen Health proposal.pdf');
  expect(readFileSync(await pdf.path()).subarray(0, 5).toString()).toBe('%PDF-');

  // The client says yes, once, and the staff see it
  await client.getByLabel('Your name').fill('Amara Obi');
  await client.getByLabel('Your name').press('Enter'); // not by accident
  await client.getByRole('button', { name: 'Approve this proposal' }).click();
  await expect(client.getByText(/^Approved by Amara Obi on/)).toBeVisible();
  await expect(client.getByRole('button', { name: /Approve this proposal|Ask for a change/ })).toHaveCount(0);
  await fits(client);
  await shot(client, '33-client-approved-phone');
  await client.reload(); // asked again, and it is remembered
  await client.getByLabel('Password').fill(password);
  await client.getByLabel('Password').press('Enter');
  await expect(client.getByText(/^Approved by Amara Obi on/)).toBeVisible();
  expect((await client.goto('/p/not-a-real-link'))!.status()).toBe(404);

  // Closed, it opens for nobody, until it is opened again. That is for the owner, not the approver
  await expect(ava.getByRole('button', { name: 'Close the client’s link' })).toHaveCount(0);
  await sam.reload();
  await expect(sam.getByText('Approvers told by email')).toHaveCount(2); // each time it was submitted
  await expect(sam.getByText(/^Approved by the client: Amara Obi, on/)).toBeVisible();
  await expect(sam.getByText('Salesperson told by email')).toBeVisible();
  await shot(sam, '34-approved-by-client');
  await sam.getByRole('button', { name: 'Close the client’s link' }).click();
  await expect(sam.getByText('The client’s link is closed, so nobody can open it.')).toBeVisible();
  await expect(sam.getByRole('link', { name: 'See what the client sees' })).toHaveCount(0);
  await expect(sam.getByText(password)).toHaveCount(0);
  await shot(sam, '27-link-closed');
  expect((await client.goto(link!))!.status()).toBe(404);
  await sam.getByRole('button', { name: 'Open the client’s link again' }).click();
  await expect(sam.getByRole('link', { name: 'See what the client sees' })).toBeVisible();
  expect((await client.goto(link!))!.status()).toBe(200);
  await sam.getByRole('link', { name: 'Back to proposals' }).click();
  await expect(sam.getByRole('row', { name: /Lumen Health/ }).getByText('Approved by the client')).toBeVisible();
});

test('the client asks for a change, and can approve only after the updated version is sent', async ({ browser }) => {
  const abe = await as(browser, 'abe'); // does the work of all three here, which an admin may
  await newProposal(abe, 'Marula Studios', { Timeline: '6 weeks', Pricing: '$8,000' }, 'Save and write the proposal');
  const deliver = async () => {
    await abe.getByRole('button', { name: 'Submit for approval' }).click();
    await abe.getByRole('button', { name: 'Approve and send' }).click();
    await abe.getByRole('dialog').getByRole('button', { name: 'Approve and send' }).click();
    await expect(abe.getByText(/^Sent to amara@marula.example/)).toBeVisible();
  };
  await deliver();
  const url = (await abe.getByRole('link', { name: 'See what the client sees' }).getAttribute('href'))!;
  const password = await passwordOf(abe);
  const visit = async () => {
    const page = await (await browser.newContext({ viewport: { width: 360, height: 740 } })).newPage();
    await page.goto(url);
    await page.getByLabel('Password').fill(password);
    await page.getByLabel('Password').press('Enter');
    return page;
  };
  const [client, stale] = [await visit(), await visit()];
  const approve = (page: Page) => page.getByRole('button', { name: 'Approve this proposal' });

  await client.getByLabel('Your name').fill('Amara Obi');
  await client.getByRole('button', { name: 'Ask for a change' }).click();
  await expect(client.getByLabel('What should change?')).toBeFocused();
  await expect(approve(client)).toHaveCount(0);
  await client.getByLabel('What should change?').fill('Start in March.\nAnd split the price in two.');
  await fits(client);
  await shot(client, '35-client-asks-phone');
  await client.getByRole('button', { name: 'Send the request' }).click();
  await expect(client.getByText(/^You asked for a change on/)).toBeVisible();
  await expect(client.getByText('We expect this to take 6 weeks.')).toBeVisible(); // what it is about
  await expect(client.getByRole('button', { name: /Approve this proposal|Ask for a change/ })).toHaveCount(0);
  await shot(client, '36-client-asked-phone');
  await stale.getByLabel('Your name').fill('Amara Obi');
  await approve(stale).click();
  await expect(stale.getByText('You asked for a change, so this version can no longer be approved.')).toBeVisible();

  // The team finds it in the list, and sees what to do
  await abe.getByRole('link', { name: 'Back to proposals' }).click();
  await abe.getByRole('group', { name: 'Stage' }).getByRole('button', { name: /Client wants changes/ }).click();
  await shot(abe, '37-client-wants-changes');
  await abe.getByRole('link', { name: 'Marula Studios' }).click();
  await expect(abe.getByRole('blockquote')).toContainText('And split the price in two.');
  await expect(abe.getByText('Change requested by the client')).toBeVisible();
  await shot(abe, '38-revise');
  await abe.getByRole('button', { name: 'Revise the proposal' }).click();
  await edit(abe).click();
  await abe.getByLabel('Timeline text').fill('We start in March and finish in 6 weeks.');
  await saveEdit(abe).click();
  await expect(edit(abe)).toBeEnabled();
  await expect(abe.getByRole('blockquote')).toContainText('And split the price in two.'); // still there to work from
  await shot(abe, '39-revising');

  // Meanwhile the client sees neither version
  await client.reload();
  await client.getByLabel('Password').fill(password);
  await client.getByLabel('Password').press('Enter');
  await expect(client.getByRole('heading', { name: 'An updated version is on its way' })).toBeVisible();
  await expect(client.getByText(/6 weeks/)).toHaveCount(0);
  await fits(client);
  await shot(client, '40-client-waits-phone');

  await deliver();
  await expect(abe.getByRole('blockquote')).toHaveCount(0);
  await approve(stale).click(); // a tab from before must not approve what it does not show
  await expect(stale.getByText('This proposal was updated after you opened it.')).toBeVisible();
  const again = await visit();
  await expect(again.getByText('We start in March and finish in 6 weeks.')).toBeVisible();
  await again.getByLabel('Your name').fill('Amara Obi');
  await approve(again).click();
  await expect(again.getByText(/^Approved by Amara Obi on/)).toBeVisible();
  await abe.getByRole('link', { name: 'Back to proposals' }).click();
  await abe.getByRole('group', { name: 'Stage' }).getByRole('button', { name: /Approved by the client/ }).click();
  await expect(abe.getByRole('link', { name: 'Marula Studios' })).toBeVisible();
  for (const width of [1024, 390]) {
    await abe.setViewportSize({ width, height: 800 });
    await fits(abe);
    await shot(abe, `41-list-${width}`);
  }
});

test('the client rejects with a reason, and a new offer goes round again', async ({ browser }) => {
  const abe = await as(browser, 'abe');
  await newProposal(abe, 'Baobab Labs', { Timeline: '6 weeks', Pricing: '$8,000' }, 'Save and write the proposal');
  const deliver = async () => {
    await abe.getByRole('button', { name: 'Submit for approval' }).click();
    await abe.getByRole('button', { name: 'Approve and send' }).click();
    await abe.getByRole('dialog').getByRole('button', { name: 'Approve and send' }).click();
    await expect(abe.getByText(/^Sent to amara@baobab.example/)).toBeVisible();
  };
  await deliver();
  const url = (await abe.getByRole('link', { name: 'See what the client sees' }).getAttribute('href'))!;
  const password = await passwordOf(abe);
  const client = await (await browser.newContext({ viewport: { width: 360, height: 740 } })).newPage();
  const open = async () => {
    await client.goto(url);
    await client.getByLabel('Password').fill(password);
    await client.getByLabel('Password').press('Enter');
  };
  await open();
  await client.getByLabel('Your name').fill('Amara Obi');
  await client.getByRole('button', { name: 'Reject' }).click(); // asks once more, because it is their only answer to this version
  await expect(client.getByLabel('Why not? (optional)')).toBeFocused();
  await expect(client.getByRole('button', { name: 'Reject this proposal' })).toBeEnabled();
  await client.getByLabel('Why not? (optional)').fill('Over our budget.');
  await fits(client);
  await shot(client, '42-client-rejects-phone');
  await client.getByRole('button', { name: 'Reject this proposal' }).click();
  await expect(client.getByText(/^You rejected this proposal on/)).toBeVisible();
  await expect(client.getByRole('button', { name: /Approve this proposal|Ask for a change|Reject/ })).toHaveCount(0);
  await shot(client, '43-client-rejected-phone');

  await abe.getByRole('link', { name: 'Back to proposals' }).click();
  await abe.getByRole('group', { name: 'Stage' }).getByRole('button', { name: /Rejected by the client/ }).click();
  await abe.getByRole('link', { name: 'Baobab Labs' }).click();
  await expect(abe.getByRole('blockquote')).toContainText('Amara Obi rejected this');
  await expect(abe.getByRole('blockquote')).toContainText('Over our budget.');
  await shot(abe, '44-rejected');
  await abe.getByRole('button', { name: 'Revise the proposal' }).click();
  await edit(abe).click();
  await abe.getByLabel('Pricing text').fill('The estimated cost is $6,000.');
  await saveEdit(abe).click();
  await expect(edit(abe)).toBeEnabled();
  await open();
  await expect(client.getByRole('heading', { name: 'An updated version is on its way' })).toBeVisible();
  await deliver();
  await open();
  await expect(client.getByText('The estimated cost is $6,000.')).toBeVisible();
  await client.getByLabel('Your name').fill('Amara Obi');
  await client.getByRole('button', { name: 'Approve this proposal' }).click();
  await expect(client.getByText(/^Approved by Amara Obi on/)).toBeVisible();
});

test('staff are told in the app, and admins see problems, reports and what Claude costs', async ({ browser }) => {
  const abe = await as(browser, 'abe');
  await newProposal(abe, 'Palm Grove', { 'Client email': 'fail@palm.example', Timeline: '6 weeks', Pricing: '$8,000' }, 'Save and write the proposal');
  await abe.getByRole('button', { name: 'Submit for approval' }).click();
  await expect(abe.getByRole('button', { name: 'Approve and send' })).toBeVisible();

  // The approver sees that something came in, and where
  const ava = await as(browser, 'ava');
  for (const name of ['Reports', 'Claude usage', 'Problems', 'Team']) await expect(ava.getByRole('link', { name })).toHaveCount(0);
  await expect(ava.getByRole('link', { name: /^Notifications \d+ new/ })).toBeVisible();
  await goTo(ava, 'Notifications');
  const waiting = ava.getByRole('link', { name: /Palm Grove is waiting for your approval/ });
  await expect(waiting).toContainText('New');
  await expect(ava.getByRole('link', { name: 'Notifications', exact: true })).toBeVisible(); // seen, so nothing to count
  await shot(ava, '45-notifications');
  await waiting.click();
  await ava.getByRole('button', { name: 'Approve and send' }).click();
  await ava.getByRole('dialog').getByRole('button', { name: 'Approve and send' }).click();
  await expect(ava.getByText('The email did not reach Amara Obi')).toBeVisible();

  // Something else breaks, and Ava says what happened
  await ava.route('**/pdf', (route) => route.fulfill({
    status: 500, headers: { 'Access-Control-Allow-Origin': '*' }, json: { message: 'Something went wrong on the server. Reference: 1a2b3c4d', reference: '1a2b3c4d' },
  }));
  await ava.getByRole('button', { name: 'Download PDF' }).click();
  await ava.getByRole('button', { name: 'Report this' }).click();
  await expect(ava.getByRole('dialog')).toContainText('error 1a2b3c4d');
  await ava.getByLabel('What were you doing, and what happened?').fill('I wanted the PDF for a call.');
  await shot(ava, '46-report');
  await ava.getByRole('button', { name: 'Send the report' }).click();
  await expect(ava.getByText('The admins can see your report now.')).toBeVisible();
  await ava.getByRole('dialog').getByRole('button', { name: 'Close' }).first().click();
  await expect(ava.getByRole('dialog')).toHaveCount(0);

  await abe.goto('/notifications');
  await expect(abe.getByRole('link', { name: /Palm Grove could not be sent to the client/ })).toBeVisible();
  await abe.getByRole('link', { name: /Ava reported a problem/ }).click();
  const problem = (text: string) => abe.getByRole('listitem').filter({ hasText: text });
  await expect(problem('I wanted the PDF for a call.')).toContainText('Reported by Ava');
  await abe.getByLabel('Search').fill('palm grove');
  const failed = problem('An email to a client could not be sent');
  await expect(failed).toContainText('Invalid login: 535');
  await shot(abe, '47-problems');
  await failed.getByRole('button', { name: 'Mark as solved' }).click();
  await expect(failed).toHaveCount(0);
  await abe.getByRole('group', { name: 'Show' }).getByRole('button', { name: /^Solved/ }).click();
  await expect(failed).toContainText('Solved by Abe');
  await failed.getByRole('button', { name: 'Open it again' }).click();
  await expect(failed).toHaveCount(0);

  await goTo(abe, 'Reports');
  await expect(abe.getByRole('row', { name: /^Abe/ })).toBeVisible();
  await expect(abe.getByRole('region', { name: 'What clients said' })).toContainText('No answer yet');
  await choose(abe, 'Period', 'Last month'); // before anything was made
  await expect(abe.getByText('No proposals in this period.')).toBeVisible();
  await choose(abe, 'Period', 'All time');
  await expect(abe.getByRole('row', { name: /^Abe/ })).toBeVisible();
  await goTo(abe, 'Claude usage');
  await expect(abe.getByRole('region', { name: 'By kind of work' })).toContainText('Writing a proposal');
  await expect(abe.getByRole('region', { name: 'By person' })).toContainText(/Abe\$0\.\d{3}, \d+ uses?/);
  await expect(abe.getByRole('link', { name: 'Claude billing page' })).toHaveAttribute('href', 'https://platform.claude.com/spending/billing');

  for (const width of [360, 390, 768, 1024, 1280]) {
    await abe.setViewportSize({ width, height: 800 });
    for (const [path, ready] of [['notifications', 'Palm Grove'], ['problems', 'Reported by Ava'], ['reports', 'By person'], ['usage', 'By person']]) {
      await abe.goto(`/${path}`);
      await expect(abe.getByText(ready).first()).toBeVisible();
      await fits(abe);
      if (width !== 390) await shot(abe, `48-${path}-${width}`);
    }
  }

  // Not in the menu, and not by typing the address either
  await ava.goto('/reports');
  await expect(ava.getByRole('alert').filter({ hasText: 'Your role (approver) cannot do this.' })).toBeVisible();
  await expect(ava.getByText('New proposals')).toHaveCount(0);
});

test('saving the call details has the proposal written, once, and asks before replacing one', async ({ browser }) => {
  const sam = await as(browser, 'sam');
  let written = 0;
  sam.on('request', (r) => void (r.url().endsWith('/generate') && r.method() === 'POST' && written++));
  await newProposal(sam, 'Juniper Foods', { Timeline: '6 weeks', Pricing: '$8,000' }, 'Save and write the proposal');
  await expect(sam.getByText('Claude is writing the proposal.')).toBeVisible();
  await expect(sam.getByText('We expect this to take 6 weeks.')).toBeVisible();
  expect(sam.url()).not.toContain('#');
  await sam.reload();
  await expect(sam.getByText('We expect this to take 6 weeks.')).toBeVisible();
  expect(written).toBe(1);

  // Typed by hand, so it is not replaced without asking
  await edit(sam).click();
  await expect(sam.getByLabel('Introduction text')).toBeFocused();
  await sam.getByLabel('Introduction text').fill('In my own words.');
  await saveEdit(sam).click();
  await expect(edit(sam)).toBeEnabled();
  const details = async (timeline: string, yes: boolean) => {
    await sam.getByRole('button', { name: 'Call details' }).click();
    await sam.locator('[name=proposed_timeline]').fill(timeline); // the section of that name is on the page too, hidden
    const asked = sam.waitForEvent('dialog').then(async (d) => { const said = d.message(); await (yes ? d.accept() : d.dismiss()); return said; });
    await sam.getByRole('button', { name: 'Save details' }).click();
    expect(await asked).toContain('This replaces every section, including your edits.');
  };
  await details('7 weeks', false);
  await expect(sam.locator('[name=proposed_timeline]')).toHaveValue('7 weeks'); // saved all the same
  await sam.getByRole('button', { name: 'Back to the proposal' }).click();
  await expect(sam.getByText('In my own words.')).toBeVisible();
  expect(written).toBe(1);
  await details('9 weeks', true);
  await expect(sam.getByText('We expect this to take 9 weeks.')).toBeVisible();
  await expect(sam.getByText('In my own words.')).toHaveCount(0);
  expect(written).toBe(2);

  // Leaving an edit with something typed asks first
  await edit(sam).click();
  await sam.getByLabel('Introduction text').fill('Not sure about this.');
  sam.once('dialog', (d) => d.dismiss());
  await sam.getByRole('button', { name: 'Cancel' }).click();
  await expect(sam.getByLabel('Introduction text')).toHaveValue('Not sure about this.');
  sam.once('dialog', (d) => d.accept());
  await sam.getByRole('button', { name: 'Cancel' }).click();
  await expect(sam.getByText('Not sure about this.')).toHaveCount(0);

  // With nothing to write from, it is saved and says what is missing
  await newProposalWithNothing(sam);
  await expect(sam.getByText('Add the client’s needs, scope or some supporting material first.')).toBeVisible();
  await expect(sam.getByRole('button', { name: 'Write the proposal', exact: true })).toBeEnabled();
});
async function newProposalWithNothing(page: Page) {
  await page.getByRole('link', { name: 'Back to proposals' }).click();
  await newProposal(page, 'Empty Notes', { 'What the client needs': '', 'Project scope': '' }, 'Save and write the proposal');
}

test('an admin approves their own, and a failed email is clear and recoverable', async ({ browser }) => {
  const ada = await as(browser, 'ada');
  await newProposal(ada, 'Brightside Schools', { 'Client email': 'fail@brightside.example', Timeline: '6 weeks', Pricing: '$8,000' });
  await ada.getByRole('button', { name: 'Write the proposal', exact: true }).click();
  await ada.getByRole('button', { name: 'Submit for approval' }).click();
  await ada.getByRole('button', { name: 'Approve and send' }).click();
  await ada.getByRole('dialog').getByRole('button', { name: 'Approve and send' }).click();
  await expect(ada.getByText('The email did not reach Amara Obi')).toBeVisible();
  await expect(ada.getByText(/It stopped while sending the email: Invalid login: 535/)).toBeVisible();
  await expect(ada.getByText('Self-approved by an admin')).toBeVisible();
  const [client] = await Promise.all([ada.waitForEvent('popup'), ada.getByRole('link', { name: 'See what the client sees' }).click()]); // approved, so it can be sent by hand
  await client.getByLabel('Password').fill(await passwordOf(ada));
  await client.getByLabel('Password').press('Enter');
  await expect(client.getByRole('heading', { name: 'Proposal for Brightside Schools' })).toBeVisible();
  await shot(ada, '7-failed');
  await ada.setViewportSize({ width: 390, height: 800 });
  await fits(ada);
  await shot(ada, '9-phone');
  await goTo(ada, 'Proposals');
  await expect(ada.locator('tbody tr').filter({ hasText: 'Brightside Schools' })).toContainText('Not delivered');
  await ada.getByRole('button', { name: 'Actions for Brightside Schools' }).click();
  await expect(ada.getByRole('menuitem')).toHaveText(['View', 'Download PDF', 'Archive']); // approved, so not to be edited
  await ada.keyboard.press('Escape');
  await shot(ada, '10-phone-register');
  await ada.setViewportSize({ width: 1280, height: 720 });
  await shot(ada, '11-register');
  await ada.getByRole('link', { name: 'Brightside Schools' }).click();

  // Correct the address, which needs a fresh approval
  await ada.getByRole('button', { name: 'Reopen for editing' }).click();
  await expect(ada.getByRole('button', { name: 'Submit for approval' })).toBeVisible();
  await client.reload();
  await expect(client.getByText('This proposal is not available')).toBeVisible();
  await ada.getByRole('button', { name: 'Call details' }).click();
  await ada.getByLabel('Client email').fill('head@brightside.example');
  ada.once('dialog', (d) => d.dismiss()); // the text does not need writing again for an address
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
  await sam.getByRole('button', { name: 'Write the proposal', exact: true }).click();
  const submit = sam.getByRole('button', { name: 'Submit for approval' });
  await expect(submit).toBeEnabled();

  // An older draft can lack something from the call details, which are not on screen
  await sam.route('**/proposals/*-*', async (route) => {
    if (route.request().resourceType() === 'document') return route.continue();
    const response = await route.fetch();
    const p = await response.json();
    p.checks.blockers = [{ at: 'client_email', message: 'Add the client email.' }];
    await route.fulfill({ response, json: p });
  });
  await sam.reload();
  await sam.getByRole('button', { name: 'Add the client email.' }).click();
  await expect(sam.getByLabel('Client email')).toBeFocused();
  await sam.unroute('**/proposals/*-*');
  await sam.reload();

  // Typed section text survives a look at the call details
  await edit(sam).click();
  await sam.getByLabel('Introduction text').fill('Typed but not saved.');
  await expect(submit).toBeDisabled();
  await expect(sam.getByText('Save or close Proposal text first')).toBeVisible();
  await expect(sam.getByRole('button', { name: 'Write it again' })).toBeDisabled();
  await sam.getByRole('button', { name: 'Call details' }).click();
  await expect(sam.getByLabel('Introduction text')).toBeHidden();
  await sam.getByRole('button', { name: 'Back to the proposal' }).click();
  await expect(sam.getByLabel('Introduction text')).toHaveValue('Typed but not saved.');
  await sam.getByRole('button', { name: 'Call details' }).click();
  await sam.getByRole('button', { name: 'Proposal text', exact: true }).click(); // from the next step, straight back to what is not saved
  await expect(sam.getByLabel('Introduction text')).toBeFocused();
  await expect(sam.getByLabel('Introduction text')).toHaveValue('Typed but not saved.');
  await shot(sam, '12-unsaved');
  await saveEdit(sam).click();
  await expect(submit).toBeEnabled();

  // A corrected address has to be saved before the proposal can go for approval
  await sam.getByRole('button', { name: 'Call details' }).click();
  await sam.getByLabel('Client email').fill('new@northwind.example');
  await expect(submit).toBeDisabled();
  await expect(sam.getByText('Save or close Call details first')).toBeVisible();
  await sam.getByRole('region', { name: 'Next step', exact: true }).getByRole('button', { name: 'Call details' }).click(); // already there, so nothing typed is lost
  await expect(sam.getByLabel('Client email')).toHaveValue('new@northwind.example');
  sam.once('dialog', (d) => d.dismiss());
  await sam.getByRole('button', { name: 'Save details' }).click();
  await submit.click();
  await expect(sam.getByText(/It goes to new@northwind.example/)).toBeVisible();
});

test('saving twice in a row is not taken for someone else, but someone else still is', async ({ browser }) => {
  const sam = await as(browser, 'sam');
  await newProposal(sam, 'Quickstep Clinics', { Timeline: '6 weeks', Pricing: '$8,000' });
  await sam.getByRole('button', { name: 'Write the proposal', exact: true }).click();
  const part = (name: string) => sam.getByRole('region', { name, exact: true });
  const conflict = sam.getByText(/Someone changed this proposal/);
  await sam.route('**/sections', async (route) => { // a slow connection
    await new Promise((r) => setTimeout(r, 700));
    await route.continue();
  });

  for (const name of ['Timeline', 'Pricing']) {
    await sam.getByRole('button', { name: `Rewrite ${name} with Claude` }).click();
    await part(name).getByRole('button', { name: 'Suggest a new version' }).click();
  }
  for (const name of ['Timeline', 'Pricing']) await part(name).getByRole('button', { name: 'Use this version' }).click();
  for (const name of ['Timeline', 'Pricing']) await expect(sam.getByRole('button', { name: `Rewrite ${name} with Claude` })).toBeVisible();
  await expect(conflict).toHaveCount(0);
  await sam.reload();
  for (const name of ['Timeline', 'Pricing']) await expect(part(name).getByText('Revised version.')).toBeVisible();

  const ada = await as(browser, 'ada');
  await ada.goto(sam.url());
  await edit(ada).click();
  await ada.getByLabel('Introduction text').fill('Changed by Ada.');
  await saveEdit(ada).click();
  await expect(edit(ada)).toBeEnabled();
  await edit(sam).click();
  await sam.getByLabel('Timeline text').fill('We expect 8 weeks.');
  await sam.getByLabel('Pricing text').fill('The price is $9,000.');
  await saveEdit(sam).click();
  await expect(conflict).toHaveCount(1);
  await expect(sam.getByLabel('Timeline text')).toHaveValue('We expect 8 weeks.');
  await expect(sam.getByLabel('Pricing text')).toHaveValue('The price is $9,000.');
});

test('roles: only admins see Team, and a wrong password is explained', async ({ browser, page }) => {
  const sue = await as(browser, 'sue');
  await expect(sue.getByRole('link', { name: 'Team' })).toHaveCount(0);
  const ada = await as(browser, 'ada');
  await goTo(ada, 'Team');
  await expect(ada.getByRole('cell', { name: 'ava@koya.example' })).toBeVisible();
  await shot(ada, '8-team');

  // Someone who leaves loses access at once
  await choose(ada, 'Role for Sue', 'removed');
  await expect(ada.getByText(/is now removed/)).toBeVisible();
  await sue.reload();
  await expect(sue.getByRole('alert').filter({ hasText: 'Your access has been removed' })).toBeVisible();
  await choose(ada, 'Role for Sue', 'salesperson');
  await expect(ada.getByText(/is now salesperson/)).toBeVisible();

  await page.goto('/');
  await expect(page).toHaveURL(/login/);
  await page.getByLabel('Email').fill('sam@koya.example');
  const password = page.getByLabel('Password', { exact: true });
  await password.fill('wrong');
  await expect(password).toHaveAttribute('type', 'password');
  await page.getByRole('button', { name: 'Show password' }).click();
  await expect(password).toHaveAttribute('type', 'text');
  await expect(password).toHaveAttribute('spellcheck', 'false'); // some spelling checkers send what they check to a server
  await expect(password).toHaveValue('wrong');
  await shot(page, '19-password-shown');
  await page.getByRole('button', { name: 'Hide password' }).click();
  await expect(password).toHaveAttribute('type', 'password');
  await page.getByRole('button', { name: 'Show password' }).click();
  await password.press('Enter'); // signs in, and does not press the eye
  await expect(page.getByRole('alert').filter({ hasText: 'do not match' })).toBeVisible();
  await expect(password).toHaveAttribute('type', 'password'); // hidden again once it is sent
  await expect(password).toHaveValue('wrong');
});

test('a session renews itself once, and signing out ends it in every tab', async ({ browser }) => {
  const sam = await as(browser, 'sam');
  const other = await sam.context().newPage();
  await other.goto('/');
  await expect(other.getByRole('heading', { name: 'Proposals', exact: true })).toBeVisible();

  // An access token that has run out is swapped for a new one, by one request only
  let renewals = 0;
  sam.context().on('request', (r) => void (r.method() === 'POST' && r.url().endsWith('/auth/refresh') && renewals++));
  await sam.evaluate(() => {
    const session = JSON.parse(localStorage.getItem('koya-session')!);
    localStorage.setItem('koya-session', JSON.stringify({ ...session, access_token: 'expired', expires_at: 0 }));
  });
  await Promise.all([sam.reload(), other.reload()]);
  await expect(sam.getByRole('heading', { name: 'Proposals', exact: true })).toBeVisible();
  await expect(other.getByRole('heading', { name: 'Proposals', exact: true })).toBeVisible();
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

test('the same proposal is not added twice, by hand or by a lost answer, and a shared client is pointed out', async ({ browser }) => {
  const ada = await as(browser, 'ada'); // not Sue, who loses access for a moment in another test
  await newProposal(ada, 'Harbour Foods', { 'Client email': 'kemi@harbour.example' });

  // Sam types in the call that Ada has already saved. Sam may not open hers, so there is a name to ask and no link
  const sam = await as(browser, 'sam');
  await sam.getByRole('link', { name: 'New proposal' }).click();
  await sam.getByLabel('Client name').fill('Kemi Ade');
  await sam.getByLabel('Company', { exact: true }).fill('Harbour Group');
  await sam.getByLabel('Client email').fill('Kemi@harbour.example');
  await sam.getByLabel('Date of call').fill('2026-12-20');
  await sam.getByLabel('Project scope').fill('A stock app.');
  await sam.getByRole('button', { name: 'Save without writing' }).click();
  await expect(sam.getByText('There is already a proposal for this client and call date: Harbour Foods, by Ada. It is a draft.')).toBeVisible();
  await expect(sam.getByRole('link', { name: /Open/ })).toHaveCount(0);
  await expect(sam.getByLabel('Project scope')).toHaveValue('A stock app.'); // nothing typed is lost
  await shot(sam, '18-repeat');

  // It was another call. The API saves the proposal, but the answer never arrives, so Sam saves again
  await sam.getByLabel('Date of call').fill('2026-12-21');
  let lost = false;
  await sam.route('**/proposals', async (route) => {
    if (lost || route.request().method() !== 'POST') return route.continue();
    lost = true;
    await route.fetch();
    await route.abort();
  });
  await sam.getByRole('button', { name: 'Save without writing' }).click();
  await expect(sam.getByText('The server could not be reached')).toBeVisible();
  await sam.getByRole('button', { name: 'Save without writing' }).click();
  await expect(sam.getByRole('heading', { name: 'Harbour Group', level: 1 })).toBeVisible();

  await expect(sam.getByRole('note')).toContainText('Harbour Foods, by Ada');
  await expect(sam.getByRole('note').getByRole('link')).toHaveCount(0);
  await shot(sam, '13-same-client');
  await goTo(sam, 'Proposals');
  await expect(sam.getByRole('link', { name: 'Harbour Group' })).toHaveCount(1);

  // Sam's own can be opened to compare. A second one for the same call is still possible, when it is meant
  await sam.getByRole('link', { name: 'New proposal' }).click();
  for (const [label, value] of [['Client name', 'Kemi Ade'], ['Company', 'Harbour Group'], ['Client email', 'kemi@harbour.example'], ['Date of call', '2026-12-21']]) await sam.getByLabel(label, { exact: true }).fill(value);
  await sam.getByRole('button', { name: 'Save without writing' }).click();
  await expect(sam.getByRole('button', { name: 'Save it as a separate proposal' })).toBeVisible();
  const again = sam.waitForResponse((r) => r.url().endsWith('/proposals') && r.request().method() === 'POST');
  await sam.getByLabel('Client name').press('Enter'); // checks again, and does not count as asking for a separate one
  expect((await again).status()).toBe(409);
  const separate = sam.getByRole('button', { name: 'Save it as a separate proposal' });
  await sam.getByLabel('Choose a file').setInputFiles({ name: 'call.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.7 fake') });
  await expect(separate).toBeDisabled(); // while the file is read, or what it finds would arrive too late
  await expect(separate).toBeEnabled();
  const [first] = await Promise.all([sam.waitForEvent('popup'), sam.getByRole('link', { name: 'Open it in a new tab' }).click()]);
  await expect(first.getByRole('heading', { name: 'Harbour Group', level: 1 })).toBeVisible();
  await first.close();
  await sam.setViewportSize({ width: 360, height: 740 });
  await fits(sam);
  await shot(sam, '18-repeat-phone');
  await sam.getByRole('button', { name: 'Save it as a separate proposal' }).click();
  await expect(sam.getByRole('heading', { name: 'Harbour Group', level: 1 })).toBeVisible();
  await goTo(sam, 'Proposals');
  await expect(sam.getByRole('link', { name: 'Harbour Group' })).toHaveCount(2);
});

test('the list shows each stage with its count, searching narrows both, and archived ones are kept apart', async ({ browser }) => {
  const ada = await as(browser, 'ada');
  await newProposal(ada, 'Tamarind Logistics');
  await ada.getByRole('link', { name: 'Back to proposals' }).click();
  const link = ada.getByRole('link', { name: 'Tamarind Logistics' });
  const stage = (name: string) => ada.getByRole('group', { name: 'Stage' }).getByRole('button', { name: new RegExp(`^${name} \\d+$`) });
  await expect(link).toBeVisible();

  await stage('Draft').click();
  await expect(stage('Draft')).toHaveAttribute('aria-pressed', 'true');
  await expect(link).toBeVisible();
  await stage('Sent, no answer yet').click();
  await expect(link).toHaveCount(0);

  // The counts say where the matches are, even when the open stage has none
  await ada.getByLabel('Search').fill('tamarind');
  await expect(stage('Sent, no answer yet')).toHaveText('Sent, no answer yet0');
  await expect(stage('Draft')).toHaveText('Draft1');
  await stage('All').click();
  await expect(link).toBeVisible();
  await filters(ada);
  await choose(ada, 'Client', 'Tamarind Logistics');
  await choose(ada, 'Created by', 'Ada');
  await expect(link).toBeVisible();

  await shot(ada, '14-stages');

  // Archived: off the list, only under Archived, and locked
  await expect(stage('Archived')).toHaveText('Archived0');
  const actions = ada.getByRole('button', { name: 'Actions for Tamarind Logistics' });
  await actions.click();
  await ada.getByRole('menuitem', { name: 'Archive' }).click();
  await expect(ada.getByText('Tamarind Logistics is archived. You can find it under Archived.')).toBeVisible();
  await expect(link).toHaveCount(0);
  await expect(stage('All')).toHaveText('All0');
  await expect(stage('Draft')).toHaveText('Draft0');
  await stage('Archived').click();
  await expect(link).toBeVisible();
  await actions.click();
  await expect(ada.getByRole('menuitem')).toHaveText(['View', 'Download PDF', 'Restore']);
  await shot(ada, '25-archived');
  await ada.getByRole('menuitem', { name: 'View' }).click();
  await expect(ada.getByRole('heading', { name: 'Archived' })).toBeVisible();
  await expect(ada.getByRole('button', { name: 'Write the proposal', exact: true })).toHaveCount(0);
  await expect(ada.getByLabel('Project scope')).toBeDisabled();
  await shot(ada, '25-archived-proposal');

  // Restored: a draft again, back on the list
  await ada.getByRole('button', { name: 'Restore' }).click();
  await expect(ada.getByRole('button', { name: 'Write the proposal', exact: true })).toBeEnabled();
  await ada.getByRole('link', { name: 'Back to proposals' }).click();
  await expect(link).toBeVisible();
});

test('a PDF fills in the call details, chosen or dropped, without touching what was typed', async ({ browser }, info) => {
  const sam = await as(browser, 'sam');
  await sam.getByRole('link', { name: 'New proposal' }).click();
  const choosePdf = (name: string, buffer = Buffer.from('%PDF-1.7 fake')) =>
    sam.getByLabel('Choose a file').setInputFiles({ name, mimeType: 'application/pdf', buffer });

  await choosePdf('huge.pdf', Buffer.alloc(4 * 1024 * 1024 + 1));
  await expect(sam.getByText(/huge.pdf is too large/)).toBeVisible();
  await choosePdf('broken.pdf', Buffer.from('MZ'));
  await expect(sam.getByText('broken.pdf is not a valid PDF.')).toBeVisible();
  await choosePdf('menu.pdf');
  await expect(sam.getByText(/Nothing about the client/)).toBeVisible();
  await expect(sam.getByLabel('Project scope')).toHaveValue('');

  await sam.getByLabel('Project scope').fill('My own words.');
  const file = (name: string) => {
    writeFileSync(info.outputPath(name), '%PDF-1.7 fake');
    return info.outputPath(name);
  };
  const area = sam.locator('label', { hasText: 'Choose a file' });
  await expect(area).toContainText('or drag it here');
  // Let go beside the area, the browser would open the file. The small test browser never does, so ask whether it was told not to
  await sam.evaluate(() => addEventListener('drop', (e) => { document.body.dataset.drop = e.defaultPrevented ? 'stopped' : 'allowed'; }));
  const body = sam.locator('body');
  for (const missed of [sam.getByRole('heading', { name: 'Fill in from notes or a file' }), sam.getByLabel('Project scope')]) {
    await drag(file('call.pdf'), missed);
    await expect(body).toHaveAttribute('data-drop', 'stopped');
    await body.evaluate((el) => delete el.dataset.drop);
  }
  await expect(sam.getByLabel('Project scope')).toHaveValue('My own words.');
  await drag(file('call.docx'), area);
  await expect(body).toHaveAttribute('data-drop', 'allowed');
  await expect(sam.getByText('Attach a PDF, TXT or MD file')).toBeVisible();
  expect(sam.context().pages()).toHaveLength(1);
  await drag(file('call.pdf'), area, false);
  await expect(area).toHaveCSS('border-color', 'rgb(11, 93, 78)'); // it shows where the file will go
  await shot(sam, '20-drag');
  await drag(file('call.pdf'), area);
  await expect(sam.getByRole('button', { name: 'Save without writing' })).toBeDisabled(); // or the answer would arrive too late
  await drag(file('second.pdf'), sam.locator('label', { hasText: 'Reading…' })); // busy, so nothing happens
  await expect(sam.getByLabel('What the client needs')).toHaveValue('New staff wait three weeks for access.');
  await expect(sam.getByLabel('Pricing')).toHaveValue('$12,000');
  await expect(sam.getByLabel('Project scope')).toHaveValue('My own words.');
  await expect(sam.getByText('Kept what you wrote in: Project scope.')).toBeVisible();
  await expect(sam.getByText('Not in the file: Client email, Timeline.')).toBeVisible();
  await expect(sam.getByText('Attached when you save: call.pdf')).toBeVisible(); // and not the ones that were no use
  for (const [label, value] of [['Client name', 'Amara Obi'], ['Company', 'Lumen Health'], ['Client email', ''], ['Date of call', '2026-12-18'], ['Salesperson', 'Sam']]) {
    await expect(sam.getByLabel(label, { exact: true })).toHaveValue(value);
  }
  await shot(sam, '16-from-pdf');

  // A file about another client is not mixed in
  const answer = (ok: boolean) => sam.waitForEvent('dialog').then(async (d) => { const said = d.message(); await (ok ? d.accept() : d.dismiss()); return said; });
  let asked = answer(false);
  await choosePdf('freight.pdf');
  expect(await asked).toContain('freight.pdf is about Harbour Freight Ltd, but this form is for Lumen Health.');
  await expect(sam.getByText('freight.pdf was not used, because it is about Harbour Freight Ltd.')).toBeVisible();
  await expect(sam.getByText('Attached when you save: call.pdf', { exact: true })).toBeVisible();
  await expect(sam.getByLabel('Client email')).toHaveValue('');
  await expect(sam.getByLabel('Project scope')).toHaveValue('My own words.');

  await sam.getByLabel('Client name').fill('Bola Ade');
  await sam.getByLabel('Company', { exact: true }).fill('LUMEN'); // a shorter name for the same company, so files about it still fit
  await sam.getByLabel('Client email').fill('bola@swift.example');
  await sam.getByLabel('Date of call').fill('2026-12-20');
  await sam.getByRole('button', { name: 'Save without writing' }).click();
  await expect(sam.getByRole('heading', { name: 'LUMEN', level: 1 })).toBeVisible();
  const attached = sam.getByRole('button', { name: /^Download .*\.pdf$/ });
  await expect(attached).toHaveText(['call.pdf']);
  const [saved] = await Promise.all([sam.waitForEvent('download'), attached.click()]);
  expect(saved.suggestedFilename()).toBe('call.pdf');
  expect(readFileSync(await saved.path(), 'utf8')).toBe('%PDF-1.7 fake');
  await drag(file('brief.pdf'), sam.locator('label', { hasText: 'Attach a file' }));
  await expect(sam.getByRole('button', { name: 'Remove brief.pdf' })).toBeVisible();

  // Filled in from here as well. One that is attached already is not attached twice
  for (const name of ['call.pdf', 'later.pdf']) {
    await choosePdf(name);
    await expect(sam.getByText(new RegExp(`Attached when you save: .*${name}`))).toBeVisible();
  }
  await shot(sam, '26-attached');
  await sam.getByRole('button', { name: 'Save without writing' }).click();
  await expect(attached).toHaveText(['call.pdf', 'brief.pdf', 'later.pdf']);

  // The proposal is saved even when its file is not, and says so
  await sam.route('**/materials', (route) => route.abort());
  await choosePdf('lost.pdf');
  await expect(sam.getByText('Attached when you save: lost.pdf')).toBeVisible();
  await sam.getByRole('button', { name: 'Save without writing' }).click();
  await expect(sam.getByText('The details are saved, but lost.pdf is not attached.')).toBeVisible();
  await goTo(sam, 'Proposals');
  await sam.getByRole('link', { name: 'New proposal' }).click();
  await sam.getByLabel('Timeline').fill('Not theirs.');
  await choosePdf('call.pdf');
  await expect(sam.getByText('Attached when you save: call.pdf')).toBeVisible();
  // The wrong file came first. Starting again leaves nothing of that client behind, not even the file
  asked = answer(true);
  await choosePdf('freight.pdf');
  expect(await asked).toContain('Everything in the form is replaced.');
  await expect(sam.getByText('Attached when you save: freight.pdf', { exact: true })).toBeVisible();
  for (const [label, value] of [['Client name', 'Chidi Eze'], ['Company', 'Harbour Freight Ltd'], ['Client email', 'chidi@freight.example'], ['Salesperson', 'Sam']]) {
    await expect(sam.getByLabel(label, { exact: true })).toHaveValue(value);
  }
  await expect(sam.getByLabel('Timeline')).toHaveValue('');
  asked = answer(true);
  await sam.getByRole('button', { name: 'Save without writing' }).click();
  expect(await asked).toContain('The proposal is saved, but freight.pdf is not attached.');
  await expect(sam.getByRole('heading', { name: 'Harbour Freight Ltd', level: 1 })).toBeVisible();
  await sam.unroute('**/materials');
  await goTo(sam, 'Proposals');
  await sam.getByRole('link', { name: 'LUMEN', exact: true }).click();
  await expect(sam.getByLabel('What the client needs')).toHaveValue('New staff wait three weeks for access.');
  await expect(sam.getByLabel('Project scope')).toHaveValue('My own words.');
});

test('notes typed as plain text fill in the call details and are attached', async ({ browser }) => {
  const sam = await as(browser, 'sue'); // Sam’s ten sign-ins are used up by the other tests
  await sam.getByRole('link', { name: 'New proposal' }).click();
  const notes = sam.getByLabel('Your notes');
  const fill = sam.getByRole('button', { name: 'Fill in from these notes' });
  const answer = (ok: boolean) => sam.waitForEvent('dialog').then(async (d) => { const said = d.message(); await (ok ? d.accept() : d.dismiss()); return said; });
  const chooseFile = (name: string) => sam.getByLabel('Choose a file').setInputFiles({ name, mimeType: 'text/plain', buffer: Buffer.from('From the call.') });
  const clear = () => expect(async () => {
    const [last, save] = [(await sam.getByText(/^Not in your notes/).boundingBox())!, (await sam.getByRole('button', { name: 'Save and write the proposal' }).boundingBox())!];
    expect(last.y + last.height).toBeLessThan(save.y - 12); // the edge of the bar they are in
  }).toPass({ timeout: 5000 });
  await expect(fill).toBeDisabled();
  await notes.fill('  ');
  await expect(fill).toBeDisabled();

  await sam.getByLabel('Project scope').fill('My own words.');
  await notes.fill('Spoke to Amara at Lumen.\nNew staff wait 3 weeks for access.');
  await fill.click();
  await expect(sam.getByText(/^Filled in from your notes: Client name, Company/)).toBeVisible();
  await expect(sam.getByText('Kept what you wrote in: Project scope.')).toBeVisible();
  await expect(sam.getByText('Not in your notes: Client email, Timeline.')).toBeVisible();
  await expect(sam.getByLabel('Project scope')).toHaveValue('My own words.');
  await clear();
  await shot(sam, '50-notes');

  // Notes about another client are not mixed in, and it says that they are still there
  await notes.fill('The freight people want a tracker.');
  let asked = answer(false);
  await fill.click();
  expect(await asked).toContain('Your notes are about Harbour Freight Ltd, but this form is for Lumen Health.');
  await expect(sam.getByText(/Nothing was filled in. Clear the notes if they do not belong here/)).toBeVisible();
  await expect(sam.getByLabel('Company', { exact: true })).toHaveValue('Lumen Health');

  // What is attached is what the notes say when it is saved, next to a file
  await notes.fill('Spoke to Amara at Lumen.\nStart in March – not before. ₦4m');
  await chooseFile('brief.txt');
  await expect(sam.getByText('Attached when you save: brief.txt', { exact: true })).toBeVisible();
  await sam.getByLabel('Company', { exact: true }).fill('Lumen Notes');
  await sam.getByLabel('Client email').fill('amara@notes.example');
  await sam.getByRole('button', { name: 'Save and write the proposal' }).click();
  await expect(sam.getByRole('heading', { name: 'Lumen Notes', level: 1 })).toBeVisible();
  await expect(edit(sam)).toBeEnabled(); // written from them
  const attached = sam.getByRole('button', { name: /^Download .*\.txt$/ });
  await expect(attached).toHaveText(['Call notes.txt', 'brief.txt']);
  const [saved] = await Promise.all([sam.waitForEvent('download'), attached.first().click()]);
  expect(readFileSync(await saved.path(), 'utf8')).toBe('Spoke to Amara at Lumen.\nStart in March – not before. ₦4m');
  await sam.getByRole('button', { name: 'Call details' }).click();
  await expect(sam.getByLabel('Choose a file')).toBeAttached();
  await expect(notes).toHaveCount(0); // here they go under the supporting material

  // A file about another client starts the form again, and takes the notes about the first one with it
  await goTo(sam, 'Proposals');
  await sam.getByRole('link', { name: 'New proposal' }).click();
  await notes.fill('Amara wants a portal.');
  await sam.getByLabel('Company', { exact: true }).fill('Lumen');
  asked = answer(true);
  await chooseFile('freight.txt');
  expect(await asked).toContain('Everything in the form is replaced, and your notes are removed.');
  await expect(sam.getByLabel('Company', { exact: true })).toHaveValue('Harbour Freight Ltd');
  await expect(notes).toHaveValue('');
  // And the other way round
  await sam.getByLabel('Company', { exact: true }).fill('Lumen');
  await notes.fill('The freight people want a tracker.');
  asked = answer(true);
  await fill.click();
  expect(await asked).toContain('Everything else in the form is replaced.');
  await expect(sam.getByText(/^Filled in from your notes/)).toBeVisible();
  await expect(sam.getByText(/^Attached when you save/)).toHaveCount(0);
  await expect(notes).toHaveValue('The freight people want a tracker.');

  // When they cannot be attached, the only copy of what was typed is not lost
  await sam.route('**/materials', (route) => route.abort());
  await sam.getByLabel('Company', { exact: true }).fill('Lost Notes');
  await sam.getByLabel('Client email').fill('chidi@lost.example');
  const copy = sam.waitForEvent('download');
  asked = answer(true);
  await sam.getByRole('button', { name: 'Save without writing' }).click();
  expect(await asked).toContain('Your notes were downloaded to this computer instead.');
  expect(readFileSync(await (await copy).path(), 'utf8')).toBe('The freight people want a tracker.');
  await expect(sam.getByRole('heading', { name: 'Lost Notes', level: 1 })).toBeVisible();

  // On a phone as well, what came of it is in view and not behind the save buttons
  await sam.unroute('**/materials');
  await sam.setViewportSize({ width: 360, height: 740 });
  await goTo(sam, 'Proposals');
  await sam.getByRole('link', { name: 'New proposal' }).click();
  await notes.fill('Spoke to Amara at Lumen.\nNew staff wait 3 weeks for access.');
  await fill.click();
  await clear();
  await shot(sam, '51-notes-phone');
});

test('going back from a new proposal asks first when something is typed', async ({ browser }) => {
  const sam = await as(browser, 'sam');
  await sam.getByRole('link', { name: 'New proposal' }).click();
  await sam.getByRole('link', { name: 'Back to proposals' }).click(); // nothing typed, so no question
  await expect(sam.getByRole('heading', { name: 'Proposals', exact: true })).toBeVisible();

  await sam.getByRole('link', { name: 'New proposal' }).click();
  await sam.getByLabel('Client name').fill('Amara Obi');
  sam.once('dialog', (d) => d.dismiss());
  await sam.getByRole('link', { name: 'Back to proposals' }).click();
  await expect(sam.getByLabel('Client name')).toHaveValue('Amara Obi');
  sam.once('dialog', (d) => d.accept());
  await sam.getByRole('link', { name: 'Back to proposals' }).click();
  await expect(sam.getByRole('heading', { name: 'Proposals', exact: true })).toBeVisible();
});

test('an admin adds someone with the role they picked', async ({ browser }) => {
  const ada = await as(browser, 'ada');
  await goTo(ada, 'Team');
  await ada.getByLabel('Name', { exact: true }).fill('Tola Ade');
  await ada.getByLabel('Email').fill('tola@koya.example');
  await ada.getByLabel('First password').fill('a long password');
  await choose(ada, 'Role', 'approver');
  await ada.getByRole('button', { name: 'Add to team' }).click();
  await expect(ada.getByText(/Tola Ade added/)).toBeVisible();
  await expect(ada.getByLabel('Role for Tola Ade')).toHaveText('Approver');
  // Empty again, role included, so the next person does not become an approver by accident
  await expect(ada.getByLabel('Name', { exact: true })).toHaveValue('');
  await expect(ada.getByLabel('Role', { exact: true })).toHaveText('Salesperson');

  // The new person picks a password that Ada does not know, and stays signed in
  const tola = await (await browser.newContext()).newPage();
  await signIn(tola, 'tola', 'a long password');
  await tola.getByRole('link', { name: 'Your account' }).click();
  const change = async (current: string, next: string, again = next) => {
    for (const [label, value] of [['Current password', current], ['New password', next], ['New password again', again]]) await tola.getByLabel(label, { exact: true }).fill(value);
    await tola.getByRole('button', { name: 'Change password' }).click();
  };
  await change('a long password', 'only tola knows', 'only tola knwos');
  await expect(tola.getByText('The two new passwords are not the same.')).toBeVisible();
  await change('a wrong password', 'only tola knows');
  await expect(tola.getByText('Your current password is not right.')).toBeVisible();
  await change('a long password', 'only tola knows');
  await expect(tola.getByText('Your password is changed.')).toBeVisible();
  await expect(tola.getByLabel('Current password')).toHaveValue('');
  await shot(tola, '28-account');
  await goTo(tola, 'Proposals');
  await expect(tola.getByRole('heading', { name: 'Proposals', exact: true })).toBeVisible();

  // Forgotten, so Ada sets a new one
  await ada.getByRole('button', { name: 'Reset password for Tola Ade' }).click();
  await ada.getByRole('dialog').getByLabel('New password').fill('another password');
  await shot(ada, '29-reset');
  await ada.getByRole('dialog').getByRole('button', { name: 'Set password' }).click();
  await expect(ada.getByText(/Tola Ade has a new password/)).toBeVisible();
  await expect(ada.getByRole('button', { name: 'Reset password for Ada' })).toHaveCount(0);
  await tola.getByRole('button', { name: 'Sign out' }).click();
  await signIn(tola, 'tola', 'another password');
});

test('light, dark or the same as the computer, and the client always sees white paper', async ({ page }) => {
  const dark = () => page.evaluate(() => document.documentElement.classList.contains('dark') && getComputedStyle(document.documentElement).colorScheme === 'dark');
  const problems: string[] = [];
  page.on('console', (m) => m.type() === 'error' && /hydrat|React error #4/i.test(m.text()) && problems.push(m.text()));
  await page.emulateMedia({ colorScheme: 'dark' });
  await signIn(page, 'ava');
  expect(await dark()).toBe(true); // nothing chosen yet, so it follows the computer
  await page.emulateMedia({ colorScheme: 'light' });
  await expect.poll(dark).toBe(false);

  await page.getByLabel('Theme').click();
  const [button, menu] = [await page.getByLabel('Theme').boundingBox(), await page.getByRole('listbox').boundingBox()];
  expect(button!.y - menu!.y - menu!.height).toBeLessThan(12); // it opens right above its button, which is at the bottom
  await page.getByRole('option', { name: 'Dark' }).click();
  expect(await dark()).toBe(true);
  await page.reload({ waitUntil: 'commit' });
  await page.waitForFunction(() => document.body);
  expect(await dark()).toBe(true); // before the page has drawn, so it never flashes white
  await expect(page.getByRole('heading', { name: 'Proposals', exact: true })).toBeVisible();
  await page.goto('/p/not-a-real-link');
  expect(await dark()).toBe(false);

  await page.goto('/');
  await choose(page, 'Theme', 'Light');
  await page.emulateMedia({ colorScheme: 'dark' });
  expect(await dark()).toBe(false);
  await choose(page, 'Theme', 'Same as computer');
  expect(await dark()).toBe(true);
  expect(problems).toEqual([]);
});

test('pages show the shape of what is coming while they load, not the word', async ({ browser }) => {
  const page = await as(browser, 'ada');
  await newProposal(page, 'Kestrel Logistics');
  const proposal = page.url();
  const shapes = page.locator('[data-slot=skeleton]');

  /** Opens a page with one answer held back, looks at it, then lets the answer through. */
  async function slow(url: string, answer: string, name: string, look: () => Promise<unknown> = async () => {}) {
    let release = () => {};
    const held = new Promise<void>((go) => { release = go; });
    await page.route(answer, async (route) => {
      if (route.request().resourceType() !== 'document') await held; // the proposal and its page end the same way
      await route.continue();
    });
    await page.goto(url);
    await expect(shapes.first()).toBeVisible();
    await expect(page.getByRole('link', { name: /^Koya/ })).toBeVisible(); // the menu does not wait
    // Screen readers are told; nobody else sees the word
    await expect(page.getByText(/loading/i)).toHaveCount(1);
    await expect(page.getByText(/loading/i)).toHaveCSS('width', '1px');
    await expect(page.getByRole('status').filter({ hasText: 'Loading' })).toHaveCount(1);
    await look();
    await shot(page, `16-${name}`);
    await page.setViewportSize({ width: 360, height: 740 });
    await fits(page);
    await shot(page, `16-${name}-phone`);
    await page.setViewportSize({ width: 1280, height: 720 });
    release();
    await expect(shapes).toHaveCount(0);
    await expect(page.getByText(/loading/i)).toHaveCount(0);
    await page.unroute(answer);
  }
  const all = page.getByRole('group', { name: 'Stage' }).getByRole('button', { name: /All/ });
  await slow('/', '**/me', 'signing-in');
  await slow('/', '**/proposals', 'list', async () => {
    await expect(all.locator(shapes)).toBeVisible();
    await expect(shapes.first()).toHaveCSS('animation-iteration-count', 'infinite');
    // Someone who asked their computer for less movement gets still shapes, not flickering ones
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expect(shapes.first()).toHaveCSS('animation-iteration-count', '1');
    await page.emulateMedia({ reducedMotion: null });
  });
  await expect(all).toHaveText(/^All\d+$/);
  await slow(proposal, '**/me', 'proposal-signing-in');
  await slow(proposal, '**/proposals/*-*', 'proposal');
  await expect(page.getByRole('heading', { name: 'Kestrel Logistics' })).toBeVisible();
  await slow('/team', '**/users', 'team', () => expect(page.getByRole('region', { name: 'People' }).locator(shapes).first()).toBeVisible());

  // A load that failed is over, so nothing keeps pulsing under the message
  for (const [url, answer] of [['/', '**/proposals'], [proposal, '**/proposals/*-*'], ['/team', '**/users']]) {
    await page.route(answer, (route) => (route.request().resourceType() === 'document' ? route.continue() : route.abort()));
    await page.goto(url);
    await expect(page.getByText('The server could not be reached.')).toBeVisible();
    await expect(shapes).toHaveCount(0);
    await page.unroute(answer);
  }
});

test('required fields have a red asterisk, and no others do', async ({ page }) => {
  const marked = () => page.locator('label > span:first-child').evaluateAll((spans) => spans
    .map((el) => ({ text: el.textContent, after: getComputedStyle(el, '::after') }))
    .filter(({ after }) => after.content.includes('*') && after.color === 'rgb(163, 39, 27)')
    .map(({ text }) => text));
  await page.goto('/login');
  await expect(page.getByLabel('Email')).toBeVisible();
  expect(await marked()).toEqual(['Email', 'Password']);
  const icons = await page.locator('link[rel=icon]').evaluateAll((links) => links.map((l) => (l as HTMLLinkElement).href));
  expect(icons).toHaveLength(2); // one for every browser, and a sharp one for those that take it
  for (const icon of icons) expect((await page.request.get(icon)).headers()['content-type']).toMatch(/^image\//);
  await signIn(page, 'ada');
  await page.getByRole('link', { name: 'New proposal' }).click();
  await expect(page.getByLabel('Client name')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save and write the proposal' })).toBeInViewport({ ratio: 1 }); // without scrolling to the end of the form
  expect(await marked()).toEqual(['Client name', 'Company', 'Client email', 'Date of call', 'Salesperson']);
  await shot(page, '17-required');
  await goTo(page, 'Team');
  await expect(page.getByLabel('First password')).toBeVisible();
  expect(await marked()).toEqual(['Name', 'Email', 'First password']);
});

test('every screen fits a small phone', async ({ browser }) => {
  const ada = await (await browser.newContext({ viewport: { width: 360, height: 740 } })).newPage();
  await ada.goto('/login');
  await fits(ada);
  await shot(ada, 'phone-1-login');
  await signIn(ada, 'ada');
  await goTo(ada, 'Team');
  await expect(ada.getByLabel('Role for Ava')).toBeInViewport({ ratio: 1 }); // the table would scroll sideways and cut it off
  await fits(ada);
  await shot(ada, 'phone-2-team');
  // The menu slides in, keeps the keyboard inside it, and is gone once it has been used
  const menu = ada.getByRole('dialog', { name: 'Menu' });
  await ada.getByRole('button', { name: 'Menu', exact: true }).click();
  await expect(menu).toBeInViewport({ ratio: 1 });
  for (const label of ['Proposals', /^Notifications/, 'Reports', 'Claude usage', 'Problems', 'Team', /Your account/]) await expect(menu.getByRole('link', { name: label, exact: true })).toBeVisible();
  for (let i = 0; i < 14; i++) await ada.keyboard.press('Tab');
  expect(await menu.evaluate((el) => el.contains(document.activeElement))).toBe(true);
  await ada.waitForTimeout(300);
  await fits(ada);
  if (process.env.SHOTS) await ada.screenshot({ path: `${process.env.SHOTS}/phone-8-menu.png` });
  await ada.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await expect(ada.getByRole('button', { name: 'Menu', exact: true })).toBeFocused();
  await ada.getByRole('button', { name: 'Menu', exact: true }).click();
  await menu.getByRole('link', { name: 'Your account' }).click();
  await expect(menu).toHaveCount(0);
  await expect(ada.getByLabel('Current password')).toBeVisible();
  await fits(ada);
  await shot(ada, 'phone-7-account');
  await goTo(ada, 'Proposals');
  await ada.getByRole('link', { name: 'New proposal' }).click();
  await expect(ada.getByRole('heading', { name: 'New proposal' })).toBeVisible();
  await fits(ada);
  await shot(ada, 'phone-3-new');
  await ada.getByRole('link', { name: 'Back to proposals' }).click();

  await newProposal(ada, 'Adebayo-Williamson International Logistics', { Timeline: '6 weeks', Pricing: '$8,000' });
  await fits(ada);
  await ada.getByRole('button', { name: 'Write the proposal', exact: true }).click();
  await edit(ada).click();
  await expect(ada.getByLabel('Pricing text')).toBeVisible();
  await fits(ada);
  await ada.getByRole('button', { name: 'Cancel' }).click();
  await shot(ada, 'phone-4-draft');
  await ada.getByRole('button', { name: 'Submit for approval' }).click();
  await ada.getByRole('button', { name: 'Request changes' }).click();
  await expect(ada.getByRole('dialog').getByRole('button', { name: 'Request changes' })).toBeInViewport({ ratio: 1 });
  await ada.getByRole('button', { name: 'Cancel' }).click();
  await ada.getByRole('button', { name: 'Approve and send' }).click();
  await expect(ada.getByRole('dialog').getByText('amara@adebayo.example')).toBeInViewport({ ratio: 1 });
  await expect(ada.getByRole('dialog').getByRole('button', { name: 'Approve and send' })).toBeInViewport({ ratio: 1 });
  await fits(ada);
  if (process.env.SHOTS) await ada.screenshot({ path: `${process.env.SHOTS}/phone-5-approve.png` });
  await ada.getByRole('button', { name: 'Cancel' }).click();
  await goTo(ada, 'Proposals');
  await expect(ada.getByRole('link', { name: 'Adebayo-Williamson' })).toBeVisible();
  await fits(ada);
  await shot(ada, 'phone-6-list');
});

test('the list is filtered by client, by who created it and by date', async ({ browser }) => {
  const row = (id: number, company_name: string, owner_name: string, created_at: string, date_of_call: string | null, status = 'draft') => ({
    id: `00000000-0000-4000-8000-00000000000${id}`, company_name, client_name: 'Amara Obi', salesperson_name: 'Sam',
    owner_id: owner_name, owner_name, status, has_error: false, created_at, date_of_call, updated_at: '2026-12-28T09:00:00Z',
  });
  const page = await (await browser.newContext({ timezoneId: 'America/New_York' })).newPage();
  await page.route('**/proposals', (route) => route.fulfill({
    headers: { 'Access-Control-Allow-Origin': '*' },
    json: [
      row(1, 'Lumen Health', 'Sam', '2026-12-22T03:30:00Z', '2026-12-18'), // still the 21st in New York
      row(2, 'lumen health ', 'Sue', '2026-12-10T09:00:00Z', '2026-12-09'), // the same client, typed differently
      row(3, 'Ọ̀ṣun Foods', 'Sue', '2026-11-02T09:00:00Z', null, 'pending_approval'),
    ],
  }));
  // The page's data is asked for while the app finds out who this is. If it waited for that, this would never answer
  let asked = 0;
  page.on('request', (r) => r.method() === 'GET' && r.url().endsWith(':4000/proposals') && asked++);
  const first = page.waitForRequest('http://localhost:4000/proposals');
  await page.route('**/me', async (route) => {
    await first;
    await route.continue();
  });
  await signIn(page, 'ada');
  const rows = page.locator('tbody tr');
  await expect(rows).toHaveCount(3);
  expect(asked).toBe(1);
  await expect(rows.nth(1)).toContainText('Created by Sue'); // Sam is only the name on the document
  await expect(page.getByRole('columnheader', { name: 'Date of call' })).toBeVisible();
  await expect(rows.nth(0).getByRole('cell', { name: '18 Dec 2026', exact: true })).toBeVisible(); // the day of the call, wherever the reader is
  await expect(rows.nth(2).getByRole('cell', { name: '–', exact: true })).toBeVisible(); // an older one

  await expect(page.getByRole('navigation', { name: 'Pages' })).toHaveCount(0); // they fit on one

  // What can be done with each depends on its stage and on who is looking
  const actions = (n: number) => rows.nth(n).getByRole('button', { name: /^Actions for/ });
  await actions(0).click();
  await expect(page.getByRole('menuitem')).toHaveText(['Edit', 'Download PDF', 'Archive']);
  await expect(page.getByRole('menuitem', { name: 'Edit' })).toHaveAttribute('href', '/proposals/00000000-0000-4000-8000-000000000001');
  await shot(page, '23-actions');
  await page.keyboard.press('Escape');
  await actions(2).click();
  await expect(page.getByRole('menuitem', { name: 'Review' })).toHaveAttribute('href', '/proposals/00000000-0000-4000-8000-000000000003');
  let answer = () => {};
  let reply: object = { status: 409, json: { message: 'Generate the proposal first.' } };
  await page.route('**/proposals/*/pdf', async (route) => {
    await new Promise<void>((go) => (answer = go));
    await route.fulfill({ headers: { 'Access-Control-Allow-Origin': '*' }, ...reply });
  });
  await page.getByRole('menuitem', { name: 'Download PDF' }).click();
  await expect(rows.nth(2).getByText('Preparing the PDF…')).toBeVisible();
  answer();
  await expect(rows.nth(2).getByRole('alert')).toHaveText('Generate the proposal first.'); // where they are looking, not at the top of the page
  reply = { contentType: 'application/pdf', body: '%PDF-1.7' };
  await actions(2).click();
  await page.getByRole('menuitem', { name: 'Download PDF' }).click();
  await expect(rows.nth(2).getByText('Preparing the PDF…')).toBeVisible();
  const [file] = await Promise.all([page.waitForEvent('download'), answer()]);
  expect(file.suggestedFilename()).toBe('Ọ̀ṣun Foods proposal.pdf');
  await expect(rows.nth(2).getByRole('alert')).toHaveCount(0);
  await expect(rows.nth(2).getByText('Preparing the PDF…')).toHaveCount(0);

  await expect(page.getByLabel('Created from')).toBeHidden(); // folded until asked for
  await filters(page);
  await page.getByLabel('Client', { exact: true }).click();
  await expect(page.getByRole('option')).toHaveCount(3); // all clients, Ọ̀ṣun Foods and one Lumen Health
  await expect(page.getByPlaceholder('Search clients')).toBeFocused();
  await page.keyboard.type('nobody');
  await expect(page.getByText('No match.')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(rows).toHaveCount(3);
  await page.getByLabel('Client', { exact: true }).click();
  await page.keyboard.type('osun'); // found without the accents
  await expect(page.getByRole('option')).toHaveText(['Ọ̀ṣun Foods']);
  await page.keyboard.press('Enter');
  await expect(rows).toHaveCount(1);
  await expect(page.getByLabel('Client', { exact: true })).toHaveText('Ọ̀ṣun Foods');
  await choose(page, 'Client', /lumen/i);
  await expect(rows).toHaveCount(2);
  await page.getByLabel('Created by', { exact: true }).click();
  await page.getByPlaceholder('Search people').fill('SU');
  await shot(page, '22-search-select');
  await page.getByRole('option', { name: 'Sue' }).click();
  await expect(rows).toHaveCount(1);
  await expect(page.getByRole('group', { name: 'Stage' }).getByRole('button', { name: /Draft/ })).toHaveText('Draft1');
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await expect(rows).toHaveCount(3);

  // Both days count, as the person looking at the list sees them
  await page.getByLabel('Created from').fill('2026-12-21');
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText('21 Dec 2026');
  await page.getByLabel('Created from').fill('2026-11-02');
  await page.getByLabel('Created to').fill('2026-12-20');
  await expect(rows).toHaveCount(2);
  await page.getByLabel('Created from').fill('2026-11-03');
  await page.getByLabel('Created to').fill('2026-12-09');
  await expect(page.getByText('No proposals match this.')).toBeVisible();
  await page.getByRole('button', { name: 'Show all proposals' }).click();
  await expect(rows).toHaveCount(3);
  await expect(page.getByLabel('Created from')).toHaveValue('');

  await choose(page, 'Created by', 'Sue');
  await shot(page, '15-filters');
  await page.setViewportSize({ width: 1024, height: 720 });
  await fits(page);
  await shot(page, '15-filters-1024');
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await filters(page);

  // On a tablet the cards go side by side
  await page.setViewportSize({ width: 768, height: 1024 });
  const [one, two] = [(await rows.nth(0).boundingBox())!, (await rows.nth(1).boundingBox())!];
  expect(two.y).toBe(one.y);
  expect(two.x).toBeGreaterThan(one.x + one.width);
  await fits(page);
  await shot(page, '15-list-tablet');

  // On a phone every stage is in view without scrolling sideways, and the empty ones are left out
  await page.setViewportSize({ width: 360, height: 740 });
  for (const button of await page.getByRole('group', { name: 'Stage' }).getByRole('button').all()) await expect(button).toBeInViewport({ ratio: 1 });
  await expect(page.getByLabel('Created from')).toBeHidden();
  // Each proposal is a card of its own, with everything the table shows
  await expect(page.getByRole('columnheader')).toHaveCount(0);
  for (const label of ['Salesperson', 'Date of call', 'Created', 'Last change']) await expect(rows.nth(0).getByText(label, { exact: true })).toBeVisible();
  for (const value of ['18 Dec 2026', '21 Dec 2026']) await expect(rows.nth(0).getByText(value)).toBeVisible();
  const card = async (n: number) => (await rows.nth(n).boundingBox())!;
  expect((await card(1)).y).toBeGreaterThan((await card(0)).y + (await card(0)).height + 8);
  expect((await actions(0).boundingBox())!.height).toBeGreaterThanOrEqual(40); // easy to hit with a thumb
  await actions(0).click();
  await expect(page.getByRole('menuitem', { name: 'Download PDF' })).toBeInViewport({ ratio: 1 });
  await shot(page, '23-actions-phone');
  await page.keyboard.press('Escape');
  await fits(page);
  await shot(page, '15-list-phone');
  await page.getByRole('button', { name: 'Filters' }).click();
  await page.getByLabel('Client', { exact: true }).click();
  await expect(page.getByPlaceholder('Search clients')).toBeInViewport({ ratio: 1 });
  await fits(page);
  await shot(page, '22-search-select-phone');
  await page.keyboard.press('Escape');
  await page.getByLabel('Created from').fill('2026-12-01');
  await expect(rows).toHaveCount(2);
  await expect(page.getByRole('button', { name: 'Filters, 1 on' })).toBeVisible();
  await fits(page);
  await shot(page, '15-filters-phone');

  // Ten to a page. A new filter starts again at the first one
  await page.unroute('**/proposals');
  await page.route('**/proposals', (route) => route.fulfill({
    headers: { 'Access-Control-Allow-Origin': '*' },
    json: Array.from({ length: 23 }, (_, n) => ({ ...row(1, `Client ${n + 1}.`, 'Sam', '2026-12-20T09:00:00Z', '2026-12-18'), id: `00000000-0000-4000-8000-0000000001${10 + n}` })),
  }));
  await page.reload();
  const pages = page.getByRole('navigation', { name: 'Pages' });
  await expect(rows).toHaveCount(10);
  await expect(pages).toContainText('1–10 of 23');
  await expect(pages.getByRole('button', { name: 'Previous' })).toBeDisabled();
  await pages.getByRole('button', { name: 'Next' }).click();
  await expect(pages).toContainText('11–20 of 23');
  await expect(rows.nth(0)).toContainText('Client 11.');
  await expect(rows.nth(0).getByRole('link')).toBeInViewport({ ratio: 1 }); // back at the top of the list
  await fits(page);
  await page.setViewportSize({ width: 1280, height: 720 });
  await pages.getByRole('button', { name: 'Next' }).click();
  await expect(rows).toHaveCount(3);
  await expect(pages).toContainText('21–23 of 23');
  await expect(pages.getByRole('button', { name: 'Next' })).toBeDisabled();
  await page.getByLabel('Search').fill('client 1');
  await expect(rows).toHaveCount(10);
  await expect(pages).toContainText('1–10 of 11');
  await shot(page, '24-pages');

  // Archiving the only one on the last page goes back to a page that has some
  await page.route('**/proposals/*/archive', (route) => route.fulfill({
    headers: { 'Access-Control-Allow-Origin': '*' }, json: { archived_at: '2026-12-29T09:00:00Z', updated_at: '2026-12-29T09:00:00Z' },
  }));
  await pages.getByRole('button', { name: 'Next' }).click();
  await expect(rows).toHaveCount(1);
  await actions(0).click();
  await page.getByRole('menuitem', { name: 'Archive' }).click();
  await expect(rows).toHaveCount(10);
});
