import type { BotMenuCommand, BotProfileQueue } from '@tracker/core/types';
import { useEffect, useId, useState } from 'react';
import {
  type BotProfileState,
  fetchBotAvatar,
  getBotProfile,
  removeBotAvatar,
  saveBotProfile,
  uploadBotAvatar,
} from '../api/client.ts';
import { messageOf, useAction } from '../api/use-action.ts';

export const descriptionLimit = 512;
export const aboutLimit = 120;
export const commandLimit = 20;
export const avatarSizeLimit = 5 * 1024 * 1024;
export const avatarProblem = 'Choose a PNG or JPEG image of at most 5 MB.';
const queuePollMs = 5000;

type Problems = Readonly<Record<string, string>>;

interface EditedCommand extends BotMenuCommand {
  readonly key: number;
}

let nextCommandKey = 0;

function editedCommand(command: BotMenuCommand): EditedCommand {
  nextCommandKey += 1;
  return { ...command, key: nextCommandKey };
}

export function queueLine(queue: BotProfileQueue): string {
  switch (queue.state) {
    case 'up-to-date':
      return 'All bots are up to date';
    case 'updating':
      return `Updating ${String(queue.bots)} ${queue.bots === 1 ? 'bot' : 'bots'}…`;
    case 'waiting':
      return `Waiting ${String(queue.waitSeconds ?? 0)} s: BotFather asked to slow down`;
  }
}

function Problem({ id, text }: { readonly id: string; readonly text: string | undefined }) {
  return text === undefined ? null : (
    <p id={id} role="alert" className="error">
      {text}
    </p>
  );
}

function CountedText({
  label,
  value,
  limit,
  problem,
  onChange,
}: {
  readonly label: string;
  readonly value: string;
  readonly limit: number;
  readonly problem: string | undefined;
  readonly onChange: (value: string) => void;
}) {
  const counterId = useId();
  const problemId = useId();
  return (
    <div className="telegram-field">
      <label>
        {label}
        <textarea
          value={value}
          rows={3}
          aria-invalid={problem !== undefined}
          aria-describedby={problem === undefined ? counterId : `${problemId} ${counterId}`}
          onChange={(event) => {
            onChange(event.target.value);
          }}
        />
      </label>
      <p id={counterId} className={value.length > limit ? 'error' : 'muted'}>
        {`${String(value.length)} / ${String(limit)}`}
      </p>
      <Problem id={problemId} text={problem} />
    </div>
  );
}

function AvatarField({
  hasAvatar,
  onState,
}: {
  readonly hasAvatar: boolean;
  readonly onState: (state: BotProfileState) => void;
}) {
  const [preview, setPreview] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const { error, pending, perform } = useAction();
  useEffect(() => {
    if (!hasAvatar) return;
    let current = true;
    let url: string | null = null;
    fetchBotAvatar()
      .then((image) => {
        if (!current || image === null) return;
        url = URL.createObjectURL(image);
        setPreview(url);
      })
      .catch(() => undefined);
    return () => {
      current = false;
      if (url !== null) URL.revokeObjectURL(url);
    };
  }, [hasAvatar]);
  return (
    <div className="telegram-field">
      <span>Avatar</span>
      {hasAvatar && preview !== null && (
        <img className="bot-avatar-preview" src={preview} alt="Bot avatar" />
      )}
      <input
        type="file"
        aria-label="Avatar image"
        accept="image/png,image/jpeg"
        disabled={pending}
        onChange={(event) => {
          const image = event.target.files?.[0];
          event.target.value = '';
          if (image === undefined) return;
          const fits =
            (image.type === 'image/png' || image.type === 'image/jpeg') &&
            image.size <= avatarSizeLimit;
          setProblem(fits ? null : avatarProblem);
          if (fits)
            perform(async () => {
              onState(await uploadBotAvatar(image));
            });
        }}
      />
      {hasAvatar && (
        <button
          type="button"
          disabled={pending}
          onClick={() => {
            perform(async () => {
              onState(await removeBotAvatar());
            });
          }}
        >
          Remove
        </button>
      )}
      {(problem ?? error) !== null && (
        <p role="alert" className="error">
          {problem ?? error}
        </p>
      )}
    </div>
  );
}

