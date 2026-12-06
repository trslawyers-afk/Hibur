import nodemailer from "nodemailer";
import { env } from "@/server/env";

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html?: string;
  attachments?: { filename: string; content: string; contentType: string }[];
}

/** Email abstraction. Default: SMTP to Mailpit (local, free). Swap for Resend/SES/etc. later. */
export interface EmailProvider {
  readonly id: string;
  send(msg: EmailMessage): Promise<void>;
}

class SmtpEmailProvider implements EmailProvider {
  readonly id = "smtp";
  private transport = nodemailer.createTransport(env.SMTP_URL);
  async send(msg: EmailMessage) {
    await this.transport.sendMail({ from: env.EMAIL_FROM, ...msg });
  }
}

class ConsoleEmailProvider implements EmailProvider {
  readonly id = "console";
  async send(msg: EmailMessage) {
    console.log(`[email] to=${msg.to} subject=${msg.subject}\n${msg.text}`);
  }
}

let instance: EmailProvider | null = null;
export function email(): EmailProvider {
  instance ??= env.EMAIL_PROVIDER === "smtp" ? new SmtpEmailProvider() : new ConsoleEmailProvider();
  return instance;
}
