const clock = new Intl.DateTimeFormat('en-GB', {
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});
const day = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' });
const dayOfYear = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});

export function clockTime(iso: string): string {
  return clock.format(new Date(iso));
}

export function dateTime(iso: string): string {
  return `${day.format(new Date(iso))}, ${clockTime(iso)}`;
}

function isSameDay(left: Date, right: Date): boolean {
  return left.toDateString() === right.toDateString();
}

export function momentText(iso: string, now: Date): string {
  return isSameDay(new Date(iso), now) ? `at ${clockTime(iso)}` : `on ${dateTime(iso)}`;
}

const minute = 60_000;
const hour = 60 * minute;
const dayLength = 24 * hour;

export function timeSince(iso: string, now: number): string {
  const elapsed = now - Date.parse(iso);
  if (elapsed < minute) return 'just now';
  if (elapsed < hour) return `${String(Math.floor(elapsed / minute))} min ago`;
  if (elapsed < dayLength) return `${String(Math.floor(elapsed / hour))} h ago`;
  return `${String(Math.floor(elapsed / dayLength))} d ago`;
}

export function timeSinceOrDate(iso: string, now: number): string {
  if (now - Date.parse(iso) < dayLength) return timeSince(iso, now);
  const date = new Date(iso);
  const sameYear = date.getFullYear() === new Date(now).getFullYear();
  return (sameYear ? day : dayOfYear).format(date);
}
