import type { PastQuestion, PlanItem } from '@tracker/core/types';
import { dateTime } from '../time.ts';
import { LineIcon } from './LineIcon.tsx';

function countedQuestions(count: number): string {
  return count === 1 ? '1 question' : `${String(count)} questions`;
}

export function PastQuestionCount({
  stepText,
  count,
  shown,
  onShow,
}: {
  readonly stepText: string;
  readonly count: number;
  readonly shown: boolean;
  readonly onShow: (shown: boolean) => void;
}) {
  const counted = `${countedQuestions(count)} from the session`;
  return (
    <button
      type="button"
      className="substep-count past-question-count"
      aria-expanded={shown}
      aria-label={`${counted}, step ${stepText}`}
      title={`${counted}. ${shown ? 'Hide the answers' : 'Show the answers'}`}
      onClick={() => {
        onShow(!shown);
      }}
    >
      <LineIcon className="past-question-icon" size={12}>
        <path d="M4 5h16v11H10l-5 4v-4H4Z" />
      </LineIcon>
      {String(count)}
    </button>
  );
}

export function PastQuestionList({
  questions,
  steps = [],
}: {
  readonly questions: readonly PastQuestion[];
  readonly steps?: readonly PlanItem[];
}) {
  return (
    <ul className="past-questions">
      {questions.map((asked) => {
        const step = steps.find((item) => item.id === asked.itemId);
        return (
          <li key={asked.id} className="past-question">
            {step !== undefined && (
              <div className="past-question-step">{`${String(step.position)}. ${step.text}`}</div>
            )}
            {asked.exchanges.map(({ question, answer }) => (
              <div key={question} className="past-question-exchange">
                <div className="past-question-text">{question}</div>
                <div className={answer === null ? 'muted' : 'past-question-answer'}>
                  {answer ?? 'No answer recorded'}
                </div>
              </div>
            ))}
            <time className="card-event-time" dateTime={asked.askedAt}>
              {dateTime(asked.askedAt)}
            </time>
          </li>
        );
      })}
    </ul>
  );
}

export function QuestionHistory({
  questions,
  steps,
}: {
  readonly questions: readonly PastQuestion[];
  readonly steps: readonly PlanItem[];
}) {
  return (
    <details className="session-history">
      <summary>{`Questions (${String(questions.length)})`}</summary>
      {questions.length === 0 ? (
        <p className="muted">No session has asked a question on this card.</p>
      ) : (
        <PastQuestionList questions={questions} steps={steps} />
      )}
    </details>
  );
}
