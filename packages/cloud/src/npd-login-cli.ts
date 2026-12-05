import { createInterface } from 'node:readline/promises';
import { openCloudDatabase } from './database.ts';
import { createNpdClient } from './npd.ts';
import { finishNpdLogin, startNpdLogin } from './npd-login.ts';

const stateDir = process.env['CLOUD_STATE_DIR']?.trim() || '/var/lib/tracker-cloud';
const prompt = createInterface({ input: process.stdin, output: process.stdout });
const db = openCloudDatabase(stateDir);
try {
  const npd = createNpdClient();
  const pending = await startNpdLogin(
    npd,
    await prompt.question('Phone of the Мой налог account: '),
  );
  const code = await prompt.question('Code from the SMS: ');
  const inn = await finishNpdLogin(db, npd, pending, code, new Date());
  process.stdout.write(`tracker-cloud: Мой налог is signed in for INN ${inn}\n`);
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`tracker-cloud: ${message}\n`);
  process.exitCode = 1;
} finally {
  prompt.close();
  db.close();
}
