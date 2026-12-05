import { describe, expect, it, onTestFinished } from 'vitest';
import type { CloudServerOptions } from '../src/cloud.ts';
import { openCloudDatabase } from '../src/database.ts';
import { createNpdClient, moscowTimeOf } from '../src/npd.ts';
import { finishNpdLogin, russianPhoneOf, startNpdLogin } from '../src/npd-login.ts';
import { receiptResolveCommand } from '../src/operator-commands.ts';
import { resolveReceipt } from '../src/receipts.ts';
import { minute, start } from './cloud-harness.ts';
import { type FakeNpd, startFakeNpd } from './fake-npd.ts';
import {
  account,
  boughtAndPaid,
  mailsWith,
  notify,
  type PayingCloud,
  payingCloud,
} from './payment-harness.ts';

interface ReceiptCloud extends PayingCloud {
  readonly npd: FakeNpd;
}

async function fakeNpd(): Promise<FakeNpd> {
  const npd = await startFakeNpd();
  onTestFinished(() => npd.close());
  return npd;
}

async function signInToNpd(stateDir: string, npd: FakeNpd): Promise<void> {
  const db = openCloudDatabase(stateDir);
  try {
    const client = createNpdClient({ baseUrl: npd.url });
    const pending = await startNpdLogin(client, '+7 (900) 123-45-67');
    await finishNpdLogin(db, client, pending, '1234', start);
  } finally {
    db.close();
  }
}

async function receiptCloud(
  overrides: Partial<CloudServerOptions> = {},
  signedInToNpd = true,
): Promise<ReceiptCloud> {
  const npd = await fakeNpd();
  const paying = await payingCloud({
    yookassaTest: false,
    npd: createNpdClient({ baseUrl: npd.url }),
    ...overrides,
  });
  if (signedInToNpd) await signInToNpd(paying.test.stateDir, npd);
  return { ...paying, npd };
}

function receiptUrlOf(npd: FakeNpd, uuid: string | undefined): string {
  return `https://lknpd.nalog.ru/api/v1/receipt/${npd.inn}/${uuid ?? ''}/print`;
}

function incomes(npd: FakeNpd) {
  return npd.requests.filter((request) => request.path === '/income');
}

