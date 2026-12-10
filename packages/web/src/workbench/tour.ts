import type { DevicePermissions, TourState } from '@tracker/core/types';
import type { PaneName } from './pane-layout.ts';
import type { RemoteCategory, ViewName } from './view.ts';

export type TourLayout = 'desktop' | 'phone';

export type TourPlace =
  | { readonly kind: 'demo-card'; readonly pane: PaneName }
  | { readonly kind: 'view'; readonly view: ViewName }
  | { readonly kind: 'remote'; readonly category: RemoteCategory }
  | { readonly kind: 'here' };

export interface TourNavigation {
  readonly openDemoCard: (cardId: number, pane: PaneName) => void;
  readonly showView: (view: ViewName) => void;
  readonly showRemote: (category: RemoteCategory) => void;
}

export type TourInteraction = 'sends-a-step';

export type TourSetUp = 'remote-access' | 'telegram';

interface TourStopText {
  readonly target: string | null;
  readonly body: string;
  readonly beside?: string;
}

export interface TourStopDefinition {
  readonly id: string;
  readonly title: string;
  readonly place: TourPlace;
  readonly desktop: TourStopText;
  readonly phone: TourStopText | 'skipped';
  readonly interaction?: TourInteraction;
  readonly setUp?: TourSetUp;
  readonly closing?: boolean;
}

export interface TourStop {
  readonly id: string;
  readonly title: string;
  readonly body: string;
  readonly target: string | null;
  readonly beside: string | null;
  readonly place: TourPlace;
  readonly interaction: TourInteraction | null;
  readonly setUp: TourSetUp | null;
  readonly closing: boolean;
}

function same(target: string | null, body: string): TourStopText {
  return { target, body };
}

export const tourStopDefinitions: readonly TourStopDefinition[] = [
  {
    id: 'session',
    title: 'Your demo session',
    place: { kind: 'demo-card', pane: 'terminal' },
    desktop: same(
      'session-tab',
      'Each tab is a Claude Code session with its own card. This one is a stand-in: no Claude, no login, no usage.',
    ),
    phone: same(
      'session-switch',
      'Each session has its own card. Tap its name to switch sessions. This one is a stand-in: no Claude, no login, no usage.',
    ),
  },
  {
    id: 'terminal',
    title: 'The terminal',
    place: { kind: 'demo-card', pane: 'terminal' },
    desktop: same(
      'pane-terminal',
      'The live session. Type here as you would in Claude Code; it keeps running when you close the tab.',
    ),
    phone: same(
      'pane-terminal',
      'The live session. Type here as you would in Claude Code; it keeps running when you leave.',
    ),
  },
  {
    id: 'plan',
    title: 'The plan',
    place: { kind: 'demo-card', pane: 'card' },
    desktop: same(
      'pane-card',
      'The steps of the work. The session checks them off as it goes, so you see progress without reading the terminal.',
    ),
    phone: same(
      'pane-card',
      'The steps of the work. The session checks them off as it goes, so you see progress at a glance.',
    ),
  },
  {
    id: 'add-step',
    title: 'Add a step',
    place: { kind: 'demo-card', pane: 'card' },
    desktop: same(
      'add-step',
      'Write what you want done next. A step waits here until you send it.',
    ),
    phone: same('add-step', 'Write what you want done next. A step waits here until you send it.'),
  },
  {
    id: 'send-step',
    title: 'Send it to the session',
    place: { kind: 'demo-card', pane: 'card' },
    desktop: {
      ...same(
        'send-step',
        'Click the arrow to send this step. Watch the session start it, then check it off.',
      ),
      beside: 'pane-card',
    },
    phone: same(
      'send-open-steps',
      'Tap to send the open steps. Watch the session start one, then check it off.',
    ),
    interaction: 'sends-a-step',
  },
  {
    id: 'notes',
    title: 'Notes',
    place: { kind: 'demo-card', pane: 'notes' },
    desktop: same(
      'pane-notes',
      'Decisions and findings for this card. You and the session both write here, and the next session reads them.',
    ),
    phone: same(
      'pane-notes',
      'Decisions and findings for this card. You and the session both write here, and the next session reads them.',
    ),
  },
  {
    id: 'session-settings',
    title: 'Session settings',
    place: { kind: 'demo-card', pane: 'terminal' },
    desktop: same(
      'session-settings',
      'The icon, Auto-send, a pause before the usage limit, the proxy and the Telegram bot of this session.',
    ),
    phone: 'skipped',
  },
  {
    id: 'dashboard',
    title: 'Dashboard',
    place: { kind: 'view', view: 'dashboard' },
    desktop: same(
      'dashboard',
      'What got done and what waits for you, across every session of the space.',
    ),
    phone: same(
      'dashboard',
      'What got done and what waits for you, across every session of the space.',
    ),
  },
  {
    id: 'spaces',
    title: 'Spaces',
    place: { kind: 'here' },
    desktop: same(
      'space-switcher',
      'One space per project keeps its cards and sessions apart. The tour made a Tour space; switch spaces here.',
    ),
    phone: same(
      'activity-open',
      'One space per project keeps its cards and sessions apart. The tour made a Tour space; switch spaces from Open.',
    ),
  },
  {
    id: 'remote-access',
    title: 'Remote Access',
    place: { kind: 'here' },
    desktop: same(
      'activity-remote',
      'Open this board from your phone, wherever you are. Pair a device with a QR code and choose what it may see.',
    ),
    phone: same(
      'activity-remote',
      'Open this board from another phone or laptop, wherever you are. Pair it with a QR code and choose what it may see.',
    ),
    setUp: 'remote-access',
  },
  {
    id: 'telegram',
    title: 'Telegram bots',
    place: { kind: 'remote', category: 'telegram' },
    desktop: same(
      'category-telegram',
      'Every session can get its own bot. Message it from Telegram to steer the session and hear when it needs you.',
    ),
    phone: same(
      'category-telegram',
      'Every session can get its own bot. Message it from Telegram to steer the session and hear when it needs you.',
    ),
    setUp: 'telegram',
  },
  {
    id: 'done',
    title: 'You’re set',
    place: { kind: 'here' },
    desktop: same(
      null,
      'The demo stays in the Tour space until you remove it. You can take the tour again from Settings.',
    ),
    phone: same(
      null,
      'The demo stays in the Tour space until you remove it. You can take the tour again from Settings.',
    ),
    closing: true,
  },
];

export function tourStopsFor(
  layout: TourLayout,
  definitions: readonly TourStopDefinition[] = tourStopDefinitions,
): readonly TourStop[] {
  return definitions.flatMap((definition) => {
    const text = definition[layout];
    if (text === 'skipped') return [];
    return [
      {
        id: definition.id,
        title: definition.title,
        body: text.body,
        target: text.target,
        beside: text.beside ?? null,
        place: definition.place,
        interaction: definition.interaction ?? null,
        setUp: definition.setUp ?? null,
        closing: definition.closing === true,
      },
    ];
  });
}

export function offersWelcome(
  tour: TourState | null,
  permissions: DevicePermissions | null,
): boolean {
  return tour !== null && !tour.welcomeDismissed && permissions?.access === 'full';
}

export function tourTargetSelector(target: string): string {
  return `[data-tour="${target}"]`;
}
