import { describe, expect, it } from 'vitest';
import { cardEventPage, cardHistory, recordCardEvent } from '../src/card-history.ts';
import { getCardView } from '../src/card-view.ts';
import { createCard } from '../src/cards.ts';
import { addDevice, renameDevice, revokeDevice } from '../src/devices.ts';
import { DeviceNotFound } from '../src/errors.ts';
import { addNote, deleteNote, restoreNote } from '../src/notes.ts';
import {
  addPlanItem,
  deletePlanItem,
  editPlanItem,
  listPlanItems,
  markStepsSent,
  movePlanItem,
  moveStepToList,
  restorePlanItem,
  resumeStep,
  setPlanItemDone,
  setStepStatus,
  startPlanItem,
} from '../src/plan.ts';
import { addPlanList, deletePlanList, renamePlanList } from '../src/plan-lists.ts';
import { ensureProject } from '../src/projects.ts';
import {
  addSubstep,
  deleteSubstep,
  editSubstep,
  moveSubstep,
  restoreSubstep,
  setSubstepDone,
} from '../src/substeps.ts';
import { type CardEvent, deviceAuthor } from '../src/types.ts';
import { tempDatabase } from './temp-database.ts';

const anna = deviceAuthor(7);

function cardWithSteps() {
  const db = tempDatabase();
  const { id: cardId } = createCard(db, {
    projectId: ensureProject(db, '/work/app').id,
    title: 'Fix login',
    createdBy: 'user',
    items: ['Reproduce', 'Patch'],
  });
  const stepId = (text: string) =>
    listPlanItems(db, cardId).find((item) => item.text === text)?.id ?? 0;
  const lineOf = ({ by, action, subject, place, list, text, before }: CardEvent) =>
    [by, action, subject, place, list, text, before].filter((part) => part !== null).join(' | ');
  const lines = () => cardHistory(db, cardId).map(lineOf).reverse().slice(1);
  return { db, cardId, stepId, lines };
}

