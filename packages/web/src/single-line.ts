export function singleLine(text: string): string {
  return text.replace(/\s*\n\s*/g, ' ').trim();
}
