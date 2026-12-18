import { useEffect, useRef, useState } from 'react';
import { singleLine } from '../single-line.ts';
import { useDictation } from '../workbench/use-dictation.ts';
import {
  DictateButton,
  DictationNotice,
  dictatedField,
  stopDictationOnEscape,
} from './Dictation.tsx';
import { SendButton } from './SendButton.tsx';

interface StepQuestionProps {
  readonly label: string;
  readonly placeholder: string;
  readonly onAsk: (question: string) => Promise<void>;
  readonly onClose: () => void;
  readonly staysOpen?: boolean;
}

export function StepQuestion({
  label,
  placeholder,
  onAsk,
  onClose,
  staysOpen = false,
}: StepQuestionProps) {
  const [question, setQuestion] = useState('');
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!staysOpen) field.current?.focus();
  }, [staysOpen]);
  const dictation = useDictation(question, setQuestion);
  const dictated = dictatedField(dictation, question);
  const ask = () => {
    const text = singleLine(dictated.value);
    if (text === '') return;
    dictation.commitInterim();
    onAsk(text).then(
      () => {
        setQuestion('');
        onClose();
      },
      () => undefined,
    );
  };
  return (
    <form
      className="step-question"
      onSubmit={(event) => {
        event.preventDefault();
        ask();
      }}
    >
      <input
        ref={field}
        type="text"
        className={`step-question-field${dictated.className}`}
        aria-label={label}
        placeholder={placeholder}
        value={dictated.value}
        onChange={(event) => {
          dictation.interrupt();
          setQuestion(event.target.value);
        }}
        onKeyDown={(event) => {
          if (event.key !== 'Escape') return;
          stopDictationOnEscape(dictation)(event);
          if (event.isPropagationStopped()) return;
          event.preventDefault();
          event.stopPropagation();
          onClose();
        }}
      />
      <span className="step-question-tools">
        {dictation.available && <DictateButton dictation={dictation} keepsFieldFocused />}
        {dictated.value.trim() !== '' && <SendButton label="Ask" />}
      </span>
      {dictation.available && <DictationNotice dictation={dictation} />}
    </form>
  );
}
