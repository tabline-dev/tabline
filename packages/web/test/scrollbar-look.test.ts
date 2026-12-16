import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const styles = readFileSync(`${import.meta.dirname}/../src/styles.css`, 'utf8');

it('draws thin scrollbars without arrow buttons or a track where a mouse is used', () => {
  const start = styles.indexOf(
    '@media (hover: hover) and (pointer: fine) {\n  ::-webkit-scrollbar {',
  );
  expect(start).toBeGreaterThan(-1);
  const rules = styles.slice(start, styles.indexOf('\n}\n', start));
  expect(rules).toMatch(/::-webkit-scrollbar \{\s*width: 10px;\s*height: 10px;/);
  expect(rules).toMatch(/::-webkit-scrollbar-button \{\s*display: none;/);
  expect(rules).toContain('var(--scrollbar-thumb)');
});

it('gives Firefox the same colours without switching the drawn ones off elsewhere', () => {
  expect(styles).toMatch(
    /@supports not selector\(::-webkit-scrollbar\) \{\s*\* \{\s*scrollbar-width: thin;\s*scrollbar-color: var\(--scrollbar-thumb\) transparent;/,
  );
});
