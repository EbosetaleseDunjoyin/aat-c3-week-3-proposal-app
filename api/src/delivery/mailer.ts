import { Injectable } from '@nestjs/common';
import nodemailer, { type Transporter } from 'nodemailer';
import { env } from '../config.js';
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
  private readonly transport = nodemailer.createTransport({
    host: 'smtp.gmail.com',
    port: 465,
    secure: true,
    auth: { user: env('GMAIL_USER'), pass: env('GMAIL_APP_PASSWORD') },
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    socketTimeout: 30_000,
  });

  send(email: Email) {
    return sendVia(this.transport, { ...email, from: { name: 'Koya Talent', address: env('GMAIL_USER') } });
  }
}
