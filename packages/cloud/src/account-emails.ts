import type { MailMessage } from './mailer.ts';

const russianDate = new Intl.DateTimeFormat('ru-RU', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'Europe/Moscow',
});

export function russianDateOf(time: number): string {
  return russianDate.format(new Date(time)).replace(/\s*г\.$/u, '');
}

export function serviceNameOf(months: number): string {
  return `Tabline Pro, ${String(months)} мес.`;
}

export function paymentReceivedMessage(
  to: string,
  months: number,
  proUntil: number,
  receiptComing: boolean,
): MailMessage {
  const lines = [
    `Оплата получена: ${serviceNameOf(months)}`,
    `Pro действует до ${russianDateOf(proUntil)}.`,
    ...(receiptComing ? ['Чек придёт отдельным письмом.'] : []),
  ];
  return { to, subject: 'Оплата Tabline Pro получена', text: lines.join('\n') };
}

export function receiptMessage(to: string, months: number, receiptUrl: string): MailMessage {
  return {
    to,
    subject: 'Чек за Tabline Pro',
    text: `Чек за ${serviceNameOf(months)}: ${receiptUrl}`,
  };
}

export function proEndsSoonMessage(to: string, proUntil: number): MailMessage {
  return {
    to,
    subject: 'Tabline Pro закончится через 3 дня',
    text: `Tabline Pro закончится ${russianDateOf(proUntil)}. Продлить его можно в Tabline, во вкладке Profile.`,
  };
}

export function proEndedMessage(to: string): MailMessage {
  return {
    to,
    subject: 'Tabline Pro закончился',
    text: 'Tabline Pro закончился. Продлить его можно в Tabline, во вкладке Profile.',
  };
}
