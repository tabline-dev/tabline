import type { ReactNode } from 'react';

export type ChoiceCardShape = 'wide' | 'tile';

export interface ChoiceCardsProps<T extends string> {
  readonly name: string;
  readonly labelledBy: string;
  readonly describedBy: string;
  readonly shape: ChoiceCardShape;
  readonly options: readonly T[];
  readonly labels: Readonly<Record<T, string>>;
  readonly chosen: T;
  readonly unavailable?: T | null;
  readonly languageOf?: (option: T) => string | undefined;
  readonly previewOf: (option: T) => ReactNode;
  readonly onChoose: (option: T) => void;
}

function CheckMark() {
  return (
    <svg
      className="choice-card-check"
      width="18"
      height="18"
      viewBox="0 0 18 18"
      aria-hidden="true"
    >
      <circle cx="9" cy="9" r="9" />
      <path d="m5.5 9.2 2.3 2.3 4.7-4.8" />
    </svg>
  );
}

export function ChoiceCards<T extends string>({
  name,
  labelledBy,
  describedBy,
  shape,
  options,
  labels,
  chosen,
  unavailable = null,
  languageOf,
  previewOf,
  onChoose,
}: ChoiceCardsProps<T>) {
  return (
    <div
      className="choice-cards"
      data-shape={shape}
      role="radiogroup"
      aria-labelledby={labelledBy}
      aria-describedby={describedBy}
    >
      {options.map((option) => (
        <label key={option} className="choice-card" lang={languageOf?.(option)}>
          <input
            type="radio"
            className="choice-card-input"
            name={name}
            value={option}
            checked={option === chosen}
            disabled={option === unavailable}
            onChange={() => {
              onChoose(option);
            }}
          />
          <span className="choice-card-frame" aria-hidden="true">
            {previewOf(option)}
            <CheckMark />
          </span>
          <span className="choice-card-name">{labels[option]}</span>
        </label>
      ))}
    </div>
  );
}
