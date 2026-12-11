import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NotesFeed } from '../src/components/NotesFeed.tsx';
import { dateTime } from '../src/time.ts';
import { latestRecognition, offerSpeechRecognition } from './fake-recognition.ts';
import { emulateScreenWidth, emulateTouchScreen } from './screen-width.ts';

function returnFocusOf(onDelete: ReturnType<typeof vi.fn>, call: number): () => void {
  const returnFocus: unknown = onDelete.mock.calls[call]?.[1];
  if (typeof returnFocus !== 'function') throw new Error('onDelete got no focus return');
  return returnFocus as () => void;
}

describe('NotesFeed', () => {
  it('shows each note with its author, time and text', () => {
    const notes = [
      {
        id: 1,
        cardId: 1,
        author: 'user',
        body: 'Seen on iOS',
        createdAt: '2026-11-27T10:00:00.000Z',
        attachments: [],
      },
      {
        id: 2,
        cardId: 1,
        author: 'abcdef12-3456',
        body: 'Fixed it',
        createdAt: '2026-11-27T11:00:00.000Z',
        attachments: [],
      },
    ];
    render(<NotesFeed notes={notes} onAdd={vi.fn()} onDelete={vi.fn()} />);
    expect(screen.getByText(`You · ${dateTime(notes[0]?.createdAt ?? '')}`)).toBeDefined();
    expect(
      screen.getByText(`Session abcdef12 · ${dateTime(notes[1]?.createdAt ?? '')}`),
    ).toBeDefined();
    expect(screen.getByText('Seen on iOS')).toBeDefined();
    expect(screen.getByText('Fixed it')).toBeDefined();
    expect(screen.queryByText('No notes yet.')).toBeNull();
  });

  it('puts the new note field above the notes', () => {
    const notes = [
      {
        id: 1,
        cardId: 1,
        author: 'user',
        body: 'Seen on iOS',
        createdAt: '2026-11-27T10:00:00.000Z',
        attachments: [],
      },
    ];
    render(<NotesFeed notes={notes} onAdd={vi.fn()} onDelete={vi.fn()} />);
    const field = screen.getByRole('textbox', { name: 'New note' });
    const note = screen.getByText('Seen on iOS');
    expect(field.compareDocumentPosition(note) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('says there are no notes yet when the card has none', () => {
    render(<NotesFeed notes={[]} onAdd={vi.fn()} onDelete={vi.fn()} />);
    expect(screen.getByText('No notes yet.')).toBeDefined();
  });

  it('offers Add note only while the note has text and adds nothing blank', async () => {
    const onAdd = vi.fn(() => Promise.resolve());
    render(<NotesFeed notes={[]} onAdd={onAdd} onDelete={vi.fn()} />);
    const field = screen.getByRole('textbox', { name: 'New note' });
    expect(screen.queryByRole('button', { name: 'Add note' })).toBeNull();
    await userEvent.type(field, '   {Enter}');
    expect(screen.queryByRole('button', { name: 'Add note' })).toBeNull();
    expect(onAdd).not.toHaveBeenCalled();
  });

  it('adds a note on Enter and keeps the line breaks typed with Shift+Enter', async () => {
    const onAdd = vi.fn(() => Promise.resolve());
    render(<NotesFeed notes={[]} onAdd={onAdd} onDelete={vi.fn()} />);
    await userEvent.type(
      screen.getByRole('textbox', { name: 'New note' }),
      'Seen on iOS{Shift>}{Enter}{/Shift}and Android{Enter}',
    );
    expect(onAdd).toHaveBeenCalledWith('Seen on iOS\nand Android', [], expect.any(String));
  });

  it('deletes a note with its delete button', async () => {
    const onDelete = vi.fn();
    const note = {
      id: 4,
      cardId: 1,
      author: 'user',
      body: 'Old',
      createdAt: '2026-11-27T10:00:00.000Z',
      attachments: [],
    };
    render(<NotesFeed notes={[note]} onAdd={vi.fn()} onDelete={onDelete} />);
    await userEvent.click(screen.getByRole('button', { name: 'Delete note' }));
    expect(onDelete).toHaveBeenCalledWith(4, expect.any(Function));
  });

  it("hands over a way to focus the next note's delete button, or the note field after the last", async () => {
    const onDelete = vi.fn();
    const note = (id: number, body: string) => ({
      id,
      cardId: 1,
      author: 'user',
      body,
      createdAt: '2026-11-27T10:00:00.000Z',
      attachments: [],
    });
    render(
      <NotesFeed notes={[note(4, 'Old'), note(5, 'New')]} onAdd={vi.fn()} onDelete={onDelete} />,
    );
    const [first, second] = screen.getAllByRole('button', { name: 'Delete note' });
    if (first === undefined || second === undefined) throw new Error('missing delete buttons');
    await userEvent.click(first);
    returnFocusOf(onDelete, 0)();
    expect(document.activeElement).toBe(second);
    await userEvent.click(second);
    returnFocusOf(onDelete, 1)();
    expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'New note' }));
  });

  it('clears the note field once the note was added', async () => {
    const onAdd = vi.fn(() => Promise.resolve());
    render(<NotesFeed notes={[]} onAdd={onAdd} onDelete={vi.fn()} />);
    const field = screen.getByRole('textbox', { name: 'New note' });
    await userEvent.type(field, '  Seen on iOS  ');
    await userEvent.click(screen.getByRole('button', { name: 'Add note' }));
    expect(onAdd).toHaveBeenCalledWith('Seen on iOS', [], expect.any(String));
    await waitFor(() => {
      expect((field as HTMLTextAreaElement).value).toBe('');
    });
  });

  it('keeps the typed note when adding it fails', async () => {
    const onAdd = vi.fn(() => Promise.reject(new Error('offline')));
    render(<NotesFeed notes={[]} onAdd={onAdd} onDelete={vi.fn()} />);
    const field = screen.getByRole('textbox', { name: 'New note' });
    await userEvent.type(field, 'Seen on iOS');
    await userEvent.click(screen.getByRole('button', { name: 'Add note' }));
    await waitFor(() => {
      expect(onAdd).toHaveBeenCalled();
    });
    expect((field as HTMLTextAreaElement).value).toBe('Seen on iOS');
  });
});

