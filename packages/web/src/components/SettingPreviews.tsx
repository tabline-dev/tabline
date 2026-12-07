import type { CSSProperties } from 'react';
import {
  type ScrollSpeed,
  scrollSpeedMultipliers,
  type TextSize,
  type Theme,
  textSizePixels,
} from '../workbench/appearance.ts';
import type { DictationLanguage } from '../workbench/dictation.ts';
import { LineIcon } from './LineIcon.tsx';

function ThemeLook({ look }: { readonly look: Exclude<Theme, 'system'> }) {
  return (
    <span className="theme-preview" data-look={look}>
      <span className="theme-preview-side">
        <span className="theme-preview-dots" />
        <span className="theme-preview-line" />
        <span className="theme-preview-line" />
        <span className="theme-preview-line" />
      </span>
      <span className="theme-preview-main">
        <span className="theme-preview-head">
          <span className="theme-preview-line" />
          <span className="theme-preview-accent" />
        </span>
        <span className="theme-preview-block" />
      </span>
    </span>
  );
}

export function ThemePreview({ theme }: { readonly theme: Theme }) {
  if (theme !== 'system') return <ThemeLook look={theme} />;
  return (
    <span className="theme-preview-split">
      <ThemeLook look="light" />
      <ThemeLook look="dark" />
    </span>
  );
}

const sampleScale = 1.5;

export function TextSizePreview({ size }: { readonly size: TextSize }) {
  const pixels = textSizePixels[size];
  return (
    <span className="text-size-preview">
      <span className="text-size-sample" style={{ fontSize: `${String(pixels * sampleScale)}px` }}>
        Aa
      </span>
      <span className="text-size-lines" style={{ width: `${String(pixels * 2.5)}px` }}>
        <span className="text-size-line" />
        <span className="text-size-line text-size-line-short" />
      </span>
    </span>
  );
}

export interface TerminalColors {
  readonly background: string;
  readonly foreground: string;
  readonly palette: readonly string[];
}

export const xtermDefaultColors: TerminalColors = {
  background: '#000000',
  foreground: '#ffffff',
  palette: ['#cc0000', '#4e9a06', '#c4a000', '#3465a4', '#75507b', '#06989a'],
};

export const unknownTerminalColors: TerminalColors = {
  background: 'var(--surface-sunk)',
  foreground: 'var(--muted)',
  palette: [
    'var(--line)',
    'var(--line)',
    'var(--line)',
    'var(--line)',
    'var(--line)',
    'var(--line)',
  ],
};

export function TerminalPreview({ colors }: { readonly colors: TerminalColors }) {
  const style = {
    '--preview-terminal-background': colors.background,
    '--preview-terminal-foreground': colors.foreground,
  } as CSSProperties;
  return (
    <span className="terminal-preview" style={style}>
      <span className="terminal-preview-line">
        <span className="terminal-preview-prompt">$</span> claude
      </span>
      <span className="terminal-preview-palette">
        {colors.palette.map((color, index) => (
          <span
            key={`${String(index)}-${color}`}
            className="terminal-preview-swatch"
            style={{ background: color }}
          />
        ))}
      </span>
      <span className="terminal-preview-line">
        <span className="terminal-preview-prompt">›</span>
        <span className="terminal-preview-cursor" />
      </span>
    </span>
  );
}

export function ScrollSpeedPreview({ speed }: { readonly speed: ScrollSpeed }) {
  const reach = 6 + 12 * scrollSpeedMultipliers[speed];
  const end = 8 + reach;
  return (
    <span className="scroll-speed-preview">
      <svg
        viewBox="0 0 64 40"
        width="64"
        height="40"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <rect x="8" y="8" width="14" height="22" rx="7" />
        <path d="M15 12.5v4.5" />
        <path
          className="scroll-speed-arrow"
          d={`M40 8V${String(end)}M35.5 ${String(end - 4.5)}l4.5 4.5 4.5-4.5`}
        />
        <path className="scroll-speed-track" d="M50 6v28" />
      </svg>
    </span>
  );
}

export function DictationPreview({ language }: { readonly language: DictationLanguage }) {
  if (language === 'browser') {
    return (
      <span className="dictation-preview">
        <LineIcon className="dictation-preview-icon" size={28}>
          <circle cx="12" cy="12" r="8.5" />
          <path d="M3.5 12h17M12 3.5c2.4 2.4 3.5 5.3 3.5 8.5s-1.1 6.1-3.5 8.5c-2.4-2.4-3.5-5.3-3.5-8.5S9.6 5.9 12 3.5Z" />
        </LineIcon>
      </span>
    );
  }
  return (
    <span className="dictation-preview">
      <span className="dictation-preview-glyph">{language === 'ru-RU' ? 'Яя' : 'Aa'}</span>
    </span>
  );
}
