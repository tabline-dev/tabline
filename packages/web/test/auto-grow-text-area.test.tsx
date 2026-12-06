import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AutoGrowTextArea } from '../src/components/AutoGrowTextArea.tsx';

const lineHeight = 20;
const scrollHeight = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollHeight');

function Field({ onEnter }: { readonly onEnter: (text: string) => void }) {
  const [text, setText] = useState('');
  return (
    <AutoGrowTextArea
      aria-label="Draft"
      value={text}
      onChange={(event) => {
        setText(event.target.value);
      }}
      onEnter={() => {
        onEnter(text);
      }}
    />
  );
}

function FieldWithoutEnter() {
  const [text, setText] = useState('');
  return (
    <AutoGrowTextArea
      aria-label="Draft"
      value={text}
      onChange={(event) => {
        setText(event.target.value);
      }}
    />
  );
}

describe('AutoGrowTextArea', () => {
  beforeEach(() => {
    Object.defineProperty(HTMLTextAreaElement.prototype, 'scrollHeight', {
      configurable: true,
      get(this: HTMLTextAreaElement) {
        return this.value.split('\n').length * lineHeight;
      },
    });
  });

  afterEach(() => {
    if (scrollHeight === undefined) {
      Reflect.deleteProperty(HTMLTextAreaElement.prototype, 'scrollHeight');
    } else {
      Object.defineProperty(HTMLTextAreaElement.prototype, 'scrollHeight', scrollHeight);
    }
  });

  it('starts one line tall and grows with each line of text', async () => {
    render(<Field onEnter={vi.fn()} />);
    const field = screen.getByRole('textbox', { name: 'Draft' });
    expect(field.getAttribute('rows')).toBe('1');
    expect(field.style.height).toBe(`${String(lineHeight)}px`);
    await userEvent.type(field, 'one{Shift>}{Enter}{/Shift}two{Shift>}{Enter}{/Shift}three');
    expect(field.style.height).toBe(`${String(3 * lineHeight)}px`);
  });

  it('calls onEnter on Enter without adding a line break', async () => {
    const onEnter = vi.fn();
    render(<Field onEnter={onEnter} />);
    const field = screen.getByRole('textbox', { name: 'Draft' });
    await userEvent.type(field, 'Ship it{Enter}');
    expect(onEnter).toHaveBeenCalledWith('Ship it');
    expect((field as HTMLTextAreaElement).value).toBe('Ship it');
  });

  it('inserts a line break on a plain Enter when given no onEnter', async () => {
    render(<FieldWithoutEnter />);
    const field = screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Draft' });
    await userEvent.type(field, 'one{Enter}two');
    expect(field.value).toBe('one\ntwo');
  });

  it('inserts a line break on Shift+Enter', async () => {
    const onEnter = vi.fn();
    render(<Field onEnter={onEnter} />);
    const field = screen.getByRole('textbox', { name: 'Draft' });
    await userEvent.type(field, 'one{Shift>}{Enter}{/Shift}two');
    expect(onEnter).not.toHaveBeenCalled();
    expect((field as HTMLTextAreaElement).value).toBe('one\ntwo');
  });

  it('measures again when its width changes without a render', async () => {
    const observed: { callback: ResizeObserverCallback | null } = { callback: null };
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: ResizeObserverCallback) {
          observed.callback = callback;
        }
        observe() {
          return undefined;
        }
        disconnect() {
          return undefined;
        }
      },
    );
    let wrappedLines = 1;
    Object.defineProperty(HTMLTextAreaElement.prototype, 'scrollHeight', {
      configurable: true,
      get() {
        return wrappedLines * lineHeight;
      },
    });
    render(<Field onEnter={vi.fn()} />);
    const field = screen.getByRole('textbox', { name: 'Draft' });
    await userEvent.type(field, 'a long line');
    wrappedLines = 2;
    act(() => {
      observed.callback?.([], {} as ResizeObserver);
    });
    expect(field.style.height).toBe(`${String(2 * lineHeight)}px`);
    vi.unstubAllGlobals();
  });

  it('keeps its scroll position when it grows past eight lines', async () => {
    render(<Field onEnter={vi.fn()} />);
    const field = screen.getByRole('textbox', { name: 'Draft' });
    let scrolled = 0;
    let height = '';
    Object.defineProperty(field, 'scrollTop', {
      configurable: true,
      get: () => scrolled,
      set: (value: number) => {
        scrolled = value;
      },
    });
    Object.defineProperty(field.style, 'height', {
      configurable: true,
      get: () => height,
      set: (value: string) => {
        height = value;
        if (value === 'auto') scrolled = 0;
      },
    });
    scrolled = 140;
    await userEvent.type(field, 'x');
    expect(scrolled).toBe(140);
  });
});
