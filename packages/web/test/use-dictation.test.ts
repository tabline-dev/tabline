import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  Recognition,
  RecognitionErrorEvent,
  RecognitionResultEvent,
} from '../src/workbench/dictation.ts';
import { dictationLanguageSetting } from '../src/workbench/settings.ts';
import { useDictation } from '../src/workbench/use-dictation.ts';

class FakeRecognition implements Recognition {
  static created: FakeRecognition[] = [];
  lang = '';
  continuous = false;
  interimResults = false;
  onresult: ((event: RecognitionResultEvent) => void) | null = null;
  onerror: ((event: RecognitionErrorEvent) => void) | null = null;
  onend: (() => void) | null = null;
  started = false;
  stopped = false;
  aborted = false;
  constructor() {
    FakeRecognition.created.push(this);
  }
  start(): void {
    this.started = true;
  }
  stop(): void {
    this.stopped = true;
    this.onend?.();
  }
  abort(): void {
    this.aborted = true;
    this.onend?.();
  }
  hear(phrases: readonly { readonly transcript: string; readonly isFinal: boolean }[], from = 0) {
    const results = phrases.map(({ transcript, isFinal }) =>
      Object.assign([{ transcript }], { isFinal }),
    );
    this.onresult?.({ resultIndex: from, results });
  }
  fail(error: string): void {
    this.onerror?.({ error });
    this.onend?.();
  }
}

function latestRecognition(): FakeRecognition {
  const recognition = FakeRecognition.created.at(-1);
  if (recognition === undefined) throw new Error('no recognition was created');
  return recognition;
}

function renderDictation(initial = '') {
  let text = initial;
  const onText = vi.fn((next: string) => {
    text = next;
  });
  const hook = renderHook(() => useDictation(text, onText));
  return {
    hook,
    onText,
    text: () => text,
    rerender: () => {
      hook.rerender();
    },
  };
}

