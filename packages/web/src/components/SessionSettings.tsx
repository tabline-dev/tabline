import { isSessionImageIcon } from '@tracker/core/types';
import {
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { useNarrowScreen, usePhoneScreen } from '../workbench/use-screen.ts';
import { IconLabel, icons } from './IconLabel.tsx';
import { SessionIcon } from './SessionIcon.tsx';
import { SessionIconPage } from './SessionIconPage.tsx';
import { SessionRow, SessionSettingsSection } from './SessionSettingsSection.tsx';
import { SessionSwitchRow } from './SessionSwitchRow.tsx';
import { SheetBar } from './SheetBar.tsx';

export const defaultPauseAtPercent = 80;
const lowestPauseAtPercent = 50;
const highestPauseAtPercent = 100;
const thresholdProblem = 'Choose a whole number from 50 to 100.';
const emptyNameProblem = 'A name cannot be empty.';

const viewportMargin = 8;
const popupGap = 4;

export interface SessionSettingsProps {
  readonly cardTitle: string;
  readonly autoSend: boolean;
  readonly pauseAtPercent: number | null;
  readonly pausable: boolean;
  readonly onAutoSendChange: (autoSend: boolean) => void;
  readonly onPauseAtPercentChange: (pauseAtPercent: number | null) => void;
  readonly onPauseNow: () => void;
  readonly endable: boolean;
  readonly onEndSession: () => void;
  readonly icon: string | null;
  readonly onIconChange: ((icon: string | null) => void) | null;
  readonly onRename?: ((name: string) => void) | null;
  readonly children?: ReactNode;
  readonly tourTarget?: string | null;
}

function IconFace({ icon }: { readonly icon: string }) {
  return isSessionImageIcon(icon) ? <SessionIcon icon={icon} /> : icon;
}

function thresholdOf(draft: string): number | null {
  if (!/^\d{1,3}$/.test(draft.trim())) return null;
  const value = Number(draft);
  return value >= lowestPauseAtPercent && value <= highestPauseAtPercent ? value : null;
}

function GearIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="14"
      height="14"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
    </svg>
  );
}

function placeUnderAnchor(popup: HTMLElement, toggle: HTMLElement): void {
  const anchor = toggle.closest('.editor-tab') ?? toggle;
  const anchorBox = anchor.getBoundingClientRect();
  const toggleBox = toggle.getBoundingClientRect();
  const widest = window.innerWidth - popup.offsetWidth - viewportMargin;
  const top = Math.max(anchorBox.bottom, toggleBox.bottom) + popupGap;
  popup.style.top = `${String(top)}px`;
  popup.style.maxHeight = `${String(window.innerHeight - top - viewportMargin)}px`;
  popup.style.left = `${String(Math.max(viewportMargin, Math.min(anchorBox.left, widest)))}px`;
}