describe('NotesFeed on a touch screen', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const twoNotes = [
    {
      id: 1,
      cardId: 1,
      author: 'user',
      body: 'Seen on iOS',
      createdAt: '2026-11-27T10:00:00.000Z',
      attachments: [],
    },
    {
      id: 2,
      cardId: 1,
      author: 'user',
      body: 'Fixed it',
      createdAt: '2026-11-27T11:00:00.000Z',
      attachments: [],
    },
  ];
  const noteRow = (text: string): HTMLElement => {
    const row = screen.getByText(text).closest('li');
    if (row === null) throw new Error(`no note ${text}`);
    return row;
  };

  it('has no delete button to hit blindly until the note is tapped', async () => {
    emulateTouchScreen(true);
    const onDelete = vi.fn();
    render(<NotesFeed notes={twoNotes} onAdd={vi.fn()} onDelete={onDelete} />);
    expect(screen.queryByRole('button', { name: 'Delete note' })).toBeNull();
    await userEvent.click(noteRow('Seen on iOS'));
    expect(onDelete).not.toHaveBeenCalled();
    expect(
      within(noteRow('Seen on iOS')).getByRole('button', { name: 'Delete note' }),
    ).toBeDefined();
    expect(within(noteRow('Fixed it')).queryByRole('button', { name: 'Delete note' })).toBeNull();
  });

  it('hides the delete button again on a tap elsewhere', async () => {
    emulateTouchScreen(true);
    render(<NotesFeed notes={twoNotes} onAdd={vi.fn()} onDelete={vi.fn()} />);
    await userEvent.click(noteRow('Seen on iOS'));
    await userEvent.click(document.body);
    expect(screen.queryByRole('button', { name: 'Delete note' })).toBeNull();
  });

  it('shows the delete button of a tapped note without waiting for a hover', async () => {
    emulateTouchScreen(true);
    render(<NotesFeed notes={twoNotes} onAdd={vi.fn()} onDelete={vi.fn()} />);
    await userEvent.click(noteRow('Seen on iOS'));
    expect(noteRow('Seen on iOS').classList.contains('note-revealed')).toBe(true);
    expect(noteRow('Fixed it').classList.contains('note-revealed')).toBe(false);
  });

  it('keeps the delete button behind a tap on a phone-width screen even without a touch screen', async () => {
    emulateTouchScreen(false);
    emulateScreenWidth(390);
    render(<NotesFeed notes={twoNotes} onAdd={vi.fn()} onDelete={vi.fn()} />);
    expect(screen.queryByRole('button', { name: 'Delete note' })).toBeNull();
    await userEvent.click(noteRow('Fixed it'));
    expect(within(noteRow('Fixed it')).getByRole('button', { name: 'Delete note' })).toBeDefined();
    emulateScreenWidth(1200);
  });

  it('keeps every delete button in place for a mouse, and notes out of focus', () => {
    emulateTouchScreen(false);
    render(<NotesFeed notes={twoNotes} onAdd={vi.fn()} onDelete={vi.fn()} />);
    expect(screen.getAllByRole('button', { name: 'Delete note' })).toHaveLength(2);
    expect(noteRow('Seen on iOS').hasAttribute('tabindex')).toBe(false);
  });
});

