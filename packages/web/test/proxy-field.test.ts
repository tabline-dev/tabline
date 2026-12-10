import { describe, expect, it } from 'vitest';
import { proxyFieldText, proxyRequestOf } from '../src/workbench/proxy-field.ts';

describe('proxyFieldText', () => {
  it('shows a stored password as dots in the URL', () => {
    expect(
      proxyFieldText({ url: 'http://ada@proxy.lan:3128', noProxy: '', hasPassword: true }),
    ).toBe('http://ada:••••@proxy.lan:3128');
  });

  it('shows a URL without a password as it is', () => {
    expect(
      proxyFieldText({ url: 'http://ada@proxy.lan:3128', noProxy: '', hasPassword: false }),
    ).toBe('http://ada@proxy.lan:3128');
    expect(proxyFieldText({ url: 'https://proxy.lan', noProxy: '', hasPassword: false })).toBe(
      'https://proxy.lan',
    );
  });
});

describe('proxyRequestOf', () => {
  it('asks to keep the stored password while the dots stay in the URL', () => {
    expect(proxyRequestOf('http://ada:••••@other.lan:8080', 'localhost')).toEqual({
      url: 'http://ada@other.lan:8080',
      noProxy: 'localhost',
      keepPassword: true,
    });
  });

  it('sends a typed password or no password as it is', () => {
    expect(proxyRequestOf('http://ada:fresh@proxy.lan:3128', '')).toEqual({
      url: 'http://ada:fresh@proxy.lan:3128',
      noProxy: '',
      keepPassword: false,
    });
    expect(proxyRequestOf(' http://proxy.lan:3128 ', '')).toEqual({
      url: 'http://proxy.lan:3128',
      noProxy: '',
      keepPassword: false,
    });
  });
});
