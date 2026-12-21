import type { PlanItem, Substep } from '@tracker/core';
import { describe, expect, it } from 'vitest';
import {
  planRefreshMessage,
  stepCancelledMessage,
  stepFollowUpMessage,
  stepQuestionMessage,
  stepsMessage,
  substepsMessage,
  workingListChangedMessage,
} from '../src/step-message.ts';

function step(position: number, text: string): PlanItem {
  return {
    id: position * 10,
    cardId: 6,
    listId: 1,
    position,
    text,
    done: false,
    doneAt: null,
    doneBy: null,
    startedAt: null,
    pausedAt: null,
    sentAt: null,
    takenAt: null,
    awaitingSend: false,
    doneUnseen: false,
    substeps: [],
    addedBy: 'user',
    editedAt: null,
    editedBy: null,
    attachments: [],
  };
}

describe('stepsMessage', () => {
  it('asks for every open step of the card in order, numbered as on the card', () => {
    expect(stepsMessage(6, [step(2, 'Patch'), step(4, 'Ship')], 'open-steps')).toBe(
      'Work on the open steps of tracker card #6, in order, and keep the card current:\n2. Patch\n4. Ship\nRun `tabline plan start <n>` when you begin a step and `tabline plan check <n>` when it is done.',
    );
  });

  it('lists the sub-steps under their step and asks to check the open ones', () => {
    const substep = (position: number, text: string, done: boolean): Substep => ({
      id: position,
      stepId: 30,
      position,
      text,
      done,
      doneAt: null,
      doneBy: null,
      addedBy: 'user',
      editedAt: null,
      editedBy: null,
      attachments: [],
    });
    const withSubsteps = {
      ...step(3, 'Ship'),
      substeps: [substep(1, 'Tag\nit', true), substep(2, 'Publish', false)],
    };
    expect(stepsMessage(6, [withSubsteps], 'chosen-steps', 'Later')).toBe(
      'Work on step 3 of list Later of tracker card #6 and keep the card current: Ship\n  3.1. Tag it (done)\n  3.2. Publish\nRun `tabline plan start <n> --list Later` when you begin a step and `tabline plan check <n> --list Later` when it is done. Check each sub-step with `tabline plan check <n.m> --list Later` as soon as it is done, before its step.',
    );
  });

  it('gives the path of each file on a sub-step under the sub-step', () => {
    const file = {
      id: 1,
      cardId: 6,
      noteId: null,
      planItemId: null,
      substepId: 1,
      name: 'log.txt',
      mime: 'text/plain',
      size: 2048,
      storedName: '6/ab-log.txt',
      path: '/files/log.txt',
      createdAt: '2026-12-05T10:00:00.000Z',
      createdBy: 'user',
    };
    const substep: Substep = {
      id: 1,
      stepId: 30,
      position: 1,
      text: 'Read the log',
      done: false,
      doneAt: null,
      doneBy: null,
      addedBy: 'user',
      editedAt: null,
      editedBy: null,
      attachments: [file],
    };
    expect(
      stepsMessage(6, [{ ...step(3, 'Ship'), substeps: [substep] }], 'chosen-steps'),
    ).toContain('\n  3.1. Read the log\n    attachment: /files/log.txt (text/plain, 2 KB)\n');
  });

  it('asks for one step by its number with its text', () => {
    expect(stepsMessage(6, [step(3, 'Write the test')], 'chosen-steps')).toBe(
      'Work on step 3 of tracker card #6 and keep the card current: Write the test\nRun `tabline plan start <n>` when you begin a step and `tabline plan check <n>` when it is done.',
    );
  });

  it('gives the path of each file on a step under the step', () => {
    const withFile = (position: number, text: string, name: string): PlanItem => ({
      ...step(position, text),
      attachments: [
        {
          id: position,
          cardId: 6,
          noteId: null,
          planItemId: position * 10,
          substepId: null,
          name,
          mime: 'image/png',
          size: 2048,
          storedName: `6/ab12-${name}`,
          path: `/home/u/.tabline/attachments/6/ab12-${name}`,
          createdAt: '2026-12-05T10:00:00.000Z',
          createdBy: 'user',
        },
      ],
    });
    expect(stepsMessage(6, [withFile(3, 'Match it', 'mockup.png')], 'chosen-steps')).toBe(
      'Work on step 3 of tracker card #6 and keep the card current: Match it\n  attachment: /home/u/.tabline/attachments/6/ab12-mockup.png (image/png, 2 KB)\nRun `tabline plan start <n>` when you begin a step and `tabline plan check <n>` when it is done.',
    );
    expect(
      stepsMessage(6, [withFile(2, 'Patch', 'a.png'), step(4, 'Ship')], 'open-steps'),
    ).toContain(
      '\n2. Patch\n  attachment: /home/u/.tabline/attachments/6/ab12-a.png (image/png, 2 KB)\n4. Ship\n',
    );
  });

  it('asks for several chosen steps as a numbered list', () => {
    expect(stepsMessage(6, [step(3, 'Patch'), step(5, 'Ship')], 'chosen-steps')).toBe(
      'Work on these steps of tracker card #6, in order, and keep the card current:\n3. Patch\n5. Ship\nRun `tabline plan start <n>` when you begin a step and `tabline plan check <n>` when it is done.',
    );
  });

  it('asks the agent to mark each step it begins and each step it finishes', () => {
    const message = stepsMessage(6, [step(3, 'Patch')], 'chosen-steps');
    expect(message.split('\n').at(-1)).toBe(
      'Run `tabline plan start <n>` when you begin a step and `tabline plan check <n>` when it is done.',
    );
  });

  it('drops escape sequences and control characters from step text so they cannot end the paste', () => {
    expect(
      stepsMessage(
        6,
        [step(1, 'Patch\u001b[201~ then\u0007 run\u007f\u0000 it\tnow')],
        'chosen-steps',
      ),
    ).toBe(
      'Work on step 1 of tracker card #6 and keep the card current: Patch then run it\tnow\nRun `tabline plan start <n>` when you begin a step and `tabline plan check <n>` when it is done.',
    );
  });

  it('keeps a step with line breaks on its own line of the list', () => {
    expect(stepsMessage(6, [step(1, 'Patch\nthe\r\ncookie'), step(2, 'Ship')], 'open-steps')).toBe(
      'Work on the open steps of tracker card #6, in order, and keep the card current:\n1. Patch the cookie\n2. Ship\nRun `tabline plan start <n>` when you begin a step and `tabline plan check <n>` when it is done.',
    );
  });
});

