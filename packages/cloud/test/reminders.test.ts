import { describe, expect, it } from 'vitest';
import { addMonths, extendPro } from '../src/accounts.ts';
import { openCloudDatabase } from '../src/database.ts';
import {
  day,
  minute,
  requestCode,
  signedIn,
  startTestCloud,
  type TestCloud,
  verify,
} from './cloud-harness.ts';

const endsSoon = 'Tracker Pro закончится через 3 дня';
const ended = 'Tracker Pro закончился';

function mails(test: TestCloud, subject: string) {
  return test.mailer.sent.filter((message) => message.subject === subject);
}

describe('reminders about the end of Pro', () => {
  it('say three days ahead that Pro ends, once', async () => {
    const test = await startTestCloud();
    await signedIn(test);
    test.advance(11 * day + minute);
    await test.cloud.sendReminders();
    await test.cloud.sendReminders();
    expect(mails(test, endsSoon)).toEqual([
      {
        to: 'ann@example.com',
        subject: endsSoon,
        text: 'Tracker Pro закончится 24 января 2027. Продлить его можно в Tracker, во вкладке Profile.',
      },
    ]);
  });

  it('say nothing while more than three days are left', async () => {
    const test = await startTestCloud();
    await signedIn(test);
    test.advance(10 * day);
    await test.cloud.sendReminders();
    expect(test.mailer.sent.filter((message) => message.subject !== 'Код входа в Tracker')).toEqual(
      [],
    );
  });

  it('say once that Pro has ended', async () => {
    const test = await startTestCloud();
    await signedIn(test);
    test.advance(14 * day + minute);
    await test.cloud.sendReminders();
    await test.cloud.sendReminders();
    expect(mails(test, ended)).toHaveLength(1);
    expect(mails(test, endsSoon)).toEqual([]);
  });

  it('say nothing about a Pro that ended days ago', async () => {
    const test = await startTestCloud();
    await signedIn(test);
    test.advance(17 * day);
    await test.cloud.sendReminders();
    expect(mails(test, ended)).toEqual([]);
  });

  it('come again for a new Pro period', async () => {
    const test = await startTestCloud();
    await signedIn(test);
    test.advance(14 * day + minute);
    await test.cloud.sendReminders();
    const db = openCloudDatabase(test.stateDir);
    extendPro(db, 1, 1, 'payment-1', test.now());
    db.close();
    const proUntil = addMonths(test.now().getTime(), 1);
    test.advance(proUntil - test.now().getTime() - 2 * day);
    await test.cloud.sendReminders();
    test.advance(2 * day + minute);
    await test.cloud.sendReminders();
    expect(mails(test, endsSoon)).toHaveLength(1);
    expect(mails(test, ended)).toHaveLength(2);
  });

  it('try again on the next run when the email could not be sent', async () => {
    const test = await startTestCloud();
    await signedIn(test);
    test.advance(12 * day);
    test.mailer.failing = true;
    await test.cloud.sendReminders();
    test.mailer.failing = false;
    await test.cloud.sendReminders();
    expect(mails(test, endsSoon)).toHaveLength(1);
    expect(test.logged.join('\n')).toContain('reminder');
  });
});

describe('the daily clean-up', () => {
  it('forgets sign-in codes older than a day', async () => {
    const test = await startTestCloud();
    await requestCode(test, 'ann@example.com');
    test.advance(23 * 60 * minute);
    await requestCode(test, 'bob@example.com');
    test.advance(2 * 60 * minute);
    await test.cloud.sendReminders();
    const db = openCloudDatabase(test.stateDir);
    const emails = db.prepare('SELECT email FROM sign_in_code').all();
    db.close();
    expect(emails).toEqual([{ email: 'bob@example.com' }]);
  });

  it('forgets wrong-code records older than a day', async () => {
    const test = await startTestCloud();
    await verify(test, 'ann@example.com', '123456', 'board', '203.0.113.7');
    test.advance(23 * 60 * minute);
    await verify(test, 'bob@example.com', '123456', 'board', '203.0.113.8');
    test.advance(2 * 60 * minute);
    await test.cloud.sendReminders();
    const db = openCloudDatabase(test.stateDir);
    const failures = db.prepare('SELECT ip FROM failed_verification').all();
    db.close();
    expect(failures).toEqual([{ ip: '203.0.113.8' }]);
  });
});