describe('NotesFeed references', () => {
  const noteWith = (id: number, body: string) => ({
    id,
    cardId: 1,
    author: 'user',
    body,
    createdAt: `2026-11-27T1${String(id)}:00:00.000Z`,
    attachments: [],
  });
  const notes = [
    noteWith(4, 'First thoughts'),
    noteWith(7, 'Done with step 2, see note 1 and step 9'),
  ];
  const stepsUpTo3 = { exists: ({ number }: { number: number }) => number <= 3 };

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('numbers each note beside its date, counting from 1 for the oldest', () => {
    render(<NotesFeed notes={notes} onAdd={vi.fn()} onDelete={vi.fn()} />);
    const rows = screen.getAllByRole('listitem');
    expect(within(rows[0] as HTMLElement).getByText('#1')).toBeDefined();
    expect(within(rows[1] as HTMLElement).getByText('#2')).toBeDefined();
  });

  it('turns references to existing steps and notes into links and leaves the rest as text', async () => {
    const follow = vi.fn();
    render(
      <NotesFeed
        notes={notes}
        onAdd={vi.fn()}
        onDelete={vi.fn()}
        links={{ ...stepsUpTo3, follow }}
      />,
    );
    const toStep = screen.getByRole('button', { name: 'Go to step 2' });
    expect(toStep.textContent).toBe('step 2');
    expect(screen.getByRole('button', { name: 'Go to note 1' }).textContent).toBe('note 1');
    expect(screen.queryByRole('button', { name: 'Go to step 9' })).toBeNull();
    expect(screen.getByText(/and step 9/)).toBeDefined();
    await userEvent.click(toStep);
    expect(follow).toHaveBeenCalledWith({ kind: 'step', number: 2 });
  });

  it('reaches a reference link from the keyboard', async () => {
    const follow = vi.fn();
    render(
      <NotesFeed
        notes={[noteWith(1, 'see note 1')]}
        onAdd={vi.fn()}
        onDelete={vi.fn()}
        links={{ exists: () => true, follow }}
      />,
    );
    screen.getByRole('button', { name: 'Go to note 1' }).focus();
    await userEvent.keyboard('{Enter}');
    expect(follow).toHaveBeenCalledWith({ kind: 'note', number: 1 });
  });

  it('scrolls the highlighted note to the centre and marks it for a moment', () => {
    vi.useFakeTimers();
    const scrolled: Element[] = [];
    vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(function (
      this: Element,
      options?: boolean | ScrollIntoViewOptions,
    ) {
      scrolled.push(this);
      expect(options).toEqual({ block: 'center', behavior: 'smooth' });
    });
    const { container } = render(
      <NotesFeed
        notes={notes}
        onAdd={vi.fn()}
        onDelete={vi.fn()}
        highlight={{ number: 2, key: 1 }}
      />,
    );
    const second = container.querySelector('[data-note-id="7"]');
    expect(scrolled).toEqual([second]);
    expect(second?.querySelector('.reference-flash')).not.toBeNull();
    expect(container.querySelector('[data-note-id="4"] .reference-flash')).toBeNull();
    act(() => {
      vi.advanceTimersByTime(1500);
    });
    expect(container.querySelector('.reference-flash')).toBeNull();
  });
});

