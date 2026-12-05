import { useEffect, useRef, useState } from 'react';
import {
  appendSpoken,
  dictationErrorMessage,
  heardSpeechOf,
  type Recognition,
  recognitionConstructor,
  recognitionLanguageOf,
  silenceLimitMs,
} from './dictation.ts';
import { dictationLanguageSetting } from './settings.ts';
import { useStoredSetting } from './stored-setting.ts';

export interface Dictation {
  readonly available: boolean;
  readonly listening: boolean;
  readonly interim: string;
  readonly message: string | null;
  readonly toggle: () => void;
  readonly stop: () => void;
  readonly yieldToTyping: () => void;
}

function silence(recognition: Recognition): void {
  recognition.onresult = null;
  recognition.onerror = null;
  recognition.onend = null;
}

export function useDictation(text: string, onText: (text: string) => void): Dictation {
  const language = useStoredSetting(dictationLanguageSetting);
  const Constructor = recognitionConstructor(window);
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const active = useRef<Recognition | null>(null);
  const silenceTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const latestText = useRef(text);
  const latestOnText = useRef(onText);
  useEffect(() => {
    latestText.current = text;
    latestOnText.current = onText;
  });
  useEffect(
    () => () => {
      clearTimeout(silenceTimer.current);
      const recognition = active.current;
      active.current = null;
      if (recognition === null) return;
      silence(recognition);
      recognition.abort();
    },
    [],
  );
  const settle = () => {
    clearTimeout(silenceTimer.current);
    active.current = null;
    setListening(false);
    setInterim('');
  };
  const stop = () => {
    const recognition = active.current;
    if (recognition === null) return;
    settle();
    recognition.stop();
  };
  const listenForSilence = () => {
    clearTimeout(silenceTimer.current);
    silenceTimer.current = setTimeout(stop, silenceLimitMs);
  };
  const start = () => {
    if (Constructor === null) return;
    setMessage(null);
    const recognition = new Constructor();
    recognition.lang = recognitionLanguageOf(language, navigator.language);
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.onresult = (event) => {
      const heard = heardSpeechOf(event);
      if (heard.final !== '') {
        const next = appendSpoken(latestText.current, heard.final);
        latestText.current = next;
        latestOnText.current(next);
      }
      if (active.current !== recognition) return;
      setInterim(heard.interim);
      listenForSilence();
    };
    recognition.onerror = (event) => {
      if (active.current === recognition) setMessage(dictationErrorMessage(event.error));
    };
    recognition.onend = () => {
      if (active.current === recognition) settle();
    };
    active.current = recognition;
    try {
      recognition.start();
    } catch {
      active.current = null;
      setMessage(dictationErrorMessage(null));
      return;
    }
    setListening(true);
    listenForSilence();
  };
  const yieldToTyping = () => {
    setMessage(null);
    const recognition = active.current;
    if (recognition === null) return;
    settle();
    silence(recognition);
    recognition.abort();
  };
  return {
    available: Constructor !== null,
    listening,
    interim,
    message,
    toggle: () => {
      if (active.current === null) start();
      else stop();
    },
    stop,
    yieldToTyping,
  };
}
