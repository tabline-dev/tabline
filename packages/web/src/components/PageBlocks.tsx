import { createContext, type ReactNode } from 'react';
import type { PageBlockName } from '../workbench/page-layouts.ts';
import { ActivityIcon } from './ActivityIcon.tsx';
import type { PaneSpot } from './PaneControls.tsx';
import type { SwitchedPane } from './PaneSwitch.tsx';

export type { PageBlockName };

const pageBlocks: Readonly<
  Record<PageBlockName, { readonly title: string; readonly icon: ReactNode }>
> = {
  connection: {
    title: 'Connection',
    icon: (
      <>
        <circle cx="12" cy="12" r="8.5" />
        <path d="M3.5 12h17M12 3.5c5 5 5 12 0 17M12 3.5c-5 5-5 12 0 17" />
      </>
    ),
  },
  server: {
    title: 'Server',
    icon: (
      <>
        <rect x="3.5" y="4.5" width="17" height="6.5" rx="1.5" />
        <rect x="3.5" y="13" width="17" height="6.5" rx="1.5" />
        <path d="M7 7.75h.01M7 16.25h.01" />
      </>
    ),
  },
  devices: {
    title: 'Devices',
    icon: (
      <>
        <rect x="7" y="3" width="10" height="18" rx="2" />
        <path d="M11 18h2" />
      </>
    ),
  },
  account: {
    title: 'Telegram account',
    icon: (
      <>
        <path d="M20.5 3.5 3.5 10.5l6.5 3 3 6.5Z" />
        <path d="M20.5 3.5 10 13.5" />
      </>
    ),
  },
  'session-bots': {
    title: 'Session bots',
    icon: (
      <>
        <rect x="4.5" y="8" width="15" height="12" rx="3" />
        <path d="M12 8V4M9.5 13v1.5M14.5 13v1.5" />
      </>
    ),
  },
  'reply-instructions': {
    title: 'Reply instructions',
    icon: (
      <>
        <path d="M4 5h16v11.5h-9L7 20v-3.5H4z" />
        <path d="M8 9h8M8 12.5h5" />
      </>
    ),
  },
  'bot-profile': {
    title: 'Bot profile',
    icon: (
      <>
        <rect x="3.5" y="5" width="17" height="14" rx="2" />
        <circle cx="9" cy="10.5" r="2" />
        <path d="M5.8 16c.6-1.7 1.7-2.5 3.2-2.5s2.6.8 3.2 2.5M15 10h3M15 13.5h3" />
      </>
    ),
  },
};

export function switchedBlocks(
  names: readonly PageBlockName[],
): readonly SwitchedPane<PageBlockName>[] {
  return names.map((name) => ({
    name,
    title: pageBlocks[name].title,
    icon: <ActivityIcon>{pageBlocks[name].icon}</ActivityIcon>,
  }));
}

export const pageBlockTitles: Readonly<Record<PageBlockName, string>> = {
  connection: pageBlocks.connection.title,
  server: pageBlocks.server.title,
  devices: pageBlocks.devices.title,
  account: pageBlocks.account.title,
  'session-bots': pageBlocks['session-bots'].title,
  'reply-instructions': pageBlocks['reply-instructions'].title,
  'bot-profile': pageBlocks['bot-profile'].title,
};

export interface PageBlocksShown {
  readonly only: PageBlockName | null;
  readonly spotOf: ((block: PageBlockName) => PaneSpot) | null;
}

export const ShownPageBlocks = createContext<PageBlocksShown>({ only: null, spotOf: null });
