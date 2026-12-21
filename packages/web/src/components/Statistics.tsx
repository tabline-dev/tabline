import { useEffect, useId, useRef, useState } from 'react';
import { getStatistics, saveStatisticsAllowed } from '../api/client.ts';
import { useAction } from '../api/use-action.ts';
import { useLive } from '../api/use-live.ts';
import { useModalPicker } from '../workbench/use-modal-picker.ts';
import { ActivityIcon } from './ActivityIcon.tsx';
import { SheetGrip } from './SheetGrip.tsx';
import { type WelcomeHook, WelcomeHooks } from './WelcomeHooks.tsx';

const whatIsShared =
  'Which actions you used and screens you opened, whether it worked, how long it took, the Tabline version and your operating system, under a random number. Never your cards, notes, code, folder names or Claude sessions.';
const whereItGoes = 'Statistics are kept by PostHog on servers in the EU.';

const statisticsHooks: readonly WelcomeHook[] = [
  {
    title: 'Your work stays on your computer',
    text: 'Never your cards, notes, code, folder names or Claude sessions.',
    icon: (
      <ActivityIcon>
        <rect x="4.5" y="10.5" width="15" height="10" rx="2" />
        <path d="M8 10.5V7.5a4 4 0 0 1 8 0v3" />
        <path d="M12 14.5v2" />
      </ActivityIcon>
    ),
  },
  {
    title: 'Only how the app is used',
    text: 'Actions and screens, whether they worked, how long they took, the Tabline version and your system.',
    icon: (
      <ActivityIcon>
        <path d="M4 20V4" />
        <path d="M4 20h16" />
        <path d="M8.5 16v-4" />
        <path d="M13 16V7" />
        <path d="M17.5 16v-6" />
      </ActivityIcon>
    ),
  },
  {
    title: 'No name, no email',
    text: 'Just a random number, kept by PostHog on servers in the EU.',
    icon: (
      <ActivityIcon>
        <circle cx="12" cy="8" r="3.8" />
        <path d="M4.8 20a7.2 7.2 0 0 1 9.7-6.7" />
        <path d="M16 16l4.5 4.5" />
        <path d="M20.5 16L16 20.5" />
      </ActivityIcon>
    ),
  },
];

function StatisticsQuestionDialog() {
  const [share, setShare] = useState(true);
  const titleId = useId();
  const { error, pending, perform } = useAction();
  const answer = (allowed: boolean) => {
    perform(() => saveStatisticsAllowed(allowed));
  };
  const refuse = () => {
    answer(false);
  };
  const { dialogProps } = useModalPicker(refuse);
  const shareBox = useRef<HTMLInputElement>(null);
  useEffect(() => {
    shareBox.current?.focus();
  }, []);
  return (
    <dialog {...dialogProps} className="picker welcome" aria-labelledby={titleId}>
      <SheetGrip onClose={refuse} />
      <div className="picker-body welcome-body">
        <h2 className="welcome-title" id={titleId}>
          Help us make Tabline better
        </h2>
        <p className="welcome-pitch">
          Anonymous statistics show us what works and what to fix first. It helps us a lot.
        </p>
        <WelcomeHooks hooks={statisticsHooks} />
        {error !== null && <p className="error">{error}</p>}
        <div className="welcome-footer">
          <label className="welcome-dismiss statistics-choice">
            <input
              type="checkbox"
              ref={shareBox}
              checked={share}
              disabled={pending}
              onChange={(event) => {
                setShare(event.target.checked);
              }}
            />
            Share anonymous usage statistics
          </label>
          <div className="welcome-buttons">
            <button
              type="button"
              className={share ? 'statistics-answer button-primary' : 'statistics-answer'}
              disabled={pending}
              onClick={() => {
                answer(share);
              }}
            >
              {share ? 'Share' : 'Don’t share'}
            </button>
          </div>
        </div>
        <p className="setting-note">You can change this any time in Settings, Privacy.</p>
      </div>
    </dialog>
  );
}

export function StatisticsQuestion() {
  const statistics = useLive('statistics', getStatistics);
  if (statistics.status !== 'ready') return null;
  const { available, allowed } = statistics.value;
  return available && allowed === null ? <StatisticsQuestionDialog /> : null;
}

export function StatisticsSetting() {
  const statistics = useLive('statistics', getStatistics);
  const { error, pending, perform } = useAction();
  if (statistics.status === 'loading') return null;
  if (statistics.status === 'failed') return <p className="error">{statistics.message}</p>;
  if (!statistics.value.available) {
    return <p className="setting-note">This board sends no usage statistics.</p>;
  }
  return (
    <>
      <label className="welcome-dismiss">
        <input
          type="checkbox"
          checked={statistics.value.allowed === true}
          disabled={pending}
          onChange={(event) => {
            const { checked } = event.target;
            perform(() => saveStatisticsAllowed(checked));
          }}
        />
        Share anonymous usage statistics
      </label>
      <p className="setting-note">
        {whatIsShared} {whereItGoes}
      </p>
      {error !== null && <p className="error">{error}</p>}
    </>
  );
}
