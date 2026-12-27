import { createTransport } from "nodemailer";

export type MailMessage = { to: string; subject: string; text: string };

export type Mailer = { send(message: MailMessage): Promise<void> };

export function createMailer(config: { smtpUrl: string; from: string }): Mailer {
  const transport = createTransport(config.smtpUrl);
  return {
    async send(message) {
      await transport.sendMail({ from: config.from, ...message });
    },
  };
}

export function resetPasswordMessage(to: string, url: string): MailMessage {
  const text = [
    "Someone asked to reset the password of your account.",
    "",
    `Choose a new password: ${url}`,
    "",
    "The link works once and expires in one hour. If you did not ask for it, ignore this email.",
  ].join("\n");
  return { to, subject: "Reset your password", text };
}

export function existingAccountMessage(to: string, signInUrl: string): MailMessage {
  const text = [
    "Someone tried to create an account with this email address, which already has an account.",
    "",
    `Sign in to it: ${signInUrl}`,
    "",
    "If you forgot your password, you can choose a new one from that page. If it was not you, ignore this email.",
  ].join("\n");
  return { to, subject: "You already have an account", text };
}

export function verifyEmailMessage(to: string, url: string): MailMessage {
  const text = [
    "Confirm that this email address is yours to finish creating your account.",
    "",
    `Verify your email address: ${url}`,
    "",
    "If you did not create an account, ignore this email.",
  ].join("\n");
  return { to, subject: "Verify your email address", text };
}
