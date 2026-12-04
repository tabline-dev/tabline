import { startRelay } from './relay.ts';
import { RelaySettingInvalid, relayOptionsOf } from './relay-options.ts';

try {
  const options = relayOptionsOf(process.env);
  const relay = await startRelay(options);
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
