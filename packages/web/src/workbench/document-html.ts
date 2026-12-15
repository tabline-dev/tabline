const keptElements = new Set([
  'p',
  'br',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'strong',
  'b',
  'em',
  'i',
  'u',
  's',
  'del',
  'sub',
  'sup',
  'ul',
  'ol',
  'li',
  'table',
  'thead',
  'tbody',
  'tfoot',
  'tr',
  'td',
  'th',
  'blockquote',
  'pre',
  'code',
  'hr',
  'a',
  'img',
]);

const droppedElements = new Set([
  'script',
  'style',
  'iframe',
  'frame',
  'frameset',
  'object',
  'embed',
  'applet',
  'svg',
  'math',
  'form',
  'input',
  'button',
  'select',
  'textarea',
  'noscript',
  'template',
  'link',
  'meta',
  'base',
  'title',
  'video',
  'audio',
  'source',
  'track',
  'canvas',
]);

const blobSource = /^blob:/;
const anchorName = /^[\w-]+$/;
const anchorTarget = /^#[\w-]+$/;
const cellSpan = /^[1-9][0-9]?$/;

const webLink = /^(?:https?:\/\/|mailto:)/i;

export interface SanitizingOptions {
  readonly keepsWebLinks?: boolean;
}

function keptAttributesOf(source: Element, options: SanitizingOptions): [string, string][] {
  const tag = source.localName;
  const kept: [string, string][] = [];
  const href = source.getAttribute('href');
  if (tag === 'a' && href !== null && anchorTarget.test(href)) kept.push(['href', href]);
  if (tag === 'a' && href !== null && options.keepsWebLinks === true && webLink.test(href)) {
    kept.push(['href', href], ['target', '_blank'], ['rel', 'noopener noreferrer']);
  }
  const id = source.getAttribute('id');
  if (tag === 'a' && id !== null && anchorName.test(id)) kept.push(['id', id]);
  if (tag === 'img') {
    const alt = source.getAttribute('alt');
    if (alt !== null) kept.push(['alt', alt]);
  }
  if (tag === 'td' || tag === 'th') {
    for (const span of ['colspan', 'rowspan']) {
      const value = source.getAttribute(span);
      if (value !== null && cellSpan.test(value)) kept.push([span, value]);
    }
  }
  return kept;
}

function copiedChildrenOf(source: Node, into: Node, options: SanitizingOptions): void {
  for (const child of Array.from(source.childNodes)) {
    if (child.nodeType === Node.TEXT_NODE) {
      into.appendChild(document.createTextNode(child.textContent ?? ''));
    } else if (child instanceof Element) {
      copyElement(child, into, options);
    }
  }
}

function copyElement(source: Element, into: Node, options: SanitizingOptions): void {
  const tag = source.localName;
  if (droppedElements.has(tag) || source.namespaceURI !== 'http://www.w3.org/1999/xhtml') return;
  if (!keptElements.has(tag)) {
    copiedChildrenOf(source, into, options);
    return;
  }
  if (tag === 'img') {
    const src = source.getAttribute('src');
    if (src === null || !blobSource.test(src)) return;
    const image = document.createElement('img');
    image.setAttribute('src', src);
    for (const [name, value] of keptAttributesOf(source, options)) image.setAttribute(name, value);
    into.appendChild(image);
    return;
  }
  const copy = document.createElement(tag);
  for (const [name, value] of keptAttributesOf(source, options)) copy.setAttribute(name, value);
  copiedChildrenOf(source, copy, options);
  into.appendChild(copy);
}

export function sanitizedDocumentFragment(
  html: string,
  options: SanitizingOptions = {},
): DocumentFragment {
  const parsed = new DOMParser().parseFromString(html, 'text/html');
  const fragment = document.createDocumentFragment();
  copiedChildrenOf(parsed.body, fragment, options);
  return fragment;
}
