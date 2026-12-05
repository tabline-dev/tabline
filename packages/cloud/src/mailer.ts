export interface MailMessage {
  readonly to: string;
  readonly subject: string;
  readonly text: string;
}

export interface Mailer {
  readonly send: (message: MailMessage) => Promise<void>;
}

export function signInCodeMessage(to: string, code: string): MailMessage {
  return {
    to,
    subject: 'Код входа в Tracker',
    text: `Код входа в Tracker: ${code}. Он действует 10 минут.`,
  };
}
