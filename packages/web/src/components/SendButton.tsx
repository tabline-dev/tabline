import type { ButtonHTMLAttributes } from 'react';

function SendIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 19V5" />
      <path d="m5.5 11.5 6.5-6.5 6.5 6.5" />
    </svg>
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
      className="compose-send"
      aria-label={label}
      title={title ?? label}
      {...rest}
    >
      <SendIcon />
    </button>
  );
}
