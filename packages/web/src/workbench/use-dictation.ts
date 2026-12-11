import { useEffect, useRef, useState } from 'react';
import { reportClientError } from '../api/client.ts';
import {
  appendSpoken,
  dictationErrorMessage,
  heardSpeechOf,
  isWorthReporting,
  type Recognition,
  recognitionConstructor,
  recognitionLanguageOf,
  reconnectDelaysMs,
  silenceLimitMs,
} from './dictation.ts';
import { dictationLanguageSetting } from './settings.ts';
import { useStoredSetting } from './stored-setting.ts';

export interface Dictation {
  readonly available: boolean;
  readonly listening: boolean;
  readonly reconnecting: boolean;
  readonly interim: string;
  readonly message: string | null;
  readonly toggle: () => void;
  readonly stop: () => void;
  readonly interrupt: () => void;
  readonly commitInterim: () => string;
}

function detachHandlers(recognition: Recognition): void {
  recognition.onresult = null;
  recognition.onerror = null;
  recognition.onend = null;
}

function reportToBoard(error: string): void {
  if (!isWorthReporting(error)) return;
  reportClientError('dictation', error).catch(() => undefined);
}

export function useDictation(text: string, onText: (text: string) => void): Dictation {
  const language = useStoredSetting(dictationLanguageSetting);
  const Constructor = recognitionConstructor(window);
  const [listening, setListening] = useState(false);
  const [reconnecting, setReconnecting] = useState(false);
  const [interim, setInterim] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const active = useRef<Recognition | null>(null);
  const silenceTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const reconnectTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const reconnectsMade = useRef(0);
  const latestInterim = useRef('');
  const latestText = useRef(text);
  const latestOnText = useRef(onText);
  useEffect(() => {
    latestText.current = text;
    latestOnText.current = onText;
  });
  useEffect(
    () => () => {
      clearTimeout(silenceTimer.current);
      clearTimeout(reconnectTimer.current);
      reconnectTimer.current = undefined;
      const recognition = active.current;
      active.current = null;
      if (recognition === null) return;
      detachHandlers(recognition);
      recognition.abort();
    },
    [],
  );
  const showInterim = (words: string) => {
    latestInterim.current = words;
    setInterim(words);
  };
  const writeText = (next: string) => {
    if (next === latestText.current) return;
    latestText.current = next;
    latestOnText.current(next);
  };
  const settle = () => {
    clearTimeout(silenceTimer.current);
    clearTimeout(reconnectTimer.current);
    reconnectTimer.current = undefined;
    active.current = null;
    setListening(false);
    setReconnecting(false);
    showInterim('');
  };
  const stop = () => {
    const recognition = active.current;
    const waitingToReconnect = reconnectTimer.current !== undefined;
    if (recognition === null && !waitingToReconnect) return;
    settle();
    recognition?.stop();
  };
  const listenForSilence = () => {
    clearTimeout(silenceTimer.current);
    silenceTimer.current = setTimeout(stop, silenceLimitMs);
  };
  const reconnectAfter = (delayMs: number) => {
    writeText(appendSpoken(latestText.current, latestInterim.current));
    showInterim('');
    clearTimeout(silenceTimer.current);
    active.current = null;
    reconnectsMade.current += 1;
    setReconnecting(true);
    reconnectTimer.current = setTimeout(() => {
      reconnectTimer.current = undefined;
      setReconnecting(false);
      if (listen()) return;
      settle();
      setMessage(dictationErrorMessage('network'));
    }, delayMs);
  };
  const listen = (): boolean => {
    if (Constructor === null) return false;
    const recognition = new Constructor();
    let connectionLost = false;
    recognition.lang = recognitionLanguageOf(language, navigator.language);
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.onresult = (event) => {
      const heard = heardSpeechOf(event);
      if (heard.final !== '') writeText(appendSpoken(latestText.current, heard.final));
      if (active.current !== recognition) return;
      reconnectsMade.current = 0;
      showInterim(heard.interim);
      listenForSilence();
    };
    recognition.onerror = (event) => {
      reportToBoard(event.error);
      if (active.current !== recognition) return;
      if (event.error === 'network' && reconnectsMade.current < reconnectDelaysMs.length) {
        connectionLost = true;
        return;
      }
      setMessage(dictationErrorMessage(event.error));
    };
    recognition.onend = () => {
      if (active.current !== recognition) return;
      const delayMs = reconnectDelaysMs[reconnectsMade.current];
      if (connectionLost && delayMs !== undefined) reconnectAfter(delayMs);
      else settle();
    };
    active.current = recognition;
    try {
      recognition.start();
    } catch {
      active.current = null;
      return false;
    }
    listenForSilence();
    return true;
  };
  const start = () => {
    if (Constructor === null) return;
    setMessage(null);
    reconnectsMade.current = 0;
    if (!listen()) {
      setMessage(dictationErrorMessage(null));
      return;
    }
    setListening(true);
  };
  const interrupt = () => {
    setMessage(null);
    const recognition = active.current;
    if (recognition === null && reconnectTimer.current === undefined) return;
    settle();
    if (recognition === null) return;
    detachHandlers(recognition);
    recognition.abort();
  };
  const commitInterim = () => {
    const shown = appendSpoken(latestText.current, interim);
    writeText(shown);
    interrupt();
    return shown;
  };
  return {
    available: Constructor !== null,
    listening,
    reconnecting,
    interim,
    message,
    toggle: () => {
      if (active.current === null && reconnectTimer.current === undefined) start();
      else stop();
    },
    stop,
    interrupt,
    commitInterim,
  };
}
