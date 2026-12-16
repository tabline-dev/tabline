import type { PastQuestion } from '@tracker/core/types';
import { dateTime } from '../time.ts';
import { LineIcon } from './LineIcon.tsx';
import { linkedText } from './ReferenceText.tsx';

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
      title={`${counted}. ${shown ? 'Hide the questions' : 'Show the questions'}`}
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

export function PastQuestionList({ questions }: { readonly questions: readonly PastQuestion[] }) {
  const rows = questions.flatMap(({ id, askedAt, exchanges }) =>
    exchanges.map((exchange) => ({
      ...exchange,
      askedAt,
      key: `${String(id)} ${exchange.question}`,
    })),
  );
  return (
    <ul className="past-questions">
      {rows.map(({ key, question, answer, askedAt }) => (
        <li key={key}>
          <details className="past-question" open={rows.length === 1}>
            <summary title={question}>{question}</summary>
            <div className={answer === null ? 'muted' : 'past-question-answer'}>
              {answer === null ? 'No answer recorded' : (linkedText(answer, undefined) ?? answer)}
            </div>
            <time className="card-event-time" dateTime={askedAt}>
              {dateTime(askedAt)}
            </time>
          </details>
        </li>
      ))}
    </ul>
  );
}
