import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const client = vi.hoisted(() => ({
  saveWelcomeDismissed: vi.fn(),
  removeTourDemo: vi.fn(),
}));

vi.mock('../src/api/client.ts', () => client);

const { GuidedTour, RemoveDemoButton, WelcomeDialog } = await import('../src/components/Tour.tsx');

beforeEach(() => {
  for (const mock of Object.values(client)) {
    mock.mockReset();
    mock.mockResolvedValue({ welcomeDismissed: true, demo: null });
  }
});

afterEach(() => {
  for (const element of document.querySelectorAll('[data-tour], [data-step-id]')) {
    element.remove();
  }
});

describe('WelcomeDialog', () => {
  it('pitches the board with its hooks and offers the tour', () => {
    render(<WelcomeDialog onTakeTour={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getByRole('heading', { name: 'Welcome to Tabline' })).toBeDefined();
    for (const hook of [
      'Many Claude sessions, a plan for each',
      'Control your sessions from your phone',
      'A Telegram bot for every session',
    ]) {
      expect(screen.getByText(hook)).toBeDefined();
    }
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Take the tour' }));
  });

  it('closes on Not now and asks again next time when the box is not ticked', async () => {
    const onClose = vi.fn();
    render(<WelcomeDialog onTakeTour={vi.fn()} onClose={onClose} />);
    await userEvent.click(screen.getByRole('button', { name: 'Not now' }));
    expect(onClose).toHaveBeenCalledOnce();
    expect(client.saveWelcomeDismissed).not.toHaveBeenCalled();
  });

  it('remembers on the board not to show it again when the box is ticked', async () => {
    const onClose = vi.fn();
    render(<WelcomeDialog onTakeTour={vi.fn()} onClose={onClose} />);
    await userEvent.click(screen.getByRole('checkbox', { name: 'Don’t show this again' }));
    await userEvent.click(screen.getByRole('button', { name: 'Not now' }));
    expect(client.saveWelcomeDismissed).toHaveBeenCalledWith(true);
  });

  it('starts the tour and remembers a ticked box', async () => {
    const onTakeTour = vi.fn();
    render(<WelcomeDialog onTakeTour={onTakeTour} onClose={vi.fn()} />);
    await userEvent.click(screen.getByRole('checkbox', { name: 'Don’t show this again' }));
    await userEvent.click(screen.getByRole('button', { name: 'Take the tour' }));
    expect(onTakeTour).toHaveBeenCalledOnce();
    expect(client.saveWelcomeDismissed).toHaveBeenCalledWith(true);
  });

  it('remembers on the board that the tour was taken even without the box', async () => {
    const onTakeTour = vi.fn();
    render(<WelcomeDialog onTakeTour={onTakeTour} onClose={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Take the tour' }));
    expect(onTakeTour).toHaveBeenCalledOnce();
    expect(client.saveWelcomeDismissed).toHaveBeenCalledWith(true);
  });
});

describe('RemoveDemoButton', () => {
  it('asks before it removes the demo', async () => {
    const onRemoved = vi.fn();
    render(<RemoveDemoButton onRemoved={onRemoved} />);
    await userEvent.click(screen.getByRole('button', { name: 'Remove demo' }));
    expect(client.removeTourDemo).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await userEvent.click(screen.getByRole('button', { name: 'Remove demo' }));
    await userEvent.click(screen.getByRole('button', { name: 'Remove' }));
    expect(client.removeTourDemo).toHaveBeenCalledOnce();
    await waitFor(() => {
      expect(onRemoved).toHaveBeenCalledOnce();
    });
  });
});

function placeTarget(name: string): HTMLElement {
  const element = document.createElement('button');
  element.dataset['tour'] = name;
  element.getBoundingClientRect = () => new DOMRect(10, 10, 40, 20);
  document.body.append(element);
  return element;
}

function placeStep(id: number, state: 'open' | 'started' | 'done'): HTMLElement {
  const step = document.createElement('li');
  step.dataset['stepId'] = String(id);
  if (state === 'done') step.classList.add('step-done');
  if (state === 'started') {
    const check = document.createElement('span');
    check.className = 'step-check-started';
    step.append(check);
  }
  document.body.append(step);
  return step;
}

function navigation() {
  return { openDemoCard: vi.fn(), showView: vi.fn(), showRemote: vi.fn() };
}

const heading = () => screen.getByRole('dialog').querySelector('h2')?.textContent;

describe('GuidedTour', () => {
  it('opens the demo card on its terminal and points at the session first', async () => {
    placeTarget('session-tab');
    const moves = navigation();
    render(<GuidedTour cardId={7} layout="desktop" navigation={moves} onEnd={vi.fn()} />);
    expect(await screen.findByText('Your demo session')).toBeDefined();
    expect(moves.openDemoCard).toHaveBeenCalledWith(7, 'terminal');
  });

  it('moves on from the send stop by itself once a step starts in the plan', async () => {
    placeStep(1, 'done');
    placeStep(2, 'started');
    const open = placeStep(3, 'open');
    const send = placeTarget('send-step');
    send.addEventListener('click', () => {
      const check = document.createElement('span');
      check.className = 'step-check-started';
      open.append(check);
    });
    for (const name of ['session-tab', 'pane-terminal', 'pane-card', 'add-step', 'pane-notes']) {
      placeTarget(name);
    }
    render(<GuidedTour cardId={7} layout="desktop" navigation={navigation()} onEnd={vi.fn()} />);
    await screen.findByText('Your demo session');
    for (let step = 0; step < 4; step += 1) {
      await userEvent.click(screen.getByRole('button', { name: 'Next' }));
    }
    expect(heading()).toBe('Send it to the session');
    await userEvent.click(send);
    await waitFor(() => {
      expect(heading()).toBe('Notes');
    });
  });

  it('ends the tour and opens Remote Access from Set it up', async () => {
    placeTarget('activity-remote');
    const moves = navigation();
    const onEnd = vi.fn();
    render(
      <GuidedTour cardId={7} layout="desktop" navigation={moves} onEnd={onEnd} targetWaitMs={50} />,
    );
    await waitFor(
      () => {
        expect(heading()).toBe('Remote Access');
      },
      { timeout: 4000 },
    );
    await userEvent.click(screen.getByRole('button', { name: 'Set it up' }));
    expect(onEnd).toHaveBeenCalledOnce();
    expect(moves.showRemote).toHaveBeenCalledWith('access');
  });

  it('closes with Remove demo and Keep the demo, and asks about the removal on its own', async () => {
    const onEnd = vi.fn();
    render(
      <GuidedTour
        cardId={7}
        layout="phone"
        navigation={navigation()}
        onEnd={onEnd}
        targetWaitMs={20}
      />,
    );
    await waitFor(
      () => {
        expect(heading()).toBe('You’re set');
      },
      { timeout: 4000 },
    );
    await userEvent.click(screen.getByRole('button', { name: 'Remove demo' }));
    expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual([
      'Cancel',
      'Remove',
    ]);
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await userEvent.click(screen.getByRole('button', { name: 'Keep the demo' }));
    expect(onEnd).toHaveBeenCalledOnce();
  });
});
