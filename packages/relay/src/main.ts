import { readFileSync } from 'node:fs';
import { startRelay } from './relay.ts';
import { RelaySettingInvalid, relayOptionsOf } from './relay-options.ts';

function versionOfThisRelay(): string | undefined {
  const manifest: unknown = JSON.parse(
    readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
  );
  if (typeof manifest !== 'object' || manifest === null || !('version' in manifest)) {
    return undefined;
  }
  return typeof manifest.version === 'string' ? manifest.version : undefined;
}

try {
  const options = relayOptionsOf(process.env);
  const version = versionOfThisRelay();
  const relay = await startRelay(version === undefined ? options : { ...options, version });
  process.stdout.write(`tracker-relay: ${options.publicHost} on ${relay.url}\n`);
  const stop = () => {
    void relay.close().then(() => process.exit(0));
  };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`tracker-relay: ${message}\n`);
  process.exitCode = error instanceof RelaySettingInvalid ? 1 : 2;
}
