import { describe, expect, it } from 'vitest';
import { createCardIn } from './hook-fixtures.ts';
import { createSandbox } from './sandbox.ts';

function sandboxWithSubsteps() {
  const sandbox = createSandbox();
  createCardIn(sandbox, 'Fix login', ['Reproduce', 'Patch']);
  const plan = (...args: readonly string[]) => sandbox.run(['plan', ...args, '--card', '1']);
  plan('add', 'Cookie path', '--under', '2');
  plan('add', 'Expiry', '--under', '2');
  return { sandbox, plan };
}

describe('tabline plan with sub-steps', () => {
  it('adds a sub-step under a step and echoes its number', () => {
    const { plan } = sandboxWithSubsteps();
    expect(plan('add', 'Test it', '--under', '2').stdout).toBe('[ ] 2.3. Test it\n');
    expect(plan('add', 'Lost', '--under', '9').stderr).toContain('no plan item 9');
  });

  it('suggests a sub-step when a new step carries a part number typed by hand', () => {
    const { sandbox, plan } = sandboxWithSubsteps();
    for (const text of [
      'Этап 1.1: каркас',
      'Stage 2.10. Reminders',
      '1.2 Local time',
      '1.2.3) Base',
    ]) {
      const { stdout } = plan('add', text);
      expect(stdout).toContain(text);
      expect(stdout).toContain('--under n');
    }
    expect(sandbox.run(['card', 'new', 'Bot', '--item', '1.1 Frame']).stdout).toContain(
      '--under n',
    );
  });

  it('adds steps that only mention a version without a suggestion', () => {
    const { plan } = sandboxWithSubsteps();
    for (const text of [
      'Node 24.18 in CI',
      'Release 0.2 to npm',
      '3 tests for login',
      '2. Build it',
    ]) {
      expect(plan('add', text).stdout).not.toContain('--under');
    }
  });

  it('checks and unchecks a sub-step by its number', () => {
    const { plan } = sandboxWithSubsteps();
    expect(plan('check', '2.1').stdout).toBe('[x] 2.1. Cookie path\n');
    expect(plan('uncheck', '2.1').stdout).toBe('[ ] 2.1. Cookie path\n');
    expect(plan('check', '2.7').stderr).toContain('no sub-step 2.7');
    expect(plan('check', '2.').stderr).toContain('got 2.');
  });

  it('rewords, moves and removes a sub-step', () => {
    const { plan } = sandboxWithSubsteps();
    expect(plan('edit', '2.2', 'Expiry', 'date').stdout).toBe('[ ] 2.2. Expiry date\n');
    expect(plan('move', '2.2', '2.1').stdout).toBe('[ ] 2.1. Expiry date\n');
    expect(plan('remove', '2.1').stdout).toBe('Removed [ ] 2.1. Expiry date\n');
  });

  it('refuses to move a sub-step out of its step', () => {
    const { plan } = sandboxWithSubsteps();
    for (const to of ['1.1', '1']) {
      expect(plan('move', '2.1', to).stderr).toContain('only within its step');
    }
  });

  it('prints the sub-steps of the step a session starts', () => {
    const { plan } = sandboxWithSubsteps();
    plan('check', '2.1');
    expect(plan('start', '2').stdout).toBe(
      '[ ] 2. Patch\n  [x] 2.1. Cookie path\n  [ ] 2.2. Expiry\n',
    );
  });

  it('names the sub-steps left open when their step is checked', () => {
    const { plan } = sandboxWithSubsteps();
    plan('check', '2.1');
    expect(plan('check', '2').stdout).toBe('[x] 2. Patch\nSub-steps still open: 2.2\n');
  });

  it('shows the sub-steps on the card without counting them as steps', () => {
    const { sandbox, plan } = sandboxWithSubsteps();
    plan('check', '2.1');
    expect(sandbox.run(['card', 'show', '1']).stdout).toContain(
      'Plan (0/2 done):\n  [ ] 1. Reproduce\n  [ ] 2. Patch\n    [x] 2.1. Cookie path\n    [ ] 2.2. Expiry\n',
    );
  });
});
