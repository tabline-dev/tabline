import type { RelayJob, RelayJobKind, RelayJobState, RelayStepState } from '@tracker/core/types';

export const outputTailLines = 40;

export type Marker =
  | { readonly kind: 'step'; readonly step: string }
  | { readonly kind: 'fail'; readonly step: string; readonly reason: string }
  | { readonly kind: 'done' };

export function markerOf(line: string): Marker | null {
  if (line === '::done') return { kind: 'done' };
  const step = /^::step (\w+)$/.exec(line);
  if (step?.[1] !== undefined) return { kind: 'step', step: step[1] };
  const fail = /^::fail (\w+) (.*)$/.exec(line);
  if (fail?.[1] !== undefined) return { kind: 'fail', step: fail[1], reason: fail[2] ?? '' };
  return null;
}

interface MutableStep {
  readonly name: string;
  state: RelayStepState;
  lines: string[];
}

export interface JobRecord {
  readonly view: () => RelayJob;
  readonly isRunning: () => boolean;
  readonly begin: (step: string) => void;
  readonly write: (text: string) => void;
  readonly fail: (reason: string, step?: string) => void;
  readonly finish: () => void;
  readonly flush: () => void;
  readonly sawDone: () => boolean;
}

export function createJobRecord(kind: RelayJobKind, names: readonly string[]): JobRecord {
  const steps: MutableStep[] = names.map((name) => ({ name, state: 'pending', lines: [] }));
  let state: RelayJobState = 'running';
  let error: string | null = null;
  let current: MutableStep | null = null;
  let partial = '';
  let done = false;

  const stepNamed = (name: string) => steps.find((step) => step.name === name) ?? null;

  const begin = (name: string) => {
    const next = stepNamed(name);
    if (state !== 'running' || next === null || next === current) return;
    for (const step of steps) {
      if (step === next) break;
      if (step.state === 'running' || step.state === 'pending') step.state = 'done';
    }
    current = next;
    next.state = 'running';
  };

  const flush = () => {
    const rest = partial;
    partial = '';
    if (rest !== '') take(rest);
  };

  const fail = (reason: string, name?: string) => {
    flush();
    if (state !== 'running') return;
    const step = (name === undefined ? null : stepNamed(name)) ?? current;
    if (step !== null) step.state = 'failed';
    state = 'failed';
    error = step === null ? reason : `${step.name}: ${reason}`;
  };

  const take = (line: string) => {
    const marker = markerOf(line);
    if (marker === null) {
      if (current === null) return;
      current.lines.push(line);
      if (current.lines.length > outputTailLines) current.lines.shift();
    } else if (marker.kind === 'step') begin(marker.step);
    else if (marker.kind === 'fail') fail(marker.reason, marker.step);
    else done = true;
  };

  return {
    view: () => ({
      kind,
      state,
      error,
      steps: steps.map((step) => ({
        name: step.name,
        state: step.state,
        output: step.lines.join('\n'),
      })),
    }),
    isRunning: () => state === 'running',
    begin,
    write: (text) => {
      const lines = (partial + text).split(/\r?\n/);
      partial = lines.pop() ?? '';
      for (const line of lines) take(line);
    },
    fail,
    flush,
    finish: () => {
      flush();
      if (state !== 'running') return;
      for (const step of steps) if (step.state === 'running') step.state = 'done';
      state = 'done';
    },
    sawDone: () => done,
  };
}
