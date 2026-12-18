import type { PastQuestion, QuestionAsker, QuestionExchange } from '@tracker/core/types';
import { Fragment, type ReactNode } from 'react';
import { dateTime } from '../time.ts';
import { LineIcon } from './LineIcon.tsx';
import { linkedText } from './ReferenceText.tsx';
import { StepQuestion } from './StepQuestion.tsx';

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
  const counted = countedQuestions(count);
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

const askerCaptions: Readonly<Record<QuestionAsker, string>> = {
  user: 'You asked',
  session: 'Session asked',
};

const missingAnswers: Readonly<Record<QuestionAsker, string>> = {
  user: "Waiting for the session's answer",
  session: 'No answer recorded',
};

interface QuestionRow {
  readonly key: string;
  readonly threadId: number;
  readonly askedBy: QuestionAsker;
  readonly askedAt: string;
  readonly exchanges: readonly QuestionExchange[];
}

function rowsOf(questions: readonly PastQuestion[]): QuestionRow[] {
  return questions.flatMap(({ id, askedBy, askedAt, exchanges }): QuestionRow[] =>
    askedBy === 'user'
      ? [{ key: `user ${String(id)}`, threadId: id, askedBy, askedAt, exchanges }]
      : exchanges.map((exchange) => ({
          key: `session ${String(id)} ${exchange.question}`,
          threadId: id,
          askedBy,
          askedAt,
          exchanges: [exchange],
        })),
  );
}

const answerers: Readonly<Record<QuestionAsker, string>> = {
  user: 'Session',
  session: 'You',
};

const askers: Readonly<Record<QuestionAsker, string>> = {
  user: 'You',
  session: 'Session',
};

function countedReplies(count: number): string {
  return count === 1 ? '1 reply' : `${String(count)} replies`;
}

function Message({ who, children }: { readonly who: string; readonly children: ReactNode }) {
  return (
    <li className="past-question-message">
      <span className="past-question-who">{who}</span>
      {children}
    </li>
  );
}

const abandonedAnswer = 'No answer: the turn ended first';

function AnswerOf({
  exchange: { answer, abandoned },
  askedBy,
}: {
  readonly exchange: QuestionExchange;
  readonly askedBy: QuestionAsker;
}) {
  return (
    <Message who={answerers[askedBy]}>
      {answer === null ? (
        <div className="muted">
          {abandoned === true ? abandonedAnswer : missingAnswers[askedBy]}
        </div>
      ) : (
        <div className="past-question-answer">{linkedText(answer, undefined) ?? answer}</div>
      )}
    </Message>
  );
}

export function PastQuestionList({
  questions,
  onReply,
}: {
  readonly questions: readonly PastQuestion[];
  readonly onReply?: (threadId: number, question: string) => Promise<void>;
}) {
  const rows = rowsOf(questions);
  return (
    <ul className="past-questions">
      {rows.map(({ key, threadId, askedBy, askedAt, exchanges }) => {
        const [first, ...replies] = exchanges;
        if (first === undefined) return null;
        const answered = exchanges.at(-1)?.answer != null;
        const replyable = onReply !== undefined && askedBy === 'user' && answered;
        return (
          <li key={key} className="past-question-tile">
            <details className="past-question" open={rows.length === 1}>
              <summary title={first.question}>
                <span className="past-question-title">{first.question}</span>
                <span className="past-question-meta">
                  {askerCaptions[askedBy]}, <time dateTime={askedAt}>{dateTime(askedAt)}</time>
                  {replies.length > 0 && `, ${countedReplies(replies.length)}`}
                </span>
              </summary>
              <ol className="past-question-messages">
                <AnswerOf exchange={first} askedBy={askedBy} />
                {replies.map((reply, index) => (
                  <Fragment key={String(index)}>
                    <Message who={askers[askedBy]}>
                      <div className="past-question-reply">{reply.question}</div>
                    </Message>
                    <AnswerOf exchange={reply} askedBy={askedBy} />
                  </Fragment>
                ))}
              </ol>
              {replyable && (
                <StepQuestion
                  label={`Reply in the thread ${first.question}`}
                  placeholder="Reply to continue this conversation"
                  staysOpen
                  onAsk={(question) => onReply(threadId, question)}
                  onClose={() => undefined}
                />
              )}
            </details>
          </li>
        );
      })}
    </ul>
  );
}