describe('receipts in Мой налог', () => {
  it('are issued for a live payment, shown in the payments and emailed', async () => {
    const cloud = await receiptCloud();
    await boughtAndPaid(cloud, 'pro-3m');
    const [paid] = mailsWith(cloud, 'Оплата Tracker Pro получена');
    expect(paid?.text).toContain('Чек придёт отдельным письмом.');
    await cloud.test.cloud.issueReceipts();
    const [income] = incomes(cloud.npd);
    expect(income?.authorization).toBe('Bearer access-2');
    expect(income?.body).toEqual({
      paymentType: 'CASH',
      ignoreMaxTotalIncomeRestriction: false,
      client: { contactPhone: null, displayName: null, incomeType: 'FROM_INDIVIDUAL', inn: null },
      requestTime: moscowTimeOf(start),
      operationTime: '2027-01-10T15:00:00+03:00',
      services: [{ name: 'Tracker Pro, 3 мес.', amount: 790, quantity: 1 }],
      totalAmount: '790.00',
    });
    const url = receiptUrlOf(cloud.npd, cloud.npd.receipts[0]);
    expect((await account(cloud))['payments']).toMatchObject([{ receiptUrl: url }]);
    expect(mailsWith(cloud, 'Чек за Tracker Pro')).toMatchObject([
      { to: 'ann@example.com', text: `Чек за Tracker Pro, 3 мес.: ${url}` },
    ]);
    await cloud.test.cloud.issueReceipts();
    expect(incomes(cloud.npd)).toHaveLength(1);
  });

  it('are never issued while the shop is a YooKassa test shop', async () => {
    const cloud = await receiptCloud({ yookassaTest: true });
    await boughtAndPaid(cloud);
    await cloud.test.cloud.issueReceipts();
    expect(incomes(cloud.npd)).toEqual([]);
    expect(mailsWith(cloud, 'Оплата Tracker Pro получена')[0]?.text).not.toContain('Чек');
  });

  it('are not issued when receipts are off', async () => {
    const cloud = await receiptCloud({ npd: null });
    await boughtAndPaid(cloud);
    await cloud.test.cloud.issueReceipts();
    expect(incomes(cloud.npd)).toEqual([]);
    expect(mailsWith(cloud, 'Оплата Tracker Pro получена')[0]?.text).not.toContain('Чек');
  });

  it('wait until Мой налог is signed in and say so once', async () => {
    const cloud = await receiptCloud({}, false);
    await boughtAndPaid(cloud);
    await cloud.test.cloud.issueReceipts();
    await cloud.test.cloud.issueReceipts();
    expect(incomes(cloud.npd)).toEqual([]);
    expect(cloud.test.logged.filter((line) => line.includes('not signed in'))).toHaveLength(1);
    await signInToNpd(cloud.test.stateDir, cloud.npd);
    await cloud.test.cloud.issueReceipts();
    expect(incomes(cloud.npd)).toHaveLength(1);
  });

  it('are retried with a growing pause when Мой налог fails', async () => {
    const cloud = await receiptCloud();
    await boughtAndPaid(cloud);
    cloud.npd.failures = 2;
    await cloud.test.cloud.issueReceipts();
    cloud.test.advance(minute);
    await cloud.test.cloud.issueReceipts();
    expect(incomes(cloud.npd)).toHaveLength(1);
    cloud.test.advance(minute);
    await cloud.test.cloud.issueReceipts();
    expect(incomes(cloud.npd)).toHaveLength(2);
    cloud.test.advance(3 * minute);
    await cloud.test.cloud.issueReceipts();
    expect(incomes(cloud.npd)).toHaveLength(2);
    cloud.test.advance(minute);
    await cloud.test.cloud.issueReceipts();
    expect(incomes(cloud.npd)).toHaveLength(3);
    expect(cloud.npd.receipts).toHaveLength(1);
    expect(cloud.test.logged.join('\n')).not.toContain('secret');
  });

  it('sign in again and retry once when the session is refused', async () => {
    const cloud = await receiptCloud();
    await boughtAndPaid(cloud);
    cloud.npd.unauthorizedIncomes = 1;
    await cloud.test.cloud.issueReceipts();
    expect(cloud.npd.receipts).toHaveLength(1);
    expect(cloud.npd.requests.filter((request) => request.path === '/auth/token')).toHaveLength(2);
  });

  it('tell the owner to act by hand after five failures and give up after two days', async () => {
    const cloud = await receiptCloud();
    await boughtAndPaid(cloud);
    cloud.npd.failures = 1000;
    for (let hour = 0; hour <= 49; hour += 1) {
      await cloud.test.cloud.issueReceipts();
      cloud.test.advance(60 * minute);
    }
    const owner = cloud.test.logged.filter((line) => line.includes('OWNER ACTION'));
    expect(owner).toHaveLength(1);
    expect(owner[0]).toContain('"Tracker Pro, 1 мес.", 290.00 RUB');
    const tries = incomes(cloud.npd).length;
    await cloud.test.cloud.issueReceipts();
    cloud.test.advance(120 * minute);
    await cloud.test.cloud.issueReceipts();
    expect(incomes(cloud.npd)).toHaveLength(tries);
  });

  it('are cancelled after a full refund', async () => {
    const cloud = await receiptCloud();
    const paymentId = await boughtAndPaid(cloud);
    await cloud.test.cloud.issueReceipts();
    await notify(cloud, 'refund.succeeded', cloud.kassa.refund(paymentId, '290.00').id);
    await cloud.test.cloud.issueReceipts();
    expect(cloud.npd.cancelled).toEqual(cloud.npd.receipts);
    const cancel = cloud.npd.requests.find((request) => request.path === '/cancel');
    expect(cancel?.body).toMatchObject({ comment: 'Возврат средств', partnerCode: null });
    expect((await account(cloud))['payments']).toMatchObject([{ receiptUrl: null }]);
    await cloud.test.cloud.issueReceipts();
    expect(incomes(cloud.npd)).toHaveLength(1);
  });

  it('are replaced by one for the rest after a partial refund', async () => {
    const cloud = await receiptCloud();
    const paymentId = await boughtAndPaid(cloud);
    await cloud.test.cloud.issueReceipts();
    await notify(cloud, 'refund.succeeded', cloud.kassa.refund(paymentId, '90.00').id);
    await cloud.test.cloud.issueReceipts();
    await cloud.test.cloud.issueReceipts();
    expect(cloud.npd.cancelled).toEqual([cloud.npd.receipts[0]]);
    expect(incomes(cloud.npd).at(-1)?.body).toMatchObject({
      services: [{ name: 'Tracker Pro, 1 мес.', amount: 200, quantity: 1 }],
      totalAmount: '200.00',
    });
    const url = receiptUrlOf(cloud.npd, cloud.npd.receipts[1]);
    expect((await account(cloud))['payments']).toMatchObject([{ receiptUrl: url }]);
  });

  it('are not issued at all when the payment is refunded before its receipt', async () => {
    const cloud = await receiptCloud();
    const paymentId = await boughtAndPaid(cloud);
    await notify(cloud, 'refund.succeeded', cloud.kassa.refund(paymentId, '290.00').id);
    await cloud.test.cloud.issueReceipts();
    expect(incomes(cloud.npd)).toEqual([]);
  });
});

