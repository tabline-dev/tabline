import { startCloud } from './cloud.ts';
import { CloudSettingInvalid, cloudOptionsOf, readSigningKey } from './cloud-options.ts';
import { createNpdClient } from './npd.ts';
import { createSmtpMailer } from './smtp-mailer.ts';
import { createYooKassaClient } from './yookassa.ts';

try {
  const options = cloudOptionsOf(process.env);
  const signingKey = readSigningKey(options.signingKeyPath);
  const mailer = createSmtpMailer(options.smtp, {
    clientName: new URL(options.publicUrl).hostname,
  });
  const cloud = await startCloud({
    host: options.host,
    port: options.port,
    stateDir: options.stateDir,
    trialDays: options.trialDays,
    newAddressCodesPerHour: options.newAddressCodesPerHour,
    newWaitlistEntriesPerHour: options.newWaitlistEntriesPerHour,
    signingKey,
    mailer,
    publicUrl: options.publicUrl,
    plans: options.plans,
    yookassa: options.yookassa === null ? null : createYooKassaClient(options.yookassa),
    yookassaTest: options.yookassaTest,
    npd: options.npdEnabled ? createNpdClient() : null,
    ownerEmail: options.ownerEmail,
    ownerName: options.ownerName,
    ownerInn: options.ownerInn,
    pagesDir: options.pagesDir,
    siteOrigins: options.siteOrigins,
  });
  process.stdout.write(`tracker-cloud: ${options.publicUrl} on ${cloud.url}\n`);
  const stop = () => {
    void cloud.close().then(() => process.exit(0));
  };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`tracker-cloud: ${message}\n`);
  process.exitCode = error instanceof CloudSettingInvalid ? 1 : 2;
}