function CommandRows({
  commands,
  problems,
  onChange,
}: {
  readonly commands: readonly EditedCommand[];
  readonly problems: Problems;
  readonly onChange: (commands: readonly EditedCommand[]) => void;
}) {
  const change = (index: number, changes: Partial<BotMenuCommand>) => {
    onChange(commands.map((row, at) => (at === index ? { ...row, ...changes } : row)));
  };
  return (
    <fieldset className="bot-commands">
      <legend>Command menu</legend>
      {commands.map((row, index) => {
        const number = String(index + 1);
        return (
          <div className="bot-command-row" key={row.key}>
            <input
              aria-label={`Command ${number}`}
              value={row.command}
              onChange={(event) => {
                change(index, { command: event.target.value });
              }}
            />
            <input
              aria-label={`Description of command ${number}`}
              value={row.description}
              onChange={(event) => {
                change(index, { description: event.target.value });
              }}
            />
            <button
              type="button"
              aria-label={`Remove command ${number}`}
              onClick={() => {
                onChange(commands.filter((_row, at) => at !== index));
              }}
            >
              ×
            </button>
            <Problem
              id={`command-${number}-problem`}
              text={problems[`commands.${String(index)}.command`]}
            />
            <Problem
              id={`command-${number}-description-problem`}
              text={problems[`commands.${String(index)}.description`]}
            />
          </div>
        );
      })}
      <button
        type="button"
        disabled={commands.length >= commandLimit}
        onClick={() => {
          onChange([...commands, editedCommand({ command: '', description: '' })]);
        }}
      >
        Add command
      </button>
      <Problem id="commands-problem" text={problems['commands']} />
    </fieldset>
  );
}

function QueueState({ queue }: { readonly queue: BotProfileQueue }) {
  return (
    <div className="bot-profile-queue" role="status">
      <p className="muted">{queueLine(queue)}</p>
      {queue.failures.map((failure) => (
        <p key={failure.username} className="error">
          {`@${failure.username}: ${failure.reason}`}
        </p>
      ))}
    </div>
  );
}

export function BotProfileSetting() {
  const [state, setState] = useState<BotProfileState | null>(null);
  const [nameTemplate, setNameTemplate] = useState('');
  const [description, setDescription] = useState('');
  const [about, setAbout] = useState('');
  const [commands, setCommands] = useState<readonly EditedCommand[]>([]);
  const [problems, setProblems] = useState<Problems>({});
  const [loadError, setLoadError] = useState<string | null>(null);
  const { error, pending, perform } = useAction();
  const nameHintId = useId();
  const nameProblemId = useId();
  useEffect(() => {
    let current = true;
    getBotProfile()
      .then((loaded) => {
        if (!current) return;
        setState(loaded);
        setNameTemplate(loaded.profile.nameTemplate);
        setDescription(loaded.profile.description);
        setAbout(loaded.profile.about);
        setCommands(loaded.profile.commands.map(editedCommand));
      })
      .catch((cause: unknown) => {
        if (current) setLoadError(messageOf(cause));
      });
    const timer = setInterval(() => {
      getBotProfile()
        .then((loaded) => {
          if (current)
            setState((shown) => (shown === null ? shown : { ...shown, queue: loaded.queue }));
        })
        .catch(() => undefined);
    }, queuePollMs);
    return () => {
      current = false;
      clearInterval(timer);
    };
  }, []);
  if (state === null) {
    return loadError === null ? null : (
      <p role="alert" className="error">
        {loadError}
      </p>
    );
  }
  return (
    <form
      className="telegram-form"
      aria-label="Bot profile"
      onSubmit={(event) => {
        event.preventDefault();
        perform(async () => {
          const saved = await saveBotProfile({
            nameTemplate,
            description,
            about,
            commands: commands.map(({ command, description: text }) => ({
              command,
              description: text,
            })),
          });
          if (saved.kind === 'refused') {
            setProblems(saved.problems);
            return;
          }
          setProblems({});
          setState(saved.state);
          setCommands(saved.state.profile.commands.map(editedCommand));
        });
      }}
    >
      <p className="session-settings-heading">Bot profile</p>
      <div className="telegram-field">
        <label>
          Bot name
          <input
            value={nameTemplate}
            aria-invalid={problems['nameTemplate'] !== undefined}
            aria-describedby={
              problems['nameTemplate'] === undefined ? nameHintId : `${nameProblemId} ${nameHintId}`
            }
            onChange={(event) => {
              setNameTemplate(event.target.value);
            }}
          />
        </label>
        <p id={nameHintId} className="muted">
          {'{session}'} stands for the session title, or its folder name. Telegram keeps 64
          characters.
        </p>
        <Problem id={nameProblemId} text={problems['nameTemplate']} />
      </div>
      <CountedText
        label="Description"
        value={description}
        limit={descriptionLimit}
        problem={problems['description']}
        onChange={setDescription}
      />
      <CountedText
        label="About"
        value={about}
        limit={aboutLimit}
        problem={problems['about']}
        onChange={setAbout}
      />
      <AvatarField hasAvatar={state.profile.avatar !== null} onState={setState} />
      <CommandRows commands={commands} problems={problems} onChange={setCommands} />
      <button type="submit" disabled={pending}>
        Save profile
      </button>
      {error !== null && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      <QueueState queue={state.queue} />
    </form>
  );
}