describe('stepQuestionMessage', () => {
  it('drops the closing mark of the question before its own period', () => {
    for (const question of [
      'Which file?',
      'Which file.',
      'Which file!',
      'Which file?!',
      'Which file',
    ]) {
      expect(stepQuestionMessage(6, [step(2, 'Patch')], question)).toBe(
        'Question about step 2 "Patch" on card #6: Which file. Answer it; do not start work on the step.',
      );
    }
  });
});

describe('a question about several steps', () => {
  it('names each step, which of them are done and their list, and asks to leave them alone', () => {
    const steps = [{ ...step(1, 'Reproduce'), done: true }, step(3, 'Ship')] as const;
    expect(stepQuestionMessage(6, steps, 'In what order?', 'Bugs')).toBe(
      'Question about steps 1 "Reproduce" (done), 3 "Ship" of list Bugs on card #6: In what order. Answer it; do not start, reopen or redo these steps.',
    );
    expect(
      stepFollowUpMessage(6, steps, { question: 'In what order?', answer: 'As listed.' }, 'Why?'),
    ).toBe(
      'Follow-up about steps 1 "Reproduce" (done), 3 "Ship" on card #6. You were asked "In what order" and answered "As listed." Now: Why. Answer it; do not start, reopen or redo these steps.',
    );
  });
});

describe('a question about a sub-step', () => {
  it('names the sub-step and its step, and asks to leave the sub-step alone', () => {
    const substep = {
      id: 21,
      stepId: 2,
      position: 1,
      text: 'Schema',
      done: false,
      doneAt: null,
      doneBy: null,
      addedBy: 'user',
      editedAt: null,
      editedBy: null,
      attachments: [],
    };
    const about = { step: step(2, 'Build'), substep };
    expect(stepQuestionMessage(6, about, 'Which table?', 'Bugs')).toBe(
      'Question about sub-step 2.1 "Schema" of step 2 of list Bugs "Build" on card #6: Which table. Answer it; do not start work on the sub-step.',
    );
    expect(
      stepQuestionMessage(6, { ...about, substep: { ...substep, done: true } }, 'Which table?'),
    ).toBe(
      'Question about done sub-step 2.1 "Schema" of step 2 "Build" on card #6: Which table. Answer it; do not reopen or redo the sub-step.',
    );
  });
});

