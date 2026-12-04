import { describe, expect, it } from 'vitest';
import { deviceNameOf } from '../src/device-name.ts';

const iPhoneSafari =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
const iPhoneChrome =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1';
const androidChrome =
  'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
const androidFirefox = 'Mozilla/5.0 (Android 15; Mobile; rv:133.0) Gecko/133.0 Firefox/133.0';
const iPadSafari =
  'Mozilla/5.0 (iPad; CPU OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
const windowsEdge =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0';
const macSafari =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15';

describe('deviceNameOf', () => {
  it('names a phone by its kind and browser', () => {
    expect(deviceNameOf(iPhoneSafari)).toBe('iPhone Safari');
    expect(deviceNameOf(iPhoneChrome)).toBe('iPhone Chrome');
    expect(deviceNameOf(androidChrome)).toBe('Android Chrome');
    expect(deviceNameOf(androidFirefox)).toBe('Android Firefox');
  });

  it('names tablets and computers the same way', () => {
    expect(deviceNameOf(iPadSafari)).toBe('iPad Safari');
    expect(deviceNameOf(windowsEdge)).toBe('Windows Edge');
    expect(deviceNameOf(macSafari)).toBe('Mac Safari');
  });

  it('falls back to Browser when it recognises nothing', () => {
    expect(deviceNameOf('')).toBe('Browser');
    expect(deviceNameOf('curl/8.5.0')).toBe('Browser');
  });
});
