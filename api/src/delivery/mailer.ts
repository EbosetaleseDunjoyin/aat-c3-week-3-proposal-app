import { Injectable } from '@nestjs/common';
import nodemailer, { type Transporter } from 'nodemailer';
import { messageOf } from '../errors.js';

export interface Email {
  to: string;
  replyTo: string;
  subject: string;
  text: string;
}

export class MailError extends Error {
  constructor(
    message: string,
    /** True when Gmail may have accepted the message before the failure. */
    readonly maybeSent: boolean,
    options?: ErrorOptions,
  ) {
    super(message, options);
  }
}

export abstract class Mailer {
  abstract send(email: Email): Promise<void>;
}

/**
 * Nodemailer reports a dropped connection the same way before and after the message was handed over.
 * So check the connection and login first: a failure there is certain, and one later is only certain if the server said no.
 */
export async function sendVia(transport: Transporter, message: Email & { from: { name: string; address: string } }) {
  try {
    await transport.verify();
  } catch (error) {
    throw new MailError(messageOf(error), false, { cause: error });
  }
  try {
    await transport.sendMail(message);
  } catch (error) {
    throw new MailError(messageOf(error), !(error as { responseCode?: number }).responseCode, { cause: error });
  }
}

@Injectable()
export class GmailMailer extends Mailer {
  async send(email: Email) {
    const { GMAIL_USER: user, GMAIL_APP_PASSWORD: pass } = process.env;
    if (!user || !pass) throw new MailError('Email is not set up yet. Add GMAIL_USER and GMAIL_APP_PASSWORD to the API settings, then send again.', false);
    const transport = nodemailer.createTransport({
      host: 'smtp.gmail.com',
      port: 465,
      secure: true,
      auth: { user, pass },
      connectionTimeout: 15_000,
      greetingTimeout: 15_000,
      socketTimeout: 30_000,
    });
    await sendVia(transport, { ...email, from: { name: 'Koya Talent', address: user } });
  }
}
