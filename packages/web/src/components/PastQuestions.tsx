import type { PastQuestion, QuestionAsker, QuestionExchange } from '@tracker/core/types';
import { useState } from 'react';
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

function AnswerOf({
  answer,
  askedBy,
}: {
  readonly answer: string | null;
  readonly askedBy: QuestionAsker;
}) {
  return (
    <div className={answer === null ? 'muted' : 'past-question-answer'}>
      {answer === null ? missingAnswers[askedBy] : (linkedText(answer, undefined) ?? answer)}
    </div>
  );
}

export function PastQuestionList({
  questions,
  onReply,
}: {
  readonly questions: readonly PastQuestion[];
  readonly onReply?: (threadId: number, question: string) => Promise<void>;
}) {
  const [replyingTo, setReplyingTo] = useState<string | null>(null);
  const rows = rowsOf(questions);
  return (
    <ul className="past-questions">
      {rows.map(({ key, threadId, askedBy, askedAt, exchanges }) => {
        const [first, ...replies] = exchanges;
        if (first === undefined) return null;
        const answered = exchanges.at(-1)?.answer != null;
        const replyable = onReply !== undefined && askedBy === 'user' && answered;
        return (
          <li key={key}>
            <details className="past-question" open={rows.length === 1}>
              <summary title={first.question}>{first.question}</summary>
              <AnswerOf answer={first.answer} askedBy={askedBy} />
              {replies.map((reply, index) => (
                <div key={String(index)} className="past-question-follow-up">
                  <div className="past-question-reply">{reply.question}</div>
                  <AnswerOf answer={reply.answer} askedBy={askedBy} />
                </div>
              ))}
              <span className="past-question-footer">
                <span className="card-event-time">
                  {askerCaptions[askedBy]}, <time dateTime={askedAt}>{dateTime(askedAt)}</time>
                </span>
                {replyable && replyingTo !== key && (
                  <button
                    type="button"
                    className="past-question-reply-button"
                    aria-label={`Reply to ${first.question}`}
                    onClick={() => {
                      setReplyingTo(key);
                    }}
                  >
                    <LineIcon className="past-question-reply-icon" size={12}>
                      <path d="M10 8 5 12l5 4M5 12h9a5 5 0 0 1 5 5v1" />
                    </LineIcon>
                    Reply
                  </button>
                )}
              </span>
              {replyable && replyingTo === key && (
                <StepQuestion
                  label={`Reply in the thread ${first.question}`}
                  placeholder="Reply to the session"
                  onAsk={(question) => onReply(threadId, question)}
                  onClose={() => {
                    setReplyingTo(null);
                  }}
                />
              )}
            </details>
          </li>
        );
      })}
    </ul>
  );
}
