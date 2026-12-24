import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const styles = readFileSync(`${import.meta.dirname}/../src/styles.css`, 'utf8');

function rulesOf(selector: string): string[] {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return Array.from(
    styles.matchAll(new RegExp(`^${escaped} \\{([^}]*)\\}`, 'gm')),
    (match) => match[1] ?? '',
  );
}

it('lets the questions and their options use the whole width of the question block', () => {
  for (const selector of [
    '.session-question-item',
    '.session-question-items',
    '.session-question-option',
  ]) {
    for (const rule of rulesOf(selector)) expect(rule).not.toMatch(/max-width/);
  }
});

it('draws a file named in a question as a link', () => {
  expect(styles).toMatch(/^\.shared-file-link,\n\.file-link \{[^}]*text-decoration: underline;/m);
});

it('keeps bullets and numbers on the lists of a Markdown answer', () => {
  expect(rulesOf('.markdown-answer ul').join('')).toContain('list-style: disc;');
  expect(rulesOf('.markdown-answer ol').join('')).toContain('list-style: decimal;');
});