function held(npd: FakeNpd): () => void {
  let release: (() => void) | undefined;
  npd.incomeGate = new Promise<void>((resolve) => {
    release = resolve;
  });
  return () => {
    npd.incomeGate = null;
    release?.();
  };
}

function settle(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 50));
}

function receiptStateOf(cloud: ReceiptCloud): Record<string, unknown> | undefined {
  const db = openCloudDatabase(cloud.test.stateDir);
  try {
    return db.prepare('SELECT receipt_state, receipt_kopecks FROM orders').get();
  } finally {
    db.close();
  }
}

describe('a refund that arrives while a receipt is being made', () => {
  it('cancels the receipt after a full refund', async () => {
    const cloud = await receiptCloud();
    const paymentId = await boughtAndPaid(cloud);
    const release = held(cloud.npd);
    const arrived = cloud.npd.incomeArrived();
    const ticking = cloud.test.cloud.issueReceipts();
    await arrived;
    const refunding = notify(cloud, 'refund.succeeded', cloud.kassa.refund(paymentId, '290.00').id);
    await settle();
    release();
    await ticking;
    expect((await refunding).status).toBe(200);
    await cloud.test.cloud.issueReceipts();
    await cloud.test.cloud.issueReceipts();
    expect(cloud.npd.receipts).toHaveLength(1);
    expect(cloud.npd.cancelled).toEqual(cloud.npd.receipts);
    expect(receiptStateOf(cloud)).toMatchObject({ receipt_state: 'canceled' });
    expect((await account(cloud))['payments']).toMatchObject([{ receiptUrl: null }]);
  });

  it('replaces the receipt by one for the rest after a partial refund', async () => {
    const cloud = await receiptCloud();
    const paymentId = await boughtAndPaid(cloud);
    const release = held(cloud.npd);
    const arrived = cloud.npd.incomeArrived();
    const ticking = cloud.test.cloud.issueReceipts();
    await arrived;
    const refunding = notify(cloud, 'refund.succeeded', cloud.kassa.refund(paymentId, '90.00').id);
    await settle();
    release();
    await ticking;
    await refunding;
    await cloud.test.cloud.issueReceipts();
    await cloud.test.cloud.issueReceipts();
    expect(cloud.npd.receipts).toHaveLength(2);
    expect(cloud.npd.cancelled).toEqual([cloud.npd.receipts[0]]);
    expect(incomes(cloud.npd).at(-1)?.body).toMatchObject({ totalAmount: '200.00' });
    expect(receiptStateOf(cloud)).toMatchObject({
      receipt_state: 'issued',
      receipt_kopecks: 20000,
    });
  });
});

