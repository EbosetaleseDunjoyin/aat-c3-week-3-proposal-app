import { env } from '../config.js';

const page = (path: string) => env('WEB_URL').replace(/\/$/, '') + path;

interface Recipient {
  client_name: string;
  client_email: string;
  company_name: string;
  salesperson_name: string;
  share_token: string;
}

/** The client email (assets/client-email-template.md). */
export function clientEmail(p: Recipient) {
  return {
    to: p.client_email,
    subject: `Proposal for ${p.company_name}`,
    text: `Hi ${p.client_name},

Thanks again for taking the time to speak with us. Based on our conversation, we have put together a customized proposal for your review.

You can view the proposal here: ${page(`/p/${p.share_token}`)}

This document outlines the project scope, timeline, pricing details, and recommended approach.

If you have any questions or would like to make adjustments, feel free to reach out. We are happy to iterate with you.

Looking forward to hearing your thoughts.

Best regards,

${p.salesperson_name}

Koya Talent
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
