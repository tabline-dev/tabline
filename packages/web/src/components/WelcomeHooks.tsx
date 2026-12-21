import type { ReactNode } from 'react';

export interface WelcomeHook {
  readonly title: string;
  readonly text: string;
  readonly icon: ReactNode;
}

export function WelcomeHooks({ hooks }: { readonly hooks: readonly WelcomeHook[] }) {
  return (
    <ul className="welcome-hooks">
      {hooks.map((hook) => (
        <li key={hook.title} className="welcome-hook">
          <span className="welcome-hook-icon">{hook.icon}</span>
          <span className="welcome-hook-text">
            <span className="welcome-hook-title">{hook.title}</span>
            <span className="welcome-hook-detail">{hook.text}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}
