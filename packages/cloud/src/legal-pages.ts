export type PageValues = Readonly<
  Record<'OWNER_NAME' | 'OWNER_INN' | 'OWNER_EMAIL' | 'SITE_URL', string>
>;

const notSet = '[не указано]';

export function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

const allowedHref = /^(https:\/\/|mailto:|\/(?!\/)|\{\{SITE_URL\}\})/;

function inline(text: string): string {
  return escapeHtml(text)
    .replaceAll(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replaceAll(
      /\[([^\]]+)\]\(([^()\s]*(?:\([^()\s]*\)[^()\s]*)*)\)/g,
      (_, label: string, href: string) =>
        allowedHref.test(href) ? `<a href="${href}">${label}</a>` : label,
    );
}

type Block =
  | { readonly kind: 'heading'; readonly level: number; readonly text: string }
  | { readonly kind: 'paragraph'; readonly lines: string[] }
  | { readonly kind: 'quote'; readonly lines: string[] }
  | { readonly kind: 'list'; readonly ordered: boolean; readonly items: string[] };

export function renderMarkdown(markdown: string): string {
  const blocks: Block[] = [];
  for (const raw of markdown.replaceAll('\r\n', '\n').split('\n')) {
    const line = raw.trimEnd();
    const last = blocks.at(-1);
    const heading = /^(#{1,3})\s+(.*)$/.exec(line);
    const bullet = /^[-*]\s+(.*)$/.exec(line);
    const numbered = /^\d+\.\s+(.*)$/.exec(line);
    const quote = /^>\s?(.*)$/.exec(line);
    if (line.trim() === '') {
      blocks.push({ kind: 'paragraph', lines: [] });
    } else if (heading !== null) {
      blocks.push({ kind: 'heading', level: heading[1]?.length ?? 1, text: heading[2] ?? '' });
    } else if (bullet !== null || numbered !== null) {
      const ordered = numbered !== null;
      const text = (bullet ?? numbered)?.[1] ?? '';
      if (last?.kind === 'list' && last.ordered === ordered) last.items.push(text);
      else blocks.push({ kind: 'list', ordered, items: [text] });
    } else if (quote !== null) {
      if (last?.kind === 'quote') last.lines.push(quote[1] ?? '');
      else blocks.push({ kind: 'quote', lines: [quote[1] ?? ''] });
    } else if (last?.kind === 'paragraph') {
      last.lines.push(line.trim());
    } else if (last?.kind === 'list') {
      const index = last.items.length - 1;
      last.items[index] = `${last.items[index] ?? ''} ${line.trim()}`;
    } else {
      blocks.push({ kind: 'paragraph', lines: [line.trim()] });
    }
  }
  return blocks
    .flatMap((block): string[] => {
      if (block.kind === 'heading') {
        const tag = `h${String(block.level)}`;
        return [`<${tag}>${inline(block.text)}</${tag}>`];
      }
      if (block.kind === 'paragraph') {
        return block.lines.length === 0 ? [] : [`<p>${inline(block.lines.join(' '))}</p>`];
      }
      if (block.kind === 'quote') {
        return [`<blockquote><p>${inline(block.lines.join(' '))}</p></blockquote>`];
      }
      const tag = block.ordered ? 'ol' : 'ul';
      return [`<${tag}>${block.items.map((item) => `<li>${inline(item)}</li>`).join('')}</${tag}>`];
    })
    .join('\n');
}

function fillValues(html: string, values: PageValues): string {
  return html.replaceAll(
    /\{\{(OWNER_NAME|OWNER_INN|OWNER_EMAIL|SITE_URL)\}\}/g,
    (_, name: keyof PageValues) => {
      const value = values[name].trim();
      return escapeHtml(value === '' ? notSet : value);
    },
  );
}

export function legalPageHtml(markdown: string, values: PageValues): string {
  const body = fillValues(renderMarkdown(markdown), values);
  const title = /<h1>(.*?)<\/h1>/.exec(body)?.[1] ?? 'Tracker';
  return `<!DOCTYPE html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<style>body{font-family:system-ui,sans-serif;max-width:46rem;margin:2rem auto;padding:0 1rem;line-height:1.5}blockquote{margin:0 0 1rem;padding:.5rem 1rem;border-left:4px solid #c90;background:#fff8e1}</style>
</head>
<body>
${body}
</body>
</html>
`;
}
