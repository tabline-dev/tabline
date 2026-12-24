import {
  type AskedQuestion,
  multiSelectSeparator,
  type QuestionAnswers,
  type SessionQuestion,
} from '@tracker/core/types';
import { type ReactNode, useState } from 'react';
import { type FileLinks, fileTextSegments } from '../workbench/file-links.ts';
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

function QuestionText({
  text,
  files,
}: {
  readonly text: string;
  readonly files: FileLinks | undefined;
}): ReactNode {
  const plain = (part: string) => linkedText(part, undefined) ?? part;
  if (files === undefined) return plain(text);
  const segments = fileTextSegments(text, files.find);
  let offset = 0;
  return segments.map(({ text: part, file }) => {
    const key = offset;
    offset += part.length;
    if (file === null) return <span key={key}>{plain(part)}</span>;
    return (
      <button
        key={key}
        type="button"
        className="file-link"
        aria-label={`Open ${part}`}
        title={file.path}
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          files.open(file);
        }}
      >
        {part}
      </button>
    );
  });
}

interface QuestionFieldProps {
  readonly name: string;
  readonly question: AskedQuestion;
  readonly choice: Choice;
  readonly files: FileLinks | undefined;
  readonly onChoose: (choice: Choice) => void;
}

function QuestionField({ name, question, choice, files, onChoose }: QuestionFieldProps) {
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
          <QuestionText text={question.question} files={files} />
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
              <QuestionText text={option.description} files={files} />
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
  readonly files?: FileLinks;
  readonly onAnswer: (answers: QuestionAnswers) => Promise<void>;
  readonly onRelease: () => void;
}

export function SessionQuestionForm({
  question,
  about = null,
  files,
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
            files={files}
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
