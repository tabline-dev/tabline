import {
  cancelledJobError,
  type RelayJob,
  type RelayJobKind,
  type RelayJobState,
  type RelayStepState,
} from '@tracker/core/types';
import type { OutputStream } from './ssh.ts';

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

interface ReportedFailure {
  readonly step: MutableStep | null;
  readonly reason: string;
}

export interface JobRecord {
  readonly view: () => RelayJob;
  readonly isRunning: () => boolean;
  readonly begin: (step: string) => void;
  readonly write: (text: string, stream?: OutputStream) => void;
  readonly cancel: () => void;
  readonly fail: (reason: string, step?: string) => void;
  readonly finish: () => void;
  readonly flush: () => void;
  readonly sawDone: () => boolean;
  readonly reportedFailure: () => boolean;
}

export function createJobRecord(kind: RelayJobKind, names: readonly string[]): JobRecord {
  const steps: MutableStep[] = names.map((name) => ({ name, state: 'pending', lines: [] }));
  let state: RelayJobState = 'running';
  let error: string | null = null;
  let current: MutableStep | null = null;
  const partials: Record<OutputStream, string> = { stdout: '', stderr: '' };
  let done = false;
  let reported: ReportedFailure | null = null;

  const stepNamed = (name: string) => steps.find((step) => step.name === name) ?? null;

  const begin = (name: string) => {
    const next = stepNamed(name);
    if (state !== 'running' || reported !== null || next === null || next === current) return;
    for (const step of steps) {
      if (step === next) break;
      if (step.state === 'running' || step.state === 'pending') step.state = 'done';
    }
    current = next;
    next.state = 'running';
  };

  const flush = () => {
    for (const stream of ['stdout', 'stderr'] as const) {
      const rest = partials[stream];
      partials[stream] = '';
      if (rest !== '') take(rest);
    }
  };

  const failureOf = (reason: string, name?: string): ReportedFailure => ({
    step: (name === undefined ? null : stepNamed(name)) ?? current,
    reason,
  });

  const end = (failure: ReportedFailure) => {
    if (failure.step !== null) failure.step.state = 'failed';
    for (const step of steps) if (step.state === 'running') step.state = 'failed';
    state = 'failed';
    error = failure.step === null ? failure.reason : `${failure.step.name}: ${failure.reason}`;
  };

  const fail = (reason: string, name?: string) => {
    flush();
    if (state !== 'running') return;
    end(reported ?? failureOf(reason, name));
  };

  const report = (reason: string, name: string) => {
    if (state !== 'running' || reported !== null) return;
    reported = failureOf(reason, name);
    if (reported.step !== null) reported.step.state = 'failed';
  };

  const take = (line: string) => {
    const marker = markerOf(line);
    if (marker === null) {
      if (current === null) return;
      current.lines.push(line);
      if (current.lines.length > outputTailLines) current.lines.shift();
    } else if (marker.kind === 'step') begin(marker.step);
    else if (marker.kind === 'fail') report(marker.reason, marker.step);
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
    write: (text, stream = 'stdout') => {
      const lines = (partials[stream] + text).split(/\r?\n/);
      partials[stream] = lines.pop() ?? '';
      for (const line of lines) take(line);
    },
    cancel: () => {
      flush();
      if (state !== 'running') return;
      if (current !== null) current.state = 'failed';
      state = 'failed';
      error = cancelledJobError;
    },
    fail,
    flush,
    finish: () => {
      flush();
      if (state !== 'running') return;
      if (reported !== null) {
        end(reported);
        return;
      }
      for (const step of steps) if (step.state === 'running') step.state = 'done';
      state = 'done';
    },
    sawDone: () => done,
    reportedFailure: () => reported !== null,
  };
}
