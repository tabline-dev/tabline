import { describe, expect, it } from 'vitest';
import { fullAccess } from '../src/workbench/device-access.ts';
import { offersWelcome, tourStopsFor } from '../src/workbench/tour.ts';

describe('the tour stops', () => {
  it('go from the session and its plan to the dashboard, spaces, Remote Access and Telegram', () => {
    expect(tourStopsFor('desktop').map((stop) => stop.id)).toEqual([
      'session',
      'terminal',
      'plan',
      'add-step',
      'send-step',
      'notes',
      'session-settings',
      'dashboard',
      'spaces',
      'remote-access',
      'telegram',
      'done',
    ]);
  });

  it('use the targets of the phone layout and leave out what a phone does not show', () => {
    const phone = tourStopsFor('phone');
    expect(phone.map((stop) => stop.id)).not.toContain('session-settings');
    expect(phone.find((stop) => stop.id === 'session')?.target).toBe('session-switch');
    expect(phone.find((stop) => stop.id === 'spaces')?.target).toBe('activity-open');
    expect(phone.find((stop) => stop.id === 'send-step')?.target).toBe('send-open-steps');
  });

  it('ask for a sent step once, offer setting up Remote Access and Telegram, and close on the last', () => {
    const stops = tourStopsFor('desktop');
    expect(stops.filter((stop) => stop.interaction !== null).map((stop) => stop.id)).toEqual([
      'send-step',
    ]);
    expect(stops.filter((stop) => stop.setUp !== null).map((stop) => stop.setUp)).toEqual([
      'remote-access',
      'telegram',
    ]);
    expect(stops.at(-1)).toMatchObject({ closing: true, target: null, title: 'You’re set' });
  });

  it('put the send stop beside the plan on a desktop, so the step stays readable', () => {
    expect(tourStopsFor('desktop').find((stop) => stop.id === 'send-step')?.beside).toBe(
      'pane-card',
    );
    expect(tourStopsFor('phone').find((stop) => stop.id === 'send-step')?.beside).toBeNull();
  });

  it('keep every body short', () => {
    for (const layout of ['desktop', 'phone'] as const) {
      for (const stop of tourStopsFor(layout)) {
        expect(stop.body.split(/[.!?]\s/).length).toBeLessThanOrEqual(3);
        expect(stop.body.length).toBeLessThan(140);
      }
    }
  });
});

describe('the welcome', () => {
  const limited = { ...fullAccess, access: 'limited' as const };

  it('is offered to a full-access device until the board says it was dismissed', () => {
    expect(offersWelcome({ welcomeDismissed: false, demo: null }, fullAccess)).toBe(true);
    expect(offersWelcome({ welcomeDismissed: true, demo: null }, fullAccess)).toBe(false);
  });

  it('is never offered to a limited device or before the board answered', () => {
    expect(offersWelcome({ welcomeDismissed: false, demo: null }, limited)).toBe(false);
    expect(offersWelcome(null, fullAccess)).toBe(false);
    expect(offersWelcome({ welcomeDismissed: false, demo: null }, null)).toBe(false);
  });
});