describe('planRefreshMessage', () => {
  it('asks the session to bring the plan of the card up to date with the conversation and start nothing new', () => {
    expect(planRefreshMessage(6)).toBe(
      'Review our conversation so far against the plan of card #6 (`tabline card show`). Update the plan with tabline so it matches what we have agreed and done: add missing steps (`tabline plan add`), reword steps whose scope changed (`tabline plan edit`), check finished ones (`tabline plan check`), remove steps that were dropped (`tabline plan remove`), keep the order as the order of work (`tabline plan move`). Do not start new work; reply with one short line saying what you changed.',
    );
  });
});

describe('messages about a step outside the working list', () => {
  it('names the list and asks the agent to pass it to tabline plan', () => {
    expect(stepsMessage(6, [step(2, 'Crash on save')], 'chosen-steps', 'Bugs')).toBe(
      'Work on step 2 of list Bugs of tracker card #6 and keep the card current: Crash on save\nRun `tabline plan start <n> --list Bugs` when you begin a step and `tabline plan check <n> --list Bugs` when it is done.',
    );
    expect(stepsMessage(6, [step(1, 'A'), step(2, 'B')], 'chosen-steps', 'Bugs')).toContain(
      'Work on these steps of list Bugs of tracker card #6, in order',
    );
  });

  it('quotes a list name the shell would split', () => {
    expect(stepsMessage(6, [step(1, 'Patch')], 'chosen-steps', "Bob's ideas")).toContain(
      "`tabline plan start <n> --list 'Bob'\\''s ideas'`",
    );
  });

  it('quotes a list name of several words where it names the step', () => {
    expect(stepsMessage(6, [step(1, 'Patch')], 'chosen-steps', 'Bug fixes')).toContain(
      'Work on step 1 of list "Bug fixes" of tracker card #6',
    );
  });

  it('tells the session which list bare step numbers mean after the working list changes', () => {
    expect(workingListChangedMessage(6, 'Bugs', 'Main')).toBe(
      'The working list of card #6 is now Bugs: `tabline card show` and `tabline plan` without `--list` now act on it. Steps you were given without a list are in list Main, so pass `--list Main` for them. Do not start new work because of this; reply with one short line.',
    );
    expect(workingListChangedMessage(6, 'Bug fixes', null)).toBe(
      'The working list of card #6 is now "Bug fixes": `tabline card show` and `tabline plan` without `--list` now act on it. The previous working list was deleted with its steps, so stop any work on them. Do not start new work because of this; reply with one short line.',
    );
  });

  it('names the list in a cancel and in a question', () => {
    expect(stepCancelledMessage(6, step(2, 'Patch'), 'Bugs')).toBe(
      'The user cancelled step 2 of list Bugs "Patch" on card #6. Stop working on it and do not redo it.',
    );
    expect(stepQuestionMessage(6, [step(2, 'Patch')], 'Why?', 'Bugs')).toBe(
      'Question about step 2 of list Bugs "Patch" on card #6: Why. Answer it; do not start work on the step.',
    );
  });
});

describe('substepsMessage', () => {
  const substep = (position: number, text: string): Substep => ({
    id: position,
    stepId: 30,
    position,
    text,
    done: false,
    doneAt: null,
    doneBy: null,
    addedBy: 'user',
    editedAt: null,
    editedBy: null,
    attachments: [],
  });

  it('asks for one sub-step, names its step and keeps the session to that part', () => {
    expect(substepsMessage(6, step(3, 'Ship'), [substep(2, 'Publish\nit')], 'Later')).toBe(
      'Work on sub-step 3.2 of list Later of tracker card #6 and keep the card current: Publish it\nStep 3, which they belong to: Ship\nDo only what is listed here, not the rest of the step. Run `tabline plan start 3 --list Later` when you begin and `tabline plan check 3.2 --list Later` as soon as a sub-step is done. Check step 3 itself only when nothing of it is left.',
    );
  });

  it('lists several sub-steps by their numbers', () => {
    expect(
      substepsMessage(6, step(3, 'Ship'), [substep(1, 'Tag'), substep(2, 'Publish')]),
    ).toContain(
      'Work on these sub-steps of step 3 of tracker card #6, in order, and keep the card current:\n3.1. Tag\n3.2. Publish\nStep 3, which they belong to: Ship\n',
    );
  });
});
