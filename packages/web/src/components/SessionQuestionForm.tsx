import {
  type AskedQuestion,
  multiSelectSeparator,
  type QuestionAnswers,
  type SessionQuestion,
} from '@tracker/core/types';
import { useState } from 'react';
import { linkedText } from './ReferenceText.tsx';

interface Choice {
  readonly labels: readonly string[];
  readonly other: boolean;
  readonly otherText: string;
}

const noChoice: Choice = { labels: [], other: false, otherText: '' };

function answerOf(question: AskedQuestion, choice: Choice): string {
  const ownText = choice.other ? choice.otherText.trim() : '';
  const labels = question.options
    .map((option) => option.label)
    .filter((label) => choice.labels.includes(label));
  return [...labels, ownText].filter((part) => part !== '').join(multiSelectSeparator);
}

function toggled(labels: readonly string[], label: string, on: boolean): string[] {
  return on ? [...labels, label] : labels.filter((kept) => kept !== label);
}

interface QuestionFieldProps {
  readonly name: string;
  readonly question: AskedQuestion;
  readonly choice: Choice;
  readonly onChoose: (choice: Choice) => void;
}

function QuestionField({ name, question, choice, onChoose }: QuestionFieldProps) {
  const type = question.multiSelect ? 'checkbox' : 'radio';
  const chooseLabel = (label: string, on: boolean) => {
    onChoose(
      question.multiSelect
        ? { ...choice, labels: toggled(choice.labels, label, on) }
        : { ...choice, labels: [label], other: false },
    );
  };
  const chooseOther = (on: boolean) => {
    onChoose(
      question.multiSelect ? { ...choice, other: on } : { ...choice, labels: [], other: on },
    );
  };
  return (
    <fieldset className="session-question-item">
      <legend>
        {question.header !== '' && (
          <span className="session-question-header">{question.header}</span>
        )}
        <span className="session-question-text">
          {linkedText(question.question, undefined) ?? question.question}
        </span>
      </legend>
      {question.options.map((option) => (
        <label key={option.label} className="session-question-option">
          <input
            type={type}
            name={name}
            checked={choice.labels.includes(option.label)}
            onChange={(event) => {
              chooseLabel(option.label, event.target.checked);
            }}
          />
          <span className="session-question-label">{option.label}</span>
          {option.description !== '' && (
            <span className="session-question-description">
              {linkedText(option.description, undefined) ?? option.description}
            </span>
          )}
        </label>
      ))}
      <div className="session-question-option session-question-other">
        <input
          type={type}
          name={name}
          aria-label={`Other answer to ${question.question}`}
          checked={choice.other}
          onChange={(event) => {
            chooseOther(event.target.checked);
          }}
        />
        <input
          type="text"
          className="session-question-other-field"
          aria-label={`Own answer to ${question.question}`}
          placeholder="Other"
          value={choice.otherText}
          onChange={(event) => {
            const otherText = event.target.value;
            const other = otherText.trim() !== '' || choice.other;
            onChoose(
              question.multiSelect || !other
                ? { ...choice, other, otherText }
                : { ...choice, labels: [], other, otherText },
            );
          }}
        />
      </div>
    </fieldset>
  );
}

export interface SessionQuestionFormProps {
  readonly question: SessionQuestion;
  readonly about?: string | null;
  readonly onAnswer: (answers: QuestionAnswers) => Promise<void>;
  readonly onRelease: () => void;
}

export function SessionQuestionForm({
  question,
  about = null,
  onAnswer,
  onRelease,
}: SessionQuestionFormProps) {
  const [choices, setChoices] = useState<readonly Choice[]>(() =>
    question.questions.map(() => noChoice),
  );
  const [sending, setSending] = useState(false);
  const answers = question.questions.map((asked, index) =>
    answerOf(asked, choices[index] ?? noChoice),
  );
  const complete = answers.every((answer) => answer !== '');
  const submit = () => {
    if (!complete || sending) return;
    setSending(true);
    const answered = Object.fromEntries(
      question.questions.map((asked, index) => [asked.question, answers[index] ?? '']),
    );
    onAnswer(answered).catch(() => {
      setSending(false);
    });
  };
  return (
    <form
      className="session-question"
      aria-label="The session asks"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <p className="session-question-title">
        {about === null ? 'The session asks' : `The session asks about ${about}`}
      </p>
      <div className="session-question-items">
        {question.questions.map((asked, index) => (
          <QuestionField
            key={asked.question}
            name={`session-question-${String(question.id)}-${String(index)}`}
            question={asked}
            choice={choices[index] ?? noChoice}
            onChoose={(choice) => {
              setChoices(choices.map((kept, at) => (at === index ? choice : kept)));
            }}
          />
        ))}
      </div>
      <div className="session-question-actions">
        <button type="submit" className="session-question-answer" disabled={!complete || sending}>
          Answer
        </button>
        <button type="button" className="session-question-release" onClick={onRelease}>
          Answer in the terminal
        </button>
      </div>
    </form>
  );
}
