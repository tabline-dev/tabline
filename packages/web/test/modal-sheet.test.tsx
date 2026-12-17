import { readFileSync } from 'node:fs';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ServerDialog } from '../src/components/ServerDialog.tsx';
import { SheetBar } from '../src/components/SheetBar.tsx';
import { SignOutDialog } from '../src/components/SignOutDialog.tsx';
import { WelcomeDialog } from '../src/components/Tour.tsx';

const styles = readFileSync(`${import.meta.dirname}/../src/styles.css`, 'utf8');

function rulesOf(selector: string): string[] {
  return styles
    .split('}')
    .filter((rule) => rule.split('{').at(-2)?.trim() === selector)
    .map((rule) => rule.split('{').at(-1) ?? '');
}

afterEach(cleanup);

describe('modal windows', () => {
  it('stand in the middle of the screen, with no window pushed up or down on its own', () => {
    expect(rulesOf('.picker')[0]).toContain('margin: auto;');
    for (const selector of ['dialog.folder-picker', '.picker.device-dialog']) {
      expect(rulesOf(selector).join('')).not.toContain('margin');
    }
  });

  it('rise from the bottom edge on a phone', () => {
    const phone = rulesOf('.picker')[1];
    expect(phone).toContain('inset: auto 0 0;');
    expect(phone).toContain('animation: sheet-rise');
  });

  it.each([
    [
      'a server window',
      (onClose: () => void) => (
        <ServerDialog title="Check the server" onClose={onClose}>
          text
        </ServerDialog>
      ),
    ],
    [
      'a window with a title bar',
      (onClose: () => void) => <SheetBar title="Add a session" onClose={onClose} />,
    ],
    ['the sign-out question', (onClose: () => void) => <SignOutDialog onClose={onClose} />],
    [
      'the welcome',
      (onClose: () => void) => <WelcomeDialog onTakeTour={vi.fn()} onClose={onClose} />,
    ],
  ])('closes %s with a swipe down on its grip, but not with a tap', (_name, windowWith) => {
    const onClose = vi.fn();
    const { container } = render(windowWith(onClose));
    const grip = container.querySelector('.sheet-grip');
    if (grip === null) throw new Error('no grip');
    fireEvent.pointerDown(grip, { clientY: 100, pointerId: 1 });
    fireEvent.pointerUp(grip, { clientY: 104, pointerId: 1 });
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.pointerDown(grip, { clientY: 100, pointerId: 1 });
    fireEvent.pointerUp(grip, { clientY: 200, pointerId: 1 });
    expect(onClose).toHaveBeenCalledOnce();
  });
});