describe('a receipt Мой налог may or may not have made', () => {
  it('is not declared again but left to the owner, who is told once', async () => {
    const cloud = await receiptCloud();
    const paymentId = await boughtAndPaid(cloud);
    cloud.npd.swallowedIncomes = 1;
    await cloud.test.cloud.issueReceipts();
    cloud.test.advance(120 * minute);
    await cloud.test.cloud.issueReceipts();
    expect(incomes(cloud.npd)).toHaveLength(1);
    expect(receiptStateOf(cloud)).toMatchObject({ receipt_state: 'unknown' });
    const owner = cloud.test.logged.filter((line) => line.includes('OWNER ACTION'));
    expect(owner).toHaveLength(1);
    expect(owner[0]).toContain(`${receiptResolveCommand} ${paymentId}`);
  });

  it('is kept when the owner gives its uuid', async () => {
    const cloud = await receiptCloud();
    const paymentId = await boughtAndPaid(cloud);
    cloud.npd.swallowedIncomes = 1;
    await cloud.test.cloud.issueReceipts();
    const uuid = cloud.npd.receipts[0] ?? '';
    const db = openCloudDatabase(cloud.test.stateDir);
    expect(resolveReceipt(db, paymentId, uuid, start)).toBe('the receipt is kept');
    db.close();
    expect((await account(cloud))['payments']).toMatchObject([
      { receiptUrl: `https://lknpd.nalog.ru/api/v1/receipt/${cloud.npd.inn}/${uuid}/print` },
    ]);
    await cloud.test.cloud.issueReceipts();
    expect(incomes(cloud.npd)).toHaveLength(1);
  });

  it('is issued again when the owner found none', async () => {
    const cloud = await receiptCloud();
    const paymentId = await boughtAndPaid(cloud);
    cloud.npd.swallowedIncomes = 1;
    await cloud.test.cloud.issueReceipts();
    const db = openCloudDatabase(cloud.test.stateDir);
    expect(resolveReceipt(db, paymentId, 'retry', cloud.test.now())).toBe(
      'the receipt will be issued again',
    );
    expect(() => resolveReceipt(db, paymentId, 'retry', cloud.test.now())).toThrow(/not in doubt/);
    db.close();
    await cloud.test.cloud.issueReceipts();
    expect(incomes(cloud.npd)).toHaveLength(2);
    expect(receiptStateOf(cloud)).toMatchObject({ receipt_state: 'issued' });
  });
});

function ownerMails(cloud: ReceiptCloud) {
  return cloud.test.mailer.sent.filter((message) => message.to === 'owner@cloud.example');
}