describe('NotesFeed dictation', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('has no microphone where the browser cannot recognise speech', () => {
    vi.stubGlobal('webkitSpeechRecognition', undefined);
    render(<NotesFeed notes={[]} onAdd={vi.fn()} onDelete={vi.fn()} />);
    expect(screen.queryByRole('button', { name: 'Dictate' })).toBeNull();
  });

  it('has no microphone on an insecure page', () => {
    offerSpeechRecognition();
    vi.stubGlobal('isSecureContext', false);
    render(<NotesFeed notes={[]} onAdd={vi.fn()} onDelete={vi.fn()} />);
    expect(screen.queryByRole('button', { name: 'Dictate' })).toBeNull();
  });

  it('shows interim words muted in the field and appends final words without adding the note', async () => {
    offerSpeechRecognition();
    const onAdd = vi.fn(() => Promise.resolve());
    render(<NotesFeed notes={[]} onAdd={onAdd} onDelete={vi.fn()} />);
    const field = screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'New note' });
    await userEvent.type(field, 'Seen on iOS');
    await userEvent.click(screen.getByRole('button', { name: 'Dictate' }));
    expect(screen.getByRole('button', { name: 'Stop dictation' })).toBeDefined();
    act(() => {
      latestRecognition().hear([{ transcript: 'and on', isFinal: false }]);
    });
    expect(field.value).toBe('Seen on iOS and on');
    expect(field.classList.contains('compose-field-interim')).toBe(true);
    act(() => {
      latestRecognition().hear([{ transcript: 'and on Android', isFinal: true }]);
    });
    expect(field.value).toBe('Seen on iOS and on Android');
    expect(field.classList.contains('compose-field-interim')).toBe(false);
    expect(onAdd).not.toHaveBeenCalled();
  });

  it('stops dictation on Escape', async () => {
    offerSpeechRecognition();
    render(<NotesFeed notes={[]} onAdd={vi.fn()} onDelete={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Dictate' }));
    await userEvent.keyboard('{Escape}');
    expect(latestRecognition().stopped).toBe(true);
    expect(screen.getByRole('button', { name: 'Dictate' })).toBeDefined();
  });

  it('explains a blocked microphone under the field until the next input', async () => {
    offerSpeechRecognition();
    render(<NotesFeed notes={[]} onAdd={vi.fn()} onDelete={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Dictate' }));
    act(() => {
      latestRecognition().fail('not-allowed');
    });
    expect(screen.getByText('Microphone access is blocked for this page.')).toBeDefined();
    await userEvent.type(screen.getByRole('textbox', { name: 'New note' }), 'x');
    expect(screen.queryByText('Microphone access is blocked for this page.')).toBeNull();
  });

  it('shows Reconnecting… on the microphone while dictation reconnects after a network drop', async () => {
    offerSpeechRecognition();
    render(<NotesFeed notes={[]} onAdd={vi.fn()} onDelete={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Dictate' }));
    vi.useFakeTimers();
    act(() => {
      latestRecognition().fail('network');
    });
    const microphone = screen.getByRole('button', { name: 'Stop dictation' });
    expect(microphone.classList.contains('dictate-button-reconnecting')).toBe(true);
    expect(microphone.title).toBe('Reconnecting…');
    expect(screen.getByRole('status').textContent).toBe('Reconnecting…');
    act(() => {
      vi.advanceTimersByTime(300);
    });
    vi.useRealTimers();
    expect(
      screen
        .getByRole('button', { name: 'Stop dictation' })
        .classList.contains('dictate-button-reconnecting'),
    ).toBe(false);
    expect(screen.getByRole('status').textContent).toBe('');
  });

  it('stops listening once the note is added, so late words do not start the next note', async () => {
    offerSpeechRecognition();
    const onAdd = vi.fn(() => Promise.resolve());
    render(<NotesFeed notes={[]} onAdd={onAdd} onDelete={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Dictate' }));
    act(() => {
      latestRecognition().hear([{ transcript: 'Retest', isFinal: true }]);
    });
    await userEvent.click(screen.getByRole('button', { name: 'Add note' }));
    expect(onAdd).toHaveBeenCalledWith('Retest', [], expect.any(String));
    expect(latestRecognition().aborted).toBe(true);
    expect(screen.getByRole('button', { name: 'Dictate' })).toBeDefined();
  });

  it('saves the interim words shown in the field when Enter is pressed', async () => {
    offerSpeechRecognition();
    const onAdd = vi.fn(() => Promise.resolve());
    render(<NotesFeed notes={[]} onAdd={onAdd} onDelete={vi.fn()} />);
    const field = screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'New note' });
    await userEvent.type(field, 'Seen on iOS');
    await userEvent.click(screen.getByRole('button', { name: 'Dictate' }));
    act(() => {
      latestRecognition().hear([{ transcript: 'and Android', isFinal: false }]);
    });
    await userEvent.type(field, '{Enter}');
    expect(onAdd).toHaveBeenCalledWith('Seen on iOS and Android', [], expect.any(String));
  });

  it('offers Add note while only interim words are shown', async () => {
    offerSpeechRecognition();
    render(<NotesFeed notes={[]} onAdd={vi.fn()} onDelete={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Dictate' }));
    act(() => {
      latestRecognition().hear([{ transcript: 'Retest', isFinal: false }]);
    });
    const add = screen.getByRole<HTMLButtonElement>('button', { name: 'Add note' });
    expect(add.disabled).toBe(false);
  });

  it('does not repeat saved words when a late final result arrives after saving', async () => {
    offerSpeechRecognition();
    const onAdd = vi.fn(() => new Promise<void>(() => undefined));
    render(<NotesFeed notes={[]} onAdd={onAdd} onDelete={vi.fn()} />);
    const field = screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'New note' });
    await userEvent.click(screen.getByRole('button', { name: 'Dictate' }));
    const recognition = latestRecognition();
    act(() => {
      recognition.hear([{ transcript: 'Retest', isFinal: false }]);
    });
    await userEvent.type(field, '{Enter}');
    act(() => {
      recognition.hear([{ transcript: 'Retest', isFinal: true }]);
    });
    expect(onAdd).toHaveBeenCalledWith('Retest', [], expect.any(String));
    expect(field.value).toBe('');
  });
});
