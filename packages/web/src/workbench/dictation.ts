export interface RecognitionAlternative {
  readonly transcript: string;
}

export interface RecognitionResult {
  readonly isFinal: boolean;
  readonly length: number;
  readonly [index: number]: RecognitionAlternative;
}

export interface RecognitionResultEvent {
  readonly resultIndex: number;
  readonly results: {
    readonly length: number;
    readonly [index: number]: RecognitionResult;
  };
}

export interface RecognitionErrorEvent {
  readonly error: string;
}

export interface Recognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: RecognitionResultEvent) => void) | null;
  onerror: ((event: RecognitionErrorEvent) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

export type RecognitionConstructor = new () => Recognition;

interface SpeechWindow {
  readonly isSecureContext: boolean;
  readonly SpeechRecognition?: RecognitionConstructor | undefined;
  readonly webkitSpeechRecognition?: RecognitionConstructor | undefined;
}

export function recognitionConstructor(speechWindow: SpeechWindow): RecognitionConstructor | null {
  if (!speechWindow.isSecureContext) return null;
  return speechWindow.SpeechRecognition ?? speechWindow.webkitSpeechRecognition ?? null;
}

export type DictationLanguage = 'browser' | 'ru-RU' | 'en-US';

export const dictationLanguages: readonly DictationLanguage[] = ['browser', 'ru-RU', 'en-US'];

export function parseDictationLanguage(raw: string | null): DictationLanguage {
  return dictationLanguages.find((language) => language === raw) ?? 'browser';
}

export function recognitionLanguageOf(
  language: DictationLanguage,
  browserLanguage: string,
): string {
  return language === 'browser' ? browserLanguage : language;
}

export const silenceLimitMs = 8_000;

export const reconnectDelaysMs: readonly number[] = [300, 800, 1500];

const silentEnds: ReadonlySet<string> = new Set(['aborted', 'no-speech']);

export function isWorthReporting(error: string): boolean {
  return !silentEnds.has(error);
}

export function appendSpoken(text: string, spoken: string): string {
  const words = spoken.trim();
  if (words === '') return text;
  if (text === '' || /\s$/.test(text)) return `${text}${words}`;
  return `${text} ${words}`;
}

export interface HeardSpeech {
  readonly final: string;
  readonly interim: string;
}

export function heardSpeechOf(event: RecognitionResultEvent): HeardSpeech {
  let final = '';
  let interim = '';
  for (let index = event.resultIndex; index < event.results.length; index += 1) {
    const result = event.results[index];
    const transcript = result?.[0]?.transcript ?? '';
    if (result?.isFinal === true) final = appendSpoken(final, transcript);
    else interim = appendSpoken(interim, transcript);
  }
  return { final, interim };
}

const failedDictation = 'Dictation stopped because of an error.';

const errorMessages: ReadonlyMap<string, string | null> = new Map([
  ['aborted', null],
  ['not-allowed', 'Microphone access is blocked for this page.'],
  ['service-not-allowed', 'Microphone access is blocked for this page.'],
  ['network', 'Dictation needs a network connection.'],
  ['audio-capture', 'No microphone was found.'],
  ['no-speech', null],
  ['language-not-supported', 'Dictation does not support the chosen language.'],
]);

export function dictationErrorMessage(error: string | null): string | null {
  if (error === null) return failedDictation;
  const known = errorMessages.get(error);
  return known === undefined ? failedDictation : known;
}
