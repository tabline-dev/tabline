import type { TerminalAction } from './terminal-action.ts';

export type TerminalSource =
  | { readonly sessionId: string; readonly target?: undefined }
  | { readonly target: string; readonly sessionId?: undefined };

export interface TerminalState {
  readonly source: TerminalSource | null;
  readonly attempt: number;
  readonly launching: boolean;
  readonly focusPending: boolean;
}

export type TerminalEvent =
  | { readonly type: 'attach'; readonly source: TerminalSource; readonly launched: boolean }
  | { readonly type: 'action-changed'; readonly action: TerminalAction }
  | { readonly type: 'closed' }
  | { readonly type: 'focused' };

export const initialTerminalState: TerminalState = {
  source: null,
  attempt: 0,
  launching: false,
  focusPending: false,
};

export function terminalReducer(state: TerminalState, event: TerminalEvent): TerminalState {
  switch (event.type) {
    case 'attach':
      return {
        source: event.source,
        attempt: state.attempt + 1,
        launching: event.launched,
        focusPending: true,
      };
    case 'focused':
      return state.focusPending ? { ...state, focusPending: false } : state;
    case 'closed':
      return state.launching ? { ...state, launching: false } : state;
    case 'action-changed':
      return followAction(state, event.action);
  }
}

function followAction(state: TerminalState, action: TerminalAction): TerminalState {
  if (state.launching && action.kind === 'open') return { ...state, launching: false };
  return state;
}
