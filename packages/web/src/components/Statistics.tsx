import { useEffect, useId, useRef } from 'react';
import { getStatistics, saveStatisticsAllowed } from '../api/client.ts';
import { useAction } from '../api/use-action.ts';
import { useLive } from '../api/use-live.ts';
import { useModalPicker } from '../workbench/use-modal-picker.ts';
import { SheetGrip } from './SheetGrip.tsx';

const whatIsShared =
  'Which action you used, whether it worked, how long it took, the Tabline version and your operating system, under a random number. Never your cards, notes, code, folder names or Claude sessions.';
const whereItGoes = 'Statistics are kept by PostHog on servers in the EU.';

function StatisticsQuestionDialog() {
  const titleId = useId();
  const { error, pending, perform } = useAction();
  const answer = (allowed: boolean) => {
    perform(() => saveStatisticsAllowed(allowed));
  };
  const refuse = () => {
    answer(false);
  };
  const { dialogProps } = useModalPicker(refuse);
  const refuseButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    refuseButton.current?.focus();
  }, []);
  return (
    <dialog {...dialogProps} className="picker welcome" aria-labelledby={titleId}>
      <SheetGrip onClose={refuse} />
      <div className="picker-body welcome-body">
        <h2 className="welcome-title" id={titleId}>
          Share anonymous usage statistics?
        </h2>
        <p className="welcome-pitch">They show us what people use and what breaks.</p>
        <p className="welcome-pitch">{whatIsShared}</p>
        <p className="welcome-pitch">
          {whereItGoes} You can change your answer in Settings, Privacy.
        </p>
        {error !== null && <p className="error">{error}</p>}
        <div className="welcome-footer">
          <div className="welcome-buttons">
            <button type="button" ref={refuseButton} disabled={pending} onClick={refuse}>
              Don’t share
            </button>
            <button
              type="button"
              disabled={pending}
              onClick={() => {
                answer(true);
              }}
            >
              Share
            </button>
          </div>
        </div>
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
