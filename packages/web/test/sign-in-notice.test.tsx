import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { SignInNotice } from '../src/components/SignInNotice.tsx';

describe('SignInNotice', () => {
  it('tells the user to open the link printed by trk board', () => {
    render(<SignInNotice />);
    expect(screen.getByRole('alert').textContent).toContain('link printed by trk board');
  });
});
