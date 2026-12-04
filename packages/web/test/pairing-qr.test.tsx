import { render, screen } from '@testing-library/react';
import { encode } from 'uqr';
import { describe, expect, it } from 'vitest';
import { PairingQr, qrPathOf } from '../src/components/PairingQr.tsx';

describe('the pairing QR code', () => {
  it('draws one square per dark module', () => {
    expect(
      qrPathOf([
        [true, false],
        [false, true],
      ]),
    ).toBe('M0 0h1v1h-1zM1 1h1v1h-1z');
  });

  it('draws the modules of the link inside a quiet border', () => {
    const url = 'https://tracker.example/pair#AAAAAAAAAAAAAAAAAAAAAA';
    render(<PairingQr url={url} />);
    const code = encode(url, { ecc: 'M', border: 2 });
    const image = screen.getByRole('img', { name: 'QR code of the pairing link' });
    expect(image.getAttribute('viewBox')).toBe(`0 0 ${String(code.size)} ${String(code.size)}`);
    expect(image.querySelector('path')?.getAttribute('d')).toBe(qrPathOf(code.data));
    expect(code.data[0]?.every((dark) => !dark)).toBe(true);
    expect(code.version).toBeLessThanOrEqual(5);
  });
});
