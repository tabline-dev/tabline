import type { ReactNode } from 'react';
import type { SettingsCategory } from '../workbench/view.ts';
import { LineIcon } from './LineIcon.tsx';

function CategoryIcon({ children }: { readonly children: ReactNode }) {
  return (
    <LineIcon className="category-icon" size={18}>
      {children}
    </LineIcon>
  );
}

export const settingsCategoryIcons: Readonly<Record<SettingsCategory, ReactNode>> = {
  appearance: (
    <CategoryIcon>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 3.5v17" />
      <path d="M12 3.5a8.5 8.5 0 0 1 0 17Z" fill="currentColor" stroke="none" />
    </CategoryIcon>
  ),
  notifications: (
    <CategoryIcon>
      <path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15Z" />
      <path d="M10 21h4" />
    </CategoryIcon>
  ),
  'launch-profiles': (
    <CategoryIcon>
      <rect x="3.5" y="4.5" width="17" height="15" rx="2" />
      <path d="m7.5 9.5 3 2.5-3 2.5M12.5 15h4" />
    </CategoryIcon>
  ),
  network: (
    <CategoryIcon>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M3.5 12h17" />
      <path d="M12 3.5c2.5 2.4 3.5 5.2 3.5 8.5s-1 6.1-3.5 8.5c-2.5-2.4-3.5-5.2-3.5-8.5s1-6.1 3.5-8.5Z" />
    </CategoryIcon>
  ),
  spaces: (
    <CategoryIcon>
      <path d="m12 3.5 8.5 4.5-8.5 4.5L3.5 8Z" />
      <path d="m3.5 12 8.5 4.5 8.5-4.5" />
      <path d="m3.5 16 8.5 4.5 8.5-4.5" />
    </CategoryIcon>
  ),
  states: (
    <CategoryIcon>
      <circle cx="6.5" cy="6.5" r="2.5" />
      <circle cx="6.5" cy="17.5" r="2.5" />
      <path d="M12 6.5h8.5M12 17.5h8.5" />
    </CategoryIcon>
  ),
  layout: (
    <CategoryIcon>
      <rect x="3.5" y="4.5" width="17" height="15" rx="2" />
      <path d="M10 4.5v15M10 12h10.5" />
    </CategoryIcon>
  ),
  privacy: (
    <CategoryIcon>
      <path d="M12 3.5 5 6v5.5c0 4.3 2.9 7.4 7 9 4.1-1.6 7-4.7 7-9V6Z" />
      <path d="m9 12 2.2 2.2L15 10.4" />
    </CategoryIcon>
  ),
  shortcuts: (
    <CategoryIcon>
      <rect x="2.5" y="6" width="19" height="12" rx="2" />
      <path d="M6 9.5h.01M9.5 9.5h.01M13 9.5h.01M16.5 9.5h.01M6 12.5h.01M18 12.5h.01M8.5 15h7" />
    </CategoryIcon>
  ),
};
