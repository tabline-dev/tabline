import { openCloudDatabase } from './database.ts';
import { waitlistCsvOf, waitlistEntries, waitlistPlans } from './waitlist.ts';

const args = process.argv.slice(2);
const plan = waitlistPlans.find((candidate) => candidate === args[0]);
if (args.length > 1 || (args.length === 1 && plan === undefined)) {
  process.stderr.write('tracker-cloud: usage: waitlist [pro | team]\n');
  process.exitCode = 1;
} else {
  const db = openCloudDatabase(process.env['CLOUD_STATE_DIR']?.trim() || '/var/lib/tracker-cloud');
  try {
    process.stdout.write(waitlistCsvOf(waitlistEntries(db, plan)));
  } finally {
    db.close();
  }
}