beforeEach(() => {
  FakeRecognition.created = [];
  vi.stubGlobal('isSecureContext', true);
  vi.stubGlobal('webkitSpeechRecognition', FakeRecognition);
  localStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('useDictation', () => {
  it('is available when the browser offers webkitSpeechRecognition on a secure page', () => {
    const { hook } = renderDictation();
    expect(hook.result.current.available).toBe(true);
  });

  it('prefers the unprefixed SpeechRecognition when the browser has it', () => {
    class Unprefixed extends FakeRecognition {}
    vi.stubGlobal('SpeechRecognition', Unprefixed);
    const { hook } = renderDictation();
    act(() => {
      hook.result.current.toggle();
    });
    expect(latestRecognition()).toBeInstanceOf(Unprefixed);
  });

  it('is unavailable when the browser has no speech recognition', () => {
    vi.stubGlobal('webkitSpeechRecognition', undefined);
    const { hook } = renderDictation();
    expect(hook.result.current.available).toBe(false);
  });

  it('is unavailable on an insecure page even when the API exists', () => {
    vi.stubGlobal('isSecureContext', false);
    const { hook } = renderDictation();
    expect(hook.result.current.available).toBe(false);
  });

  it('starts continuous recognition with interim results and stops on the second toggle', () => {
    const { hook } = renderDictation();
    act(() => {
      hook.result.current.toggle();
    });
    const recognition = latestRecognition();
    expect(recognition.started).toBe(true);
    expect(recognition.continuous).toBe(true);
    expect(recognition.interimResults).toBe(true);
    expect(hook.result.current.listening).toBe(true);
    act(() => {
      hook.result.current.toggle();
    });
    expect(recognition.stopped).toBe(true);
    expect(hook.result.current.listening).toBe(false);
  });

  it('shows interim words without changing the text until they are final', () => {
    const { hook, onText } = renderDictation();
    act(() => {
      hook.result.current.toggle();
    });
    act(() => {
      latestRecognition().hear([{ transcript: 'buy mi', isFinal: false }]);
    });
    expect(hook.result.current.interim).toBe('buy mi');
    expect(onText).not.toHaveBeenCalled();
  });

  it('appends final words to the existing text with a space and clears the interim words', () => {
    const { hook, text, rerender } = renderDictation('Call the bank');
    act(() => {
      hook.result.current.toggle();
    });
    act(() => {
      latestRecognition().hear([{ transcript: 'and the', isFinal: false }]);
    });
    act(() => {
      latestRecognition().hear([{ transcript: 'and the shop', isFinal: true }]);
    });
    rerender();
    expect(text()).toBe('Call the bank and the shop');
    expect(hook.result.current.interim).toBe('');
  });

  it('appends each later final result to the text the earlier ones produced', () => {
    const { hook, text, rerender } = renderDictation();
    act(() => {
      hook.result.current.toggle();
    });
    act(() => {
      latestRecognition().hear([{ transcript: 'first', isFinal: true }]);
    });
    rerender();
    act(() => {
      latestRecognition().hear(
        [
          { transcript: 'first', isFinal: true },
          { transcript: ' second', isFinal: true },
        ],
        1,
      );
    });
    rerender();
    expect(text()).toBe('first second');
  });

  it('does not add a space after text that already ends in whitespace', () => {
    const { hook, text } = renderDictation('Line\n');
    act(() => {
      hook.result.current.toggle();
    });
    act(() => {
      latestRecognition().hear([{ transcript: 'next', isFinal: true }]);
    });
    expect(text()).toBe('Line\nnext');
  });

  it('stops by itself after 8 seconds without speech', () => {
    vi.useFakeTimers();
    const { hook } = renderDictation();
    act(() => {
      hook.result.current.toggle();
    });
    act(() => {
      vi.advanceTimersByTime(7_000);
    });
    act(() => {
      latestRecognition().hear([{ transcript: 'still talking', isFinal: false }]);
    });
    act(() => {
      vi.advanceTimersByTime(7_000);
    });
    expect(latestRecognition().stopped).toBe(false);
    act(() => {
      vi.advanceTimersByTime(1_000);
    });
    expect(latestRecognition().stopped).toBe(true);
    expect(hook.result.current.listening).toBe(false);
  });

  it('stops when asked to, as Escape does', () => {
    const { hook } = renderDictation();
    act(() => {
      hook.result.current.toggle();
    });
    act(() => {
      hook.result.current.stop();
    });
    expect(latestRecognition().stopped).toBe(true);
    expect(hook.result.current.listening).toBe(false);
  });

  it.each([
    ['not-allowed', 'Microphone access is blocked for this page.'],
    ['service-not-allowed', 'Microphone access is blocked for this page.'],
    ['network', 'Dictation needs a network connection.'],
    ['audio-capture', 'No microphone was found.'],
    ['no-speech', 'No speech was heard.'],
    ['language-not-supported', 'Dictation does not support the chosen language.'],
    ['something-new', 'Dictation stopped because of an error.'],
  ])('explains the %s error', (error, message) => {
    const { hook } = renderDictation();
    act(() => {
      hook.result.current.toggle();
    });
    act(() => {
      latestRecognition().fail(error);
    });
    expect(hook.result.current.message).toBe(message);
    expect(hook.result.current.listening).toBe(false);
  });

  it('says nothing when the recognition was aborted', () => {
    const { hook } = renderDictation();
    act(() => {
      hook.result.current.toggle();
    });
    act(() => {
      latestRecognition().fail('aborted');
    });
    expect(hook.result.current.message).toBeNull();
  });

  it('clears the message on the next input', () => {
    const { hook } = renderDictation();
    act(() => {
      hook.result.current.toggle();
    });
    act(() => {
      latestRecognition().fail('network');
    });
    act(() => {
      hook.result.current.yieldToTyping();
    });
    expect(hook.result.current.message).toBeNull();
  });

  it('aborts listening when the user types, so a late result cannot repeat typed words', () => {
    const { hook } = renderDictation();
    act(() => {
      hook.result.current.toggle();
    });
    act(() => {
      hook.result.current.yieldToTyping();
    });
    expect(latestRecognition().aborted).toBe(true);
    expect(hook.result.current.listening).toBe(false);
    expect(hook.result.current.interim).toBe('');
  });

  it('reports a recognition that refuses to start', () => {
    class Refusing extends FakeRecognition {
      override start(): void {
        throw new Error('InvalidStateError');
      }
    }
    vi.stubGlobal('webkitSpeechRecognition', Refusing);
    const { hook } = renderDictation();
    act(() => {
      hook.result.current.toggle();
    });
    expect(hook.result.current.listening).toBe(false);
    expect(hook.result.current.message).toBe('Dictation stopped because of an error.');
  });

  it('listens in the browser language by default', () => {
    vi.spyOn(navigator, 'language', 'get').mockReturnValue('de-DE');
    const { hook } = renderDictation();
    act(() => {
      hook.result.current.toggle();
    });
    expect(latestRecognition().lang).toBe('de-DE');
  });

  it('listens in the language chosen in settings', () => {
    dictationLanguageSetting.write('ru-RU');
    const { hook } = renderDictation();
    act(() => {
      hook.result.current.toggle();
    });
    expect(latestRecognition().lang).toBe('ru-RU');
  });

  it('aborts the recognition when the input goes away', () => {
    const { hook } = renderDictation();
    act(() => {
      hook.result.current.toggle();
    });
    hook.unmount();
    expect(latestRecognition().aborted).toBe(true);
  });
});
