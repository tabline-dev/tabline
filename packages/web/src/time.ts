const clock = new Intl.DateTimeFormat('en-GB', {
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});
const day = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' });

export function clockTime(iso: string): string {
  return clock.format(new Date(iso));
}

export function dateTime(iso: string): string {
  return `${day.format(new Date(iso))}, ${clockTime(iso)}`;
}
