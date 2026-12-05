import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { legalPageHtml, renderMarkdown } from '../src/legal-pages.ts';

const owner = {
  OWNER_NAME: 'Иванов Иван Иванович',
  OWNER_INN: '771234567890',
  OWNER_EMAIL: 'owner@cloud.example',
  SITE_URL: 'https://cloud.example',
};

describe('rendering Markdown', () => {
  it('turns headings, paragraphs, lists and quotes into HTML', () => {
    expect(
      renderMarkdown(
        [
          '> Черновик',
          '',
          '# Оферта',
          '',
          '## 1. Общие положения',
          '',
          'Первая строка',
          'и её продолжение.',
          '',
          '- пункт **важный**',
          '- [сайт](https://cloud.example)',
          '',
          '1. первый',
          '2. второй',
          '',
          '### Мелкий',
        ].join('\n'),
      ),
    ).toBe(
      [
        '<blockquote><p>Черновик</p></blockquote>',
        '<h1>Оферта</h1>',
        '<h2>1. Общие положения</h2>',
        '<p>Первая строка и её продолжение.</p>',
        '<ul><li>пункт <strong>важный</strong></li><li><a href="https://cloud.example">сайт</a></li></ul>',
        '<ol><li>первый</li><li>второй</li></ol>',
        '<h3>Мелкий</h3>',
      ].join('\n'),
    );
  });

  it('escapes HTML written in the Markdown', () => {
    expect(renderMarkdown('Текст <script>alert(1)</script> & "кавычки"')).toBe(
      '<p>Текст &lt;script&gt;alert(1)&lt;/script&gt; &amp; &quot;кавычки&quot;</p>',
    );
  });

  it('keeps a link only when it goes to https, mail, the site itself or a page of it', () => {
    expect(renderMarkdown('[a](javascript:alert(1)) [b](mailto:x@y.example) [c](/privacy)')).toBe(
      '<p>a <a href="mailto:x@y.example">b</a> <a href="/privacy">c</a></p>',
    );
  });
});

describe('a legal page', () => {
  it('fills the owner details in after rendering', () => {
    const page = legalPageHtml(
      '# Оферта\n\nИсполнитель: {{OWNER_NAME}}, ИНН {{OWNER_INN}}. Пишите на [{{OWNER_EMAIL}}](mailto:{{OWNER_EMAIL}}), сайт {{SITE_URL}}.',
      owner,
    );
    expect(page).toContain('<title>Оферта</title>');
    expect(page).toContain(
      '<p>Исполнитель: Иванов Иван Иванович, ИНН 771234567890. Пишите на <a href="mailto:owner@cloud.example">owner@cloud.example</a>, сайт https://cloud.example.</p>',
    );
  });

  it('escapes the owner details so they cannot add HTML or Markdown', () => {
    const page = legalPageHtml('Исполнитель: {{OWNER_NAME}}. [почта](mailto:{{OWNER_EMAIL}})', {
      ...owner,
      OWNER_NAME: '<img src=x onerror=alert(1)> **жирно** [x](javascript:alert(1))',
      OWNER_EMAIL: 'a"onmouseover="alert(1)@x.example',
    });
    expect(page).not.toContain('<img');
    expect(page).not.toContain('<strong>');
    expect(page).not.toContain('href="javascript');
    expect(page).toContain('&lt;img src=x onerror=alert(1)&gt; **жирно** [x](javascript:alert(1))');
    expect(page).toContain('href="mailto:a&quot;onmouseover=&quot;alert(1)@x.example"');
  });

  it('marks a detail that is not set', () => {
    expect(legalPageHtml('ИНН {{OWNER_INN}}', { ...owner, OWNER_INN: '' })).toContain(
      'ИНН [не указано]',
    );
  });
});

describe('the drafts shipped with the cloud', () => {
  for (const name of ['offer', 'privacy']) {
    it(`mark the ${name} draft for review and fill every owner detail`, () => {
      const markdown = readFileSync(new URL(`../pages/${name}.md`, import.meta.url), 'utf8');
      expect(markdown.split('\n')[0]).toMatch(/^> ЧЕРНОВИК\..*проверен владельцем/);
      for (const placeholder of [
        '{{OWNER_NAME}}',
        '{{OWNER_INN}}',
        '{{OWNER_EMAIL}}',
        '{{SITE_URL}}',
      ]) {
        expect(markdown).toContain(placeholder);
      }
      const page = legalPageHtml(markdown, owner);
      expect(page).not.toMatch(/\{\{\w+\}\}/);
      expect(page).toContain('Иванов Иван Иванович');
      expect(page).toContain('href="mailto:owner@cloud.example"');
    });
  }

  it('state the periods, the trial, receipts and refunds in the offer', () => {
    const offer = readFileSync(new URL('../pages/offer.md', import.meta.url), 'utf8');
    for (const fact of [
      '1 месяц, 3 месяца или 12 месяцев',
      '14 дней',
      '«Мой налог»',
      'самозанятый',
      'Доступно сейчас',
      'Отдельных функций Pro, которые уже работают, на дату этой редакции нет',
      'Запланировано',
    ]) {
      expect(offer).toContain(fact);
    }
  });

  it('name the data the privacy policy covers', () => {
    const privacy = readFileSync(new URL('../pages/privacy.md', import.meta.url), 'utf8');
    for (const fact of [
      'Адрес электронной почты',
      'имя вашего компьютера',
      'ЮKassa',
      'Данные банковских карт оператор не получает',
      'Согласие на обработку',
      'бесплатных и в пробном периоде',
      'пункт 1 части 1 статьи 6 152-ФЗ',
    ]) {
      expect(privacy).toContain(fact);
    }
  });
});