describe('the history of a card', () => {
  it('begins with who created the card', () => {
    const { db, cardId } = cardWithSteps();
    expect(cardHistory(db, cardId)).toMatchObject([
      { by: 'user', action: 'added', subject: 'card', text: 'Fix login' },
    ]);
  });

  it('tells who changed a step, with the old text and the old place', () => {
    const { db, cardId, stepId, lines } = cardWithSteps();
    addPlanItem(db, cardId, 'Ship', anna);
    editPlanItem(db, cardId, 3, 'Release', anna);
    movePlanItem(db, cardId, 3, 1, undefined, anna);
    startPlanItem(db, cardId, 1, 'only-this', undefined, 's1');
    setStepStatus(db, cardId, stepId('Release'), 'paused', anna);
    resumeStep(db, cardId, stepId('Release'), anna);
    setPlanItemDone(db, cardId, 1, true, 's1');
    setPlanItemDone(db, cardId, 1, false, 'user');
    expect(lines()).toEqual([
      'device:7 | added | step | 3 | Ship',
      'device:7 | edited | step | 3 | Release | Ship',
      'device:7 | moved | step | 1 | Release | 3',
      's1 | started | step | 1 | Release',
      'device:7 | paused | step | 1 | Release',
      'device:7 | resumed | step | 1 | Release',
      's1 | checked | step | 1 | Release',
      'user | unchecked | step | 1 | Release',
    ]);
  });

  it('keeps a deleted step in sight', () => {
    const { db, cardId, stepId, lines } = cardWithSteps();
    const patch = stepId('Patch');
    deletePlanItem(db, cardId, patch, anna);
    restorePlanItem(db, cardId, patch, 'user');
    expect(lines()).toEqual([
      'device:7 | deleted | step | 2 | Patch',
      'user | restored | step | 2 | Patch',
    ]);
  });

  it('says nothing when nothing changed', () => {
    const { db, cardId, lines } = cardWithSteps();
    editPlanItem(db, cardId, 1, 'Reproduce', anna);
    movePlanItem(db, cardId, 1, 1, undefined, anna);
    setPlanItemDone(db, cardId, 1, false, anna);
    expect(lines()).toEqual([]);
  });

  it('tells what was sent by someone and not what Auto-send sent', () => {
    const { db, cardId, stepId, lines } = cardWithSteps();
    markStepsSent(db, cardId, [stepId('Reproduce')]);
    markStepsSent(db, cardId, [stepId('Patch')], anna);
    expect(lines()).toEqual(['device:7 | sent | step | 2 | Patch']);
  });

  it('tells who changed sub-steps', () => {
    const { db, cardId, stepId, lines } = cardWithSteps();
    const logs = addSubstep(db, cardId, stepId('Patch'), 'Logs', anna).id;
    addSubstep(db, cardId, stepId('Patch'), 'Tests', anna);
    editSubstep(db, cardId, logs, 'Server logs', 's1');
    setSubstepDone(db, cardId, logs, true, 's1');
    moveSubstep(db, cardId, logs, 2, anna);
    deleteSubstep(db, cardId, logs, anna);
    restoreSubstep(db, cardId, logs, 'user');
    expect(lines()).toEqual([
      'device:7 | added | substep | 2.1 | Logs',
      'device:7 | added | substep | 2.2 | Tests',
      's1 | edited | substep | 2.1 | Server logs | Logs',
      's1 | checked | substep | 2.1 | Server logs',
      'device:7 | moved | substep | 2.2 | Server logs | 2.1',
      'device:7 | deleted | substep | 2.2 | Server logs',
      'user | restored | substep | 2.2 | Server logs',
    ]);
  });

  it('names the list once there are several, also after the list is gone', () => {
    const { db, cardId, stepId, lines } = cardWithSteps();
    const bugs = addPlanList(db, cardId, 'Bugs', anna);
    moveStepToList(db, cardId, stepId('Patch'), bugs.id, anna);
    renamePlanList(db, cardId, bugs.id, 'Defects', anna);
    deletePlanList(db, cardId, bugs.id, 'with-steps', anna);
    expect(lines()).toEqual([
      'device:7 | added | list | Bugs',
      'device:7 | moved | step | 1 | Bugs | Patch | 2 of list Main',
      'device:7 | edited | list | Defects | Bugs',
      'device:7 | deleted | list | Defects | 1',
    ]);
  });

  it('tells who changed notes', () => {
    const { db, cardId, lines } = cardWithSteps();
    const note = addNote(db, cardId, anna, 'Only on Firefox');
    deleteNote(db, cardId, note.id, 'user');
    restoreNote(db, cardId, note.id, anna);
    expect(lines()).toEqual([
      'device:7 | added | note | Only on Firefox',
      'user | deleted | note | Only on Firefox',
      'device:7 | restored | note | Only on Firefox',
    ]);
  });

  it('comes newest first in pages', () => {
    const { db, cardId } = cardWithSteps();
    for (let index = 0; index < cardEventPage; index += 1) {
      const text = `Session ${String(index)}`;
      recordCardEvent(db, cardId, { by: 'user', action: 'started', subject: 'session', text });
    }
    const page = cardHistory(db, cardId);
    expect(page).toHaveLength(cardEventPage);
    expect(page[0]?.text).toBe(`Session ${String(cardEventPage - 1)}`);
    const older = cardHistory(db, cardId, { olderThan: page.at(-1)?.id ?? 0 });
    expect(older.map((event) => event.subject)).toEqual(['card']);
    expect(cardHistory(db, cardId, { withoutSubjects: ['session'] })).toHaveLength(1);
  });
});

describe('the names of devices on a card', () => {
  it('follow a rename and outlive the pairing', () => {
    const { db, cardId } = cardWithSteps();
    const pixel = addDevice(db, { name: 'Phone', tokenHash: 'a' });
    addDevice(db, { name: 'Idle tablet', tokenHash: 'b' });
    expect(getCardView(db, cardId).deviceNames).toBeUndefined();
    addPlanItem(db, cardId, 'Ship', deviceAuthor(pixel.id));
    renameDevice(db, pixel.id, "Anna's Pixel");
    revokeDevice(db, pixel.id);
    expect(getCardView(db, cardId).deviceNames).toEqual({
      [deviceAuthor(pixel.id)]: "Anna's Pixel",
    });
    expect(() => {
      renameDevice(db, pixel.id, 'Gone');
    }).toThrow(DeviceNotFound);
  });
});
