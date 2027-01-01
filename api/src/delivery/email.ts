import { env } from '../config.js';

const page = (path: string) => env('WEB_URL').replace(/\/$/, '') + path;

/** The PDF is locked with the password of the link, or whoever gets hold of the email could read it after all. */
const attached = (p: { share_password: string | null }) =>
  `The proposal is also attached as a PDF.${p.share_password ? ' It opens with the same password, typed exactly as you get it, with the capitals and the dash.' : ''}`;

const escaped = (text: string) => text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

/** The same email for programs that show HTML, which is nearly all of them. A paragraph that ends in a link to our own pages gets a button. */
export function asHtml(text: string) {
  const style = 'margin:0 0 16px';
  const body = text.trim().split(/\n{2,}/).map((paragraph) => {
    const at = paragraph.lastIndexOf(page('/'));
    const url = at < 0 ? '' : paragraph.slice(at);
    if (!url || /\s/.test(url)) return `<p style="${style}">${escaped(paragraph).replace(/\n/g, '<br>')}</p>`;
    const label = url.startsWith(page('/p/')) ? 'View the proposal' : 'Open the proposal';
    return `<p style="${style}">${escaped(paragraph.slice(0, at).trim())}</p>
<p style="${style}"><a href="${escaped(url)}" style="display:inline-block;padding:12px 22px;border-radius:8px;background:#0b5d4e;color:#ffffff;font-weight:600;text-decoration:none">${label}</a></p>
<p style="${style};font-size:13px;color:#566070">If the button does not work, open this link: <a href="${escaped(url)}" style="color:#0b5d4e;word-break:break-all">${escaped(url)}</a></p>`;
  });
  return `<!doctype html><html lang="en"><body style="margin:0;padding:24px;background:#ffffff"><div style="max-width:560px;margin:0 auto;font:16px/1.5 Arial,Helvetica,sans-serif;color:#1c2230">
${body.join('\n')}
</div></body></html>`;
}

interface Recipient {
  client_name: string;
  client_email: string;
  company_name: string;
  salesperson_name: string;
  share_token: string;
  share_password: string | null;
  sent_at: string | null;
}

/** The client email (assets/client-email-template.md). */
export function clientEmail(p: Recipient) {
  if (p.sent_at) return updatedEmail(p);
  return {
    to: p.client_email,
    subject: `Proposal for ${p.company_name}`,
    text: `Hi ${p.client_name},

Thanks again for taking the time to speak with us. Based on our conversation, we have put together a customized proposal for your review.

You can view the proposal here: ${page(`/p/${p.share_token}`)}
${p.share_password ? `\nIt opens with a password, which ${p.salesperson_name} will send you separately. On that page you can approve the proposal, ask for a change or reject it.\n` : ''}
${attached(p)}

This document outlines the project scope, timeline, pricing details, and recommended approach.

If you have any questions or would like to make adjustments, feel free to reach out. We are happy to iterate with you.

Looking forward to hearing your thoughts.

Best regards,

${p.salesperson_name}

Koya Talent
`,
  };
}

/** For a version after the first. Those are only made when the client asks for a change or says no. */
const updatedEmail = (p: Recipient) => ({
  to: p.client_email,
  subject: `Updated proposal for ${p.company_name}`,
  text: `Hi ${p.client_name},

We have updated your proposal after your feedback.

You can view it here: ${page(`/p/${p.share_token}`)}

It opens with the same password as before. On that page you can approve the proposal, ask for another change or reject it.

${attached(p)}

If you have any questions, feel free to reach out.

Best regards,

${p.salesperson_name}

Koya Talent
`,
});

/** Tells the salesperson what the client wants changed. */
export function requestEmail(p: { id: string; company_name: string; client_email: string }, by: string, request: string) {
  return {
    replyTo: p.client_email,
    subject: `The client wants a change: ${p.company_name}`,
    text: `Hi,

${by} asked for a change to the proposal for ${p.company_name}:

${request}

To make it, open the proposal and choose "Revise the proposal": ${page(`/proposals/${p.id}`)}

They cannot approve it until the updated version is sent.

Koya proposals
`,
  };
}

/** Tells the salesperson that the client said no, and why if they said. */
export function rejectedEmail(p: { id: string; company_name: string; client_email: string }, by: string, reason: string) {
  return {
    replyTo: p.client_email,
    subject: `Rejected by the client: ${p.company_name}`,
    text: `Hi,

${by} rejected the proposal for ${p.company_name}${reason ? `:\n\n${reason}` : ', without giving a reason.'}

You can leave it there, or choose "Revise the proposal" to make a new offer: ${page(`/proposals/${p.id}`)}

Koya proposals
`,
  };
}

/** Tells the salesperson that the client said yes. */
export function acceptedEmail(p: { id: string; company_name: string; client_email: string }, by: string) {
  return {
    replyTo: p.client_email,
    subject: `Approved by the client: ${p.company_name}`,
    text: `Hi,

${by} approved the proposal for ${p.company_name} on their private page.

See it here: ${page(`/proposals/${p.id}`)}

Koya proposals
`,
  };
}

/** Tells colleagues that a proposal needs one of them. */
export function approvalEmail(p: { id: string; company_name: string; client_name: string }, from: string) {
  return {
    subject: `Waiting for your approval: ${p.company_name}`,
    text: `Hi,

${from} submitted a proposal for ${p.client_name} at ${p.company_name}. It goes to the client once someone approves it.

Read it here: ${page(`/proposals/${p.id}`)}

If a colleague has already dealt with it, there is nothing left to do.

Koya proposals
`,
  };
}
