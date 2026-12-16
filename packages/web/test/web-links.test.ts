import { describe, expect, it } from 'vitest';
import { webTextSegments } from '../src/workbench/web-links.ts';

const urlsIn = (text: string) =>
  webTextSegments(text).flatMap(({ url }) => (url === null ? [] : [url]));

describe('webTextSegments', () => {
  it('separates a web address from the text around it and keeps every character', () => {
    const text = 'Вариант 2: 440 ₽: https://shop.example/a-1/?q=1#top и ещё';
    expect(webTextSegments(text)).toEqual([
      { text: 'Вариант 2: 440 ₽: ', url: null },
      { text: 'https://shop.example/a-1/?q=1#top', url: 'https://shop.example/a-1/?q=1#top' },
      { text: ' и ещё', url: null },
    ]);
  });

  it('leaves the punctuation after an address out of it', () => {
    expect(urlsIn('See https://a.example/x, (https://b.example/y). «https://c.example»!')).toEqual([
      'https://a.example/x',
      'https://b.example/y',
      'https://c.example',
    ]);
  });

  it('keeps brackets that belong to the address', () => {
    expect(urlsIn('https://en.example/wiki/Rose_(flower)')).toEqual([
      'https://en.example/wiki/Rose_(flower)',
    ]);
  });

  it('links nothing but http and https addresses', () => {
    expect(urlsIn('javascript:alert(1) file:///etc/passwd ftp://a.example https://')).toEqual([]);
  });
});
