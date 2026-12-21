import { getCardView } from '@tracker/core';
import { describe, expect, it } from 'vitest';
import { createCardIn, inDatabase } from './hook-fixtures.ts';
import { createSandbox } from './sandbox.ts';

function sandboxWithPlan() {
  const sandbox = createSandbox();
  createCardIn(sandbox, 'Scheduler', ['Write the spec']);
  const planOf =
    (env: NodeJS.ProcessEnv) =>
    (...args: readonly string[]) =>
      sandbox.run(['plan', ...args, '--card', '1'], { env });
  const view = () => inDatabase(sandbox, (db) => getCardView(db, 1));
  return { sandbox, byUser: planOf({}), bySession: planOf({ TABLINE_SESSION_ID: 's1' }), view };
}

describe('stages of a plan', () => {
  it('suggests a list for a step that names its stage', () => {
    const { byUser } = sandboxWithPlan();
    for (const text of ['Этап 2, каркас веба', 'Stage 3: launch', 'Phase 4 - billing']) {
      expect(byUser('add', text).stdout).toContain('tabline plan add-list');
    }
    for (const text of ['Этап 2 согласовать', 'Stage the changes', 'Sprint planning: agenda']) {
      expect(byUser('add', text).stdout).not.toContain('tabline plan add-list');
    }
  });

  it('refuses a session that types one stage into a second step, and says how to add a list', () => {
    const { bySession, view } = sandboxWithPlan();
    expect(bySession('add', 'Этап 2, каркас веба').status).toBe(0);
    const refused = bySession('add', 'этап 2.1: экран «Сегодня»');
    expect(refused.status).not.toBe(0);
    expect(refused.stderr).toContain('tabline plan add-list "этап 2: <name>"');
    expect(bySession('add', 'Этап 3, выпуск').status).toBe(0);
    expect(view().items.map((item) => item.text)).toEqual([
      'Write the spec',
      'Этап 2, каркас веба',
      'Этап 3, выпуск',
    ]);
  });

  it('lets the user type the same stage into several steps', () => {
    const { byUser } = sandboxWithPlan();
    byUser('add', 'Stage 2: frame');
    expect(byUser('add', 'Stage 2: screens').status).toBe(0);
  });

  it('adds a list signed by the session, fills it and makes it the working one', () => {
    const { bySession, view } = sandboxWithPlan();
    expect(bySession('add-list', 'Stage 2: web').stdout).toContain('Added list Stage 2: web');
    bySession('add', 'Web frame', '--list', 'Stage 2: web');
    expect(view().lists.find((list) => list.working)?.name).toBe('Main');
    expect(bySession('work-on', 'stage 2: web').stdout).toBe('Working list: Stage 2: web\n');
    expect(bySession('start', '1').stdout).toContain('Web frame');
    expect(bySession('add-list', 'Stage 2: web').stderr).not.toBe('');
    expect(bySession('add-list').stderr).toContain('A list needs a name');
  });

  it('keeps the working list while the user has steps of it queued for sending', () => {
    const { sandbox, bySession, view } = sandboxWithPlan();
    bySession('add-list', 'Stage 2');
    inDatabase(sandbox, (db) => {
      db.exec('UPDATE plan_item SET awaiting_send = 1');
    });
    expect(bySession('work-on', 'Stage 2').stderr).toContain('--list "Stage 2"');
    expect(view().lists.find((list) => list.working)?.name).toBe('Main');
    expect(view().items[0]?.awaitingSend).toBe(true);
  });
});