describe('emails to the owner', () => {
  it('list a doubtful receipt once a day until it is resolved, without customer emails', async () => {
    const cloud = await receiptCloud({ ownerEmail: 'owner@cloud.example' });
    const paymentId = await boughtAndPaid(cloud);
    cloud.npd.swallowedIncomes = 1;
    await cloud.test.cloud.issueReceipts();
    await cloud.test.cloud.alertOwner();
    await cloud.test.cloud.alertOwner();
    const [alert] = ownerMails(cloud);
    expect(ownerMails(cloud)).toHaveLength(1);
    expect(alert?.subject).toBe('Tracker cloud: receipts need you');
    expect(alert?.text).toContain(`Order 1 (payment ${paymentId})`);
    expect(alert?.text).toContain(`${receiptResolveCommand} ${paymentId} retry`);
    expect(alert?.text).not.toContain('ann@example.com');
    cloud.test.advance(24 * 60 * minute);
    await cloud.test.cloud.alertOwner();
    expect(ownerMails(cloud)).toHaveLength(2);
    const db = openCloudDatabase(cloud.test.stateDir);
    resolveReceipt(db, paymentId, 'retry', cloud.test.now());
    db.close();
    await cloud.test.cloud.issueReceipts();
    cloud.test.advance(24 * 60 * minute);
    await cloud.test.cloud.alertOwner();
    expect(ownerMails(cloud)).toHaveLength(2);
  });

  it('list a receipt that failed for good with what to issue by hand', async () => {
    const cloud = await receiptCloud({ ownerEmail: 'owner@cloud.example' });
    const paymentId = await boughtAndPaid(cloud);
    cloud.npd.failures = 1000;
    for (let hour = 0; hour <= 49; hour += 1) {
      await cloud.test.cloud.issueReceipts();
      cloud.test.advance(60 * minute);
    }
    await cloud.test.cloud.alertOwner();
    expect(ownerMails(cloud)[0]?.text).toContain(
      `Order 1 (payment ${paymentId}): the receipt could not be made for two days. Issue it by hand in Мой налог (income from an individual, "Tracker Pro, 1 мес.", 290.00 RUB)`,
    );
    const db = openCloudDatabase(cloud.test.stateDir);
    expect(resolveReceipt(db, paymentId, 'abcdef1234', cloud.test.now())).toBe(
      'the receipt is kept',
    );
    db.close();
    expect(receiptStateOf(cloud)).toMatchObject({ receipt_state: 'issued' });
  });

  it('list a receipt that could not be cancelled, resolved once cancelled by hand', async () => {
    const cloud = await receiptCloud({ ownerEmail: 'owner@cloud.example' });
    const paymentId = await boughtAndPaid(cloud);
    await cloud.test.cloud.issueReceipts();
    await notify(cloud, 'refund.succeeded', cloud.kassa.refund(paymentId, '290.00').id);
    cloud.npd.failures = 1000;
    for (let hour = 0; hour <= 49; hour += 1) {
      await cloud.test.cloud.issueReceipts();
      cloud.test.advance(60 * minute);
    }
    await cloud.test.cloud.alertOwner();
    expect(ownerMails(cloud)[0]?.text).toContain(`${paymentId} cancelled`);
    const db = openCloudDatabase(cloud.test.stateDir);
    expect(resolveReceipt(db, paymentId, 'cancelled', cloud.test.now())).toBe(
      'the receipt is cancelled',
    );
    db.close();
    expect(receiptStateOf(cloud)).toMatchObject({ receipt_state: 'canceled' });
  });

  it('say when Мой налог is not signed in while receipts are on', async () => {
    const cloud = await receiptCloud({ ownerEmail: 'owner@cloud.example' }, false);
    await cloud.test.cloud.alertOwner();
    expect(ownerMails(cloud)[0]?.text).toContain('Мой налог is not signed in');
  });

  it('are not sent for a YooKassa test shop, without problems or without an owner address', async () => {
    const testShop = await receiptCloud(
      { ownerEmail: 'owner@cloud.example', yookassaTest: true },
      false,
    );
    await testShop.test.cloud.alertOwner();
    expect(ownerMails(testShop)).toEqual([]);
    const healthy = await receiptCloud({ ownerEmail: 'owner@cloud.example' });
    await boughtAndPaid(healthy);
    await healthy.test.cloud.issueReceipts();
    await healthy.test.cloud.alertOwner();
    expect(ownerMails(healthy)).toEqual([]);
    const ownerless = await receiptCloud({}, false);
    await ownerless.test.cloud.alertOwner();
    expect(
      ownerless.test.mailer.sent.filter((message) => message.subject.includes('need you')),
    ).toEqual([]);
  });
});

describe('signing in to Мой налог', () => {
  it('takes a Russian phone number in any common form', () => {
    for (const raw of ['+7 (900) 123-45-67', '8 900 123 45 67', '9001234567']) {
      expect(russianPhoneOf(raw)).toBe('79001234567');
    }
    expect(() => russianPhoneOf('+1 650 555 0100')).toThrow(/Russian/);
  });

  it('keeps the INN, the refresh token and a device id after the SMS code', async () => {
    const npd = await fakeNpd();
    const cloud = await payingCloud();
    await signInToNpd(cloud.test.stateDir, npd);
    const db = openCloudDatabase(cloud.test.stateDir);
    const row = db.prepare('SELECT inn, refresh_token, device_id FROM npd_auth').get();
    db.close();
    expect(row).toMatchObject({ inn: npd.inn, refresh_token: 'refresh-1' });
    expect(npd.requests[0]?.body).toEqual({ phone: '79001234567', requireTpToBeActive: true });
  });

  it('refuses a wrong SMS code', async () => {
    const npd = await fakeNpd();
    const cloud = await payingCloud();
    const db = openCloudDatabase(cloud.test.stateDir);
    onTestFinished(() => {
      db.close();
    });
    const client = createNpdClient({ baseUrl: npd.url });
    const pending = await startNpdLogin(client, '9001234567');
    await expect(finishNpdLogin(db, client, pending, '0000', start)).rejects.toThrow(/400/);
  });
});
