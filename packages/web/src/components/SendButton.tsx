import type { ButtonHTMLAttributes } from 'react';
import { LineIcon } from './LineIcon.tsx';

function SendIcon() {
  return (
    <LineIcon className="send-icon">
      <path d="M20.5 3.5 10.75 13.25" />
      <path d="M20.5 3.5 14.25 20.5l-3.5-7.25L3.5 9.75z" />
    </LineIcon>
  );
}

export interface SendButtonProps
  extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'type' | 'children' | 'className'> {
  readonly label: string;
}

export function SendButton({ label, title, ...rest }: SendButtonProps) {
  return (
    <button
      type="submit"
      className="compose-send compose-send-outline"
      aria-label={label}
      title={title ?? label}
      {...rest}
    >
      <SendIcon />
    </button>
  );
}
