const oldestSupportedMajor = 24;

export function oldNodeMessage(version: string): string | null {
  const major = Number(version.split('.')[0]);
  if (major >= oldestSupportedMajor) return null;
  return `Tabline needs Node ${String(oldestSupportedMajor)} or newer, and this is Node ${version}. Get it from https://nodejs.org`;
}
