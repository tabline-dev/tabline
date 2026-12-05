import { vi } from 'vitest';
import type {
  Recognition,
  RecognitionErrorEvent,
  RecognitionResultEvent,
} from '../src/workbench/dictation.ts';

export interface HeardPhrase {
  readonly transcript: string;
  readonly isFinal: boolean;
}

export class FakeRecognition implements Recognition {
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
  endsOnStop = true;
  constructor() {
    FakeRecognition.created.push(this);
  }
  start(): void {
    this.started = true;
  }
  stop(): void {
    this.stopped = true;
    if (this.endsOnStop) this.onend?.();
  }
  abort(): void {
    this.aborted = true;
    this.onend?.();
  }
  hear(phrases: readonly HeardPhrase[], from = 0) {
    const results = phrases.map(({ transcript, isFinal }) =>
      Object.assign([{ transcript }], { isFinal }),
    );
    this.onresult?.({ resultIndex: from, results });
  }
  end(): void {
    this.onend?.();
  }
  fail(error: string): void {
    this.onerror?.({ error });
    this.onend?.();
  }
}

export function latestRecognition(): FakeRecognition {
  const recognition = FakeRecognition.created.at(-1);
  if (recognition === undefined) throw new Error('no recognition was created');
  return recognition;
}

export function offerSpeechRecognition(): void {
  FakeRecognition.created = [];
  vi.stubGlobal('isSecureContext', true);
  vi.stubGlobal('webkitSpeechRecognition', FakeRecognition);
}
