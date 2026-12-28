import { env } from '../config.js';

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

You can view the proposal here: ${env('WEB_URL').replace(/\/$/, '')}/p/${p.share_token}

This document outlines the project scope, timeline, pricing details, and recommended approach.

If you have any questions or would like to make adjustments, feel free to reach out. We are happy to iterate with you.

Looking forward to hearing your thoughts.

Best regards,

${p.salesperson_name}

Koya Talent
`,
  };
}
