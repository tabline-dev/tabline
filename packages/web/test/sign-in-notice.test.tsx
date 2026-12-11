import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { NotPairedNotice, SignInNotice } from '../src/components/SignInNotice.tsx';

describe('SignInNotice', () => {
  it('tells the user to open the link printed by trk board', () => {
    render(<SignInNotice />);
    expect(screen.getByRole('alert').textContent).toContain('link printed by trk board');
  });
});

describe('NotPairedNotice', () => {
  it('tells a remote device it is no longer paired and how to pair again', () => {
    render(<NotPairedNotice />);
    const notice = screen.getByRole('alert').textContent;
    expect(notice).toContain('This device is not paired with the board any more');
    expect(notice).toContain("ask the board's owner for a new link");
    expect(notice).toContain('Remote → Remote access');
  });
});
