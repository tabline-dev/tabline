import { openCloudDatabase } from './database.ts';
import { resolveReceipt } from './receipts.ts';

const [paymentId, answer] = process.argv.slice(2);
if (paymentId === undefined || answer === undefined) {
  process.stderr.write(
    'tracker-cloud: usage: receipt-resolve <payment id> <receipt uuid | retry | cancelled>\n',
  );
  process.exitCode = 1;
} else {
  const db = openCloudDatabase(process.env['CLOUD_STATE_DIR']?.trim() || '/var/lib/tracker-cloud');
  try {
    const outcome = resolveReceipt(db, paymentId, answer, new Date());
    process.stdout.write(`tracker-cloud: payment ${paymentId}: ${outcome}\n`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`tracker-cloud: ${message}\n`);
    process.exitCode = 1;
  } finally {
    db.close();
  }
}