export function SessionSettings({
  cardTitle,
  autoSend,
  pauseAtPercent,
  pausable,
  onAutoSendChange,
  onPauseAtPercentChange,
  onPauseNow,
  endable,
  onEndSession,
  icon,
  onIconChange,
  onRename = null,
  children,
  tourTarget = null,
}: SessionSettingsProps) {
  const phone = usePhoneScreen();
  const closable = useNarrowScreen();
  const [open, setOpen] = useState(false);
  const [confirmingEnd, setConfirmingEnd] = useState(false);
  const [iconPageOpen, setIconPageOpen] = useState(false);
  const changeIcon = useRef<HTMLButtonElement>(null);
  const iconPage = useRef<HTMLDivElement>(null);
  const endReasonId = useId();
  const endButton = useRef<HTMLButtonElement>(null);
  const cancelEnd = useRef<HTMLButtonElement>(null);
  if (confirmingEnd && (!open || !endable)) setConfirmingEnd(false);
  const [draft, setDraft] = useState(String(pauseAtPercent ?? defaultPauseAtPercent));
  const [shownThreshold, setShownThreshold] = useState(pauseAtPercent);
  const [problem, setProblem] = useState<string | null>(null);
  const hintId = useId();
  const problemId = useId();
  const pauseReasonId = useId();
  const thresholdLabelId = useId();
  const nameLabelId = useId();
  const nameProblemId = useId();
  const [nameDraft, setNameDraft] = useState(cardTitle);
  const [shownName, setShownName] = useState(cardTitle);
  const [nameProblem, setNameProblem] = useState<string | null>(null);
  if (shownName !== cardTitle) {
    setShownName(cardTitle);
    setNameDraft(cardTitle);
    setNameProblem(null);
  }
  const root = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  if (shownThreshold !== pauseAtPercent) {
    setShownThreshold(pauseAtPercent);
    if (pauseAtPercent !== null) setDraft(String(pauseAtPercent));
    setProblem(null);
  }
  useLayoutEffect(() => {
    if (!open || phone || popup.current === null || toggle.current === null) return;
    placeUnderAnchor(popup.current, toggle.current);
  }, [open, phone]);
  useEffect(() => {
    if (!open || popup.current === null) return;
    const controls = popup.current.querySelectorAll<HTMLElement>('button, input');
    [...controls].find((control) => control.closest('.session-appearance') === null)?.focus();
  }, [open]);
  const iconPageShown = open && iconPageOpen && onIconChange !== null;
  const iconPageWasShown = useRef(false);
  useLayoutEffect(() => {
    if (iconPageShown) iconPage.current?.querySelector<HTMLElement>('button')?.focus();
    else if (iconPageWasShown.current) changeIcon.current?.focus();
    iconPageWasShown.current = iconPageShown;
  }, [iconPageShown]);
  useEffect(() => {
    if (confirmingEnd) cancelEnd.current?.focus();
  }, [confirmingEnd]);
  const closeAndRefocus = () => {
    setOpen(false);
    setIconPageOpen(false);
    toggle.current?.focus();
  };
  const revertName = () => {
    setNameDraft(cardTitle);
    setNameProblem(null);
  };
  const commitName = (leaving: boolean) => {
    const name = nameDraft.trim();
    if (name === '') {
      if (leaving) revertName();
      else setNameProblem(emptyNameProblem);
      return;
    }
    setNameProblem(null);
    setNameDraft(name);
    if (name !== cardTitle) onRename?.(name);
  };
  const pauseOn = pauseAtPercent !== null;
  const commitDraft = () => {
    if (!pauseOn) return;
    const threshold = thresholdOf(draft);
    setProblem(threshold === null ? thresholdProblem : null);
    if (threshold !== null && threshold !== pauseAtPercent) onPauseAtPercentChange(threshold);
  };
  return (
    <div className="session-settings" ref={root}>
      <button
        ref={toggle}
        type="button"
        className="pane-button session-settings-toggle"
        data-tour={tourTarget ?? undefined}
        aria-label={`Session settings of ${cardTitle}`}
        title={autoSend ? 'Session settings (Auto-send is on)' : 'Session settings'}
        aria-haspopup="dialog"
        aria-expanded={open}
        tabIndex={-1}
        onClick={() => {
          setOpen(!open);
          setIconPageOpen(false);
        }}
      >
        <GearIcon />
        {autoSend && <span className="pane-button-mark" aria-hidden="true" />}
      </button>
      {open && (
        <div
          ref={popup}
          role="dialog"
          tabIndex={-1}
          aria-label="Session settings"
          className={phone ? 'session-settings-popup sheet' : 'session-settings-popup'}
          onBlur={(event) => {
            const next = event.relatedTarget;
            if (next instanceof Node && root.current?.contains(next) === true) return;
            setOpen(false);
            setIconPageOpen(false);
          }}
          onKeyDown={(event: KeyboardEvent<HTMLDivElement>) => {
            if (event.key !== 'Escape') return;
            event.preventDefault();
            event.stopPropagation();
            if (iconPageShown) setIconPageOpen(false);
            else closeAndRefocus();
          }}
        >
          <div className="session-settings-pages">
            <div
              className="session-settings-page"
              inert={iconPageShown}
              aria-hidden={iconPageShown}
            >
              {closable ? (
                <SheetBar title="Session settings" onClose={closeAndRefocus} />
              ) : (
                <p className="session-settings-heading">Session settings</p>
              )}
              {(onRename !== null || onIconChange !== null) && (
                <SessionSettingsSection
                  title="Appearance"
                  icon={icons.brush}
                  className="session-appearance"
                >
                  {onRename !== null && (
                    <SessionRow label="Name" labelId={nameLabelId}>
                      <input
                        type="text"
                        className="session-name-field"
                        aria-labelledby={nameLabelId}
                        value={nameDraft}
                        aria-invalid={nameProblem !== null}
                        aria-describedby={nameProblem === null ? undefined : nameProblemId}
                        onChange={(event) => {
                          setNameDraft(event.target.value);
                        }}
                        onBlur={() => {
                          commitName(true);
                        }}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter') {
                            event.preventDefault();
                            commitName(false);
                            return;
                          }
                          if (event.key !== 'Escape') return;
                          if (nameDraft === cardTitle && nameProblem === null) return;
                          event.preventDefault();
                          event.stopPropagation();
                          revertName();
                        }}
                      />
                    </SessionRow>
                  )}
                  {nameProblem !== null && (
                    <p id={nameProblemId} role="alert" className="error">
                      {nameProblem}
                    </p>
                  )}
                  {onIconChange !== null && (
                    <SessionRow label="Icon">
                      <button
                        ref={changeIcon}
                        type="button"
                        className="session-icon-change"
                        aria-label="Change icon"
                        onClick={() => {
                          setIconPageOpen(true);
                        }}
                      >
                        {icon === null ? 'None' : <IconFace icon={icon} />}
                      </button>
                    </SessionRow>
                  )}
                </SessionSettingsSection>
              )}
              <SessionSettingsSection title="Automation" icon={icons.bolt}>
                <SessionSwitchRow
                  label="Auto-send"
                  description="Send new steps automatically"
                  checked={autoSend}
                  onChange={onAutoSendChange}
                />
                <SessionSwitchRow
                  label="Pause when usage reaches"
                  checked={pauseOn}
                  onChange={(checked) => {
                    setProblem(null);
                    onPauseAtPercentChange(
                      checked ? (thresholdOf(draft) ?? defaultPauseAtPercent) : null,
                    );
                  }}
                />
                <SessionRow label="Pause threshold" labelId={thresholdLabelId}>
                  <span className="session-settings-threshold">
                    <input
                      type="number"
                      aria-labelledby={thresholdLabelId}
                      min={lowestPauseAtPercent}
                      max={highestPauseAtPercent}
                      step={1}
                      value={draft}
                      disabled={!pauseOn}
                      aria-invalid={problem !== null}
                      aria-describedby={problem === null ? hintId : `${problemId} ${hintId}`}
                      onChange={(event) => {
                        setDraft(event.target.value);
                      }}
                      onBlur={commitDraft}
                      onKeyDown={(event) => {
                        if (event.key !== 'Enter') return;
                        event.preventDefault();
                        commitDraft();
                      }}
                    />
                    %
                  </span>
                </SessionRow>
                {problem !== null && (
                  <p id={problemId} role="alert" className="error">
                    {problem}
                  </p>
                )}
                <p id={hintId} className="visually-hidden">
                  The session stops working when the 5-hour or 7-day usage reaches this share, and
                  the board resumes it after the reset.
                </p>
              </SessionSettingsSection>
              <SessionSettingsSection title="Session" icon={icons.power}>
                <div className="session-settings-actions">
                  <button
                    type="button"
                    className="icon-button"
                    disabled={!pausable}
                    title="Interrupt the session and pause it"
                    {...(pausable ? {} : { 'aria-describedby': pauseReasonId })}
                    onClick={() => {
                      closeAndRefocus();
                      onPauseNow();
                    }}
                  >
                    <IconLabel icon={icons.pause}>Pause now</IconLabel>
                  </button>
                  <button
                    ref={endButton}
                    type="button"
                    className="icon-button"
                    disabled={!endable}
                    title="Exit Claude Code in this session"
                    aria-expanded={confirmingEnd}
                    {...(endable ? {} : { 'aria-describedby': endReasonId })}
                    onClick={() => {
                      setConfirmingEnd(true);
                    }}
                  >
                    <IconLabel icon={icons.stop}>End session</IconLabel>
                  </button>
                </div>
                {!pausable && (
                  <p id={pauseReasonId} className="visually-hidden">
                    Pause now needs a running session.
                  </p>
                )}
                {!endable && (
                  <p id={endReasonId} className="visually-hidden">
                    End session needs a running session.
                  </p>
                )}
                {confirmingEnd && (
                  <fieldset className="session-settings-confirm">
                    <legend className="session-settings-heading">End the session?</legend>
                    <p className="session-settings-hint">
                      Claude Code exits, stopping a turn in progress. Resume brings the session back
                      with the same arguments.
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        closeAndRefocus();
                        onEndSession();
                      }}
                    >
                      Yes, end session
                    </button>
                    <button
                      ref={cancelEnd}
                      type="button"
                      onClick={() => {
                        endButton.current?.focus();
                        setConfirmingEnd(false);
                      }}
                    >
                      Cancel
                    </button>
                  </fieldset>
                )}
              </SessionSettingsSection>
              {children}
            </div>
            {onIconChange !== null && (
              <SessionIconPage
                ref={iconPage}
                shown={iconPageShown}
                icon={icon}
                onBack={() => {
                  setIconPageOpen(false);
                }}
                onChange={(next) => {
                  onIconChange(next);
                  setIconPageOpen(false);
                }}
              />
            )}
          </div>
        </div>
      )}
    </div>
  );
}
