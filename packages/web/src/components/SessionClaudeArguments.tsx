import { formatClaudeArguments, parseClaudeArguments } from '@tracker/core/claude-arguments';
import { useId, useState } from 'react';
import { setSessionClaudeArgs } from '../api/client.ts';
import { useAction } from '../api/use-action.ts';
import { SessionSettingsSection } from './SessionSettingsSection.tsx';

export const claudeArgumentsTakeEffect =
  'Applies the next time the session starts (Restart / Resume).';
export const unknownClaudeArguments =
  'The board does not know the arguments this session started with.';

export interface SessionClaudeArgumentsProps {
  readonly sessionId: string;
  readonly claudeArgs: readonly string[] | null;
}

function textOf(claudeArgs: readonly string[] | null): string {
  return claudeArgs === null ? '' : formatClaudeArguments(claudeArgs);
}

export function SessionClaudeArguments({ sessionId, claudeArgs }: SessionClaudeArgumentsProps) {
  const stored = textOf(claudeArgs);
  const [draft, setDraft] = useState(stored);
  const [shownStored, setShownStored] = useState(stored);
  const { error, pending, perform } = useAction();
  const hintId = useId();
  const problemId = useId();
  const titleId = useId();
  if (shownStored !== stored) {
    setShownStored(stored);
    setDraft(stored);
  }
  const reading = parseClaudeArguments(draft);
  const changed = draft !== stored || claudeArgs === null;
  const save = () => {
    if (!reading.ok || !changed || pending) return;
    const { args } = reading;
    perform(() => setSessionClaudeArgs(sessionId, args));
  };
  return (
    <SessionSettingsSection title="Claude arguments" titleId={titleId}>
      <input
        className="session-arguments-input"
        value={draft}
        spellCheck={false}
        autoCapitalize="off"
        autoCorrect="off"
        placeholder="--model opus --permission-mode plan"
        aria-labelledby={titleId}
        aria-invalid={!reading.ok}
        aria-describedby={reading.ok ? hintId : `${problemId} ${hintId}`}
        onChange={(event) => {
          setDraft(event.target.value);
        }}
        onKeyDown={(event) => {
          if (event.key !== 'Enter') return;
          event.preventDefault();
          save();
        }}
      />
      {!reading.ok && (
        <p id={problemId} className="error">
          {reading.error}
        </p>
      )}
      <div className="session-settings-footer">
        <p id={hintId} className="session-settings-hint">
          {claudeArgs === null
            ? `${unknownClaudeArguments} ${claudeArgumentsTakeEffect}`
            : claudeArgumentsTakeEffect}
        </p>
        <button type="button" disabled={!reading.ok || !changed || pending} onClick={save}>
          Save arguments
        </button>
      </div>
      {error !== null && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
    </SessionSettingsSection>
  );
}
