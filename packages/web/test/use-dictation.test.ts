import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const reportClientError = vi.hoisted(() => vi.fn(() => Promise.resolve()));
vi.mock('../src/api/client.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/api/client.ts')>()),
  reportClientError,
}));

const { dictationLanguageSetting } = await import('../src/workbench/settings.ts');
const { useDictation } = await import('../src/workbench/use-dictation.ts');

import { FakeRecognition, latestRecognition, offerSpeechRecognition } from './fake-recognition.ts';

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
  reportClientError.mockClear();
  offerSpeechRecognition();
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

  it('still appends the last final words a stopped recognition delivers before it ends', () => {
    const { hook, text } = renderDictation('Call');
    act(() => {
      hook.result.current.toggle();
    });
    const recognition = latestRecognition();
    recognition.endsOnStop = false;
    act(() => {
      hook.result.current.stop();
    });
    expect(hook.result.current.listening).toBe(false);
    act(() => {
      recognition.hear([{ transcript: 'the bank', isFinal: true }]);
      recognition.end();
    });
    expect(text()).toBe('Call the bank');
  });

  it('commits the interim words into the text and stops listening', () => {
    const { hook, text } = renderDictation('Call');
    act(() => {
      hook.result.current.toggle();
    });
    const recognition = latestRecognition();
    act(() => {
      recognition.hear([{ transcript: 'the bank', isFinal: false }]);
    });
    let committed = '';
    act(() => {
      committed = hook.result.current.commitInterim();
    });
    expect(committed).toBe('Call the bank');
    expect(text()).toBe('Call the bank');
    expect(recognition.aborted).toBe(true);
    expect(hook.result.current.listening).toBe(false);
    expect(hook.result.current.interim).toBe('');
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
    ['audio-capture', 'No microphone was found.'],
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

  it.each(['aborted', 'no-speech'])('says nothing when the recognition ends with %s', (error) => {
    const { hook } = renderDictation();
    act(() => {
      hook.result.current.toggle();
    });
    act(() => {
      latestRecognition().fail(error);
    });
    expect(hook.result.current.message).toBeNull();
  });

  it('clears the message on the next input', () => {
    const { hook } = renderDictation();
    act(() => {
      hook.result.current.toggle();
    });
    act(() => {
      latestRecognition().fail('audio-capture');
    });
    act(() => {
      hook.result.current.interrupt();
    });
    expect(hook.result.current.message).toBeNull();
  });

  it('aborts listening when the user types, so a late result cannot repeat typed words', () => {
    const { hook } = renderDictation();
    act(() => {
      hook.result.current.toggle();
    });
    act(() => {
      hook.result.current.interrupt();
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

  it('reconnects after a network error, keeping the words heard so far without repeating them', () => {
    vi.useFakeTimers();
    const { hook, text, rerender } = renderDictation('Note');
    act(() => {
      hook.result.current.toggle();
    });
    const first = latestRecognition();
    act(() => {
      first.hear([{ transcript: 'buy milk', isFinal: true }]);
    });
    rerender();
    act(() => {
      first.hear([{ transcript: 'and bre', isFinal: false }]);
    });
    act(() => {
      first.fail('network');
    });
    rerender();
    expect(hook.result.current.reconnecting).toBe(true);
    expect(hook.result.current.listening).toBe(true);
    expect(hook.result.current.message).toBeNull();
    expect(hook.result.current.interim).toBe('');
    expect(text()).toBe('Note buy milk and bre');
    act(() => {
      vi.advanceTimersByTime(300);
    });
    const second = latestRecognition();
    expect(second).not.toBe(first);
    expect(second.started).toBe(true);
    expect(hook.result.current.reconnecting).toBe(false);
    act(() => {
      second.hear([{ transcript: 'bread', isFinal: true }]);
    });
    rerender();
    expect(text()).toBe('Note buy milk and bre bread');
  });

  it('waits 300, 800 and 1500 ms between reconnects and then gives up with the network message', () => {
    vi.useFakeTimers();
    const { hook } = renderDictation();
    act(() => {
      hook.result.current.toggle();
    });
    for (const backoffMs of [300, 800, 1500]) {
      const failing = latestRecognition();
      act(() => {
        failing.fail('network');
      });
      act(() => {
        vi.advanceTimersByTime(backoffMs - 1);
      });
      expect(latestRecognition()).toBe(failing);
      act(() => {
        vi.advanceTimersByTime(1);
      });
      expect(latestRecognition()).not.toBe(failing);
    }
    act(() => {
      latestRecognition().fail('network');
    });
    act(() => {
      vi.advanceTimersByTime(5_000);
    });
    expect(FakeRecognition.created).toHaveLength(4);
    expect(hook.result.current.message).toBe('Dictation needs a network connection.');
    expect(hook.result.current.listening).toBe(false);
    expect(hook.result.current.reconnecting).toBe(false);
  });

  it('gives the reconnects back once a restarted recognition hears speech', () => {
    vi.useFakeTimers();
    const { hook } = renderDictation();
    act(() => {
      hook.result.current.toggle();
    });
    act(() => {
      latestRecognition().fail('network');
    });
    act(() => {
      vi.advanceTimersByTime(300);
    });
    act(() => {
      latestRecognition().hear([{ transcript: 'hello', isFinal: false }]);
    });
    const heard = latestRecognition();
    act(() => {
      heard.fail('network');
    });
    act(() => {
      vi.advanceTimersByTime(300);
    });
    expect(latestRecognition()).not.toBe(heard);
  });

  it('stops reconnecting when the user stops dictation during the wait', () => {
    vi.useFakeTimers();
    const { hook } = renderDictation();
    act(() => {
      hook.result.current.toggle();
    });
    act(() => {
      latestRecognition().fail('network');
    });
    act(() => {
      hook.result.current.toggle();
    });
    act(() => {
      vi.advanceTimersByTime(5_000);
    });
    expect(FakeRecognition.created).toHaveLength(1);
    expect(hook.result.current.listening).toBe(false);
    expect(hook.result.current.reconnecting).toBe(false);
  });

  it('does not reconnect after the input goes away', () => {
    vi.useFakeTimers();
    const { hook } = renderDictation();
    act(() => {
      hook.result.current.toggle();
    });
    act(() => {
      latestRecognition().fail('network');
    });
    hook.unmount();
    act(() => {
      vi.advanceTimersByTime(5_000);
    });
    expect(FakeRecognition.created).toHaveLength(1);
  });

  it('reports each dictation error to the board, but not a silent end', () => {
    vi.useFakeTimers();
    const { hook } = renderDictation();
    act(() => {
      hook.result.current.toggle();
    });
    act(() => {
      latestRecognition().fail('network');
    });
    expect(reportClientError).toHaveBeenLastCalledWith('dictation', 'network');
    act(() => {
      vi.advanceTimersByTime(300);
    });
    act(() => {
      latestRecognition().fail('audio-capture');
    });
    expect(reportClientError).toHaveBeenLastCalledWith('dictation', 'audio-capture');
    act(() => {
      hook.result.current.toggle();
    });
    act(() => {
      latestRecognition().fail('no-speech');
    });
    act(() => {
      hook.result.current.toggle();
    });
    act(() => {
      latestRecognition().fail('aborted');
    });
    expect(reportClientError).toHaveBeenCalledTimes(2);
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
