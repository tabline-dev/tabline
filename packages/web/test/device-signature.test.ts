import { describe, expect, it } from 'vitest';
import { authorsOfCard } from '../src/authors.ts';
import { deviceSignatureOf } from '../src/components/DeviceSignature.tsx';

const authors = authorsOfCard({ deviceNames: { 'device:3': "Anna's Pixel" } });
const signed = (addedBy: string, editedBy: string | null = null, doneBy: string | null = null) => ({
  addedBy,
  editedBy,
  doneBy,
});

describe('the signature of a paired device', () => {
  it('tells the last thing a device did to the step', () => {
    expect(deviceSignatureOf(signed('device:3'), authors)).toBe("added by Anna's Pixel");
    expect(deviceSignatureOf(signed('device:3', 'device:3'), authors)).toBe(
      "edited by Anna's Pixel",
    );
    expect(deviceSignatureOf(signed('user', null, 'device:3'), authors)).toBe(
      "done by Anna's Pixel",
    );
  });

  it('is absent for the board user, a session and the device that looks', () => {
    expect(deviceSignatureOf(signed('user', 's1', 's1'), authors)).toBeNull();
    expect(
      deviceSignatureOf(signed('device:3'), authorsOfCard({ viewedBy: 'device:3' })),
    ).toBeNull();
  });
});
