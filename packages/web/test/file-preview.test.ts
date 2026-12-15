import { describe, expect, it } from 'vitest';
import { sanitizedDocumentFragment } from '../src/workbench/document-html.ts';
import {
  blobTypeOf,
  formattedJson,
  largestReadablePreviewBytes,
  previewKindOf,
} from '../src/workbench/file-preview.ts';
import { markdownPreviewOf } from '../src/workbench/markdown-preview.ts';
import { largestPreviewedRowCount, tablePreviewOf } from '../src/workbench/table-preview.ts';

function htmlOf(fragment: DocumentFragment): string {
  const holder = document.createElement('div');
  holder.append(fragment);
  return holder.innerHTML;
}

describe('choosing how to preview a file', () => {
  it('reads text and code files as text', () => {
    for (const name of ['notes.txt', 'data.jsonl', 'main.tsx', 'run.sh', 'style.css']) {
      expect(previewKindOf(name, 100)).toBe('text');
    }
  });

  it('shows Markdown, web pages, tables and JSON in their own way', () => {
    expect(previewKindOf('README.md', 100)).toBe('markdown');
    expect(previewKindOf('report.HTML', 100)).toBe('html');
    expect(previewKindOf('a.csv', 100)).toBe('table');
    expect(previewKindOf('a.tsv', 100)).toBe('table');
    expect(previewKindOf('data.json', 100)).toBe('json');
    expect(previewKindOf('report.html', largestReadablePreviewBytes + 1)).toBe('none');
  });

  it('indents JSON and leaves broken JSON as it is', () => {
    expect(formattedJson('{"a":[1]}')).toBe('{\n  "a": [\n    1\n  ]\n}');
    expect(formattedJson('{"a":')).toBe('{"a":');
  });

  it('reads well-known extensionless text files as text', () => {
    expect(previewKindOf('Makefile', 100)).toBe('text');
    expect(previewKindOf('Dockerfile', 100)).toBe('text');
  });

  it('ignores the case of the extension', () => {
    expect(previewKindOf('PHOTO.JPG', 100)).toBe('image');
    expect(previewKindOf('Report.PDF', 100)).toBe('pdf');
  });

  it('shows images, PDFs and Word documents in their own way', () => {
    for (const name of ['a.png', 'a.jpg', 'a.jpeg', 'a.gif', 'a.webp', 'a.svg']) {
      expect(previewKindOf(name, 100)).toBe('image');
    }
    expect(previewKindOf('a.pdf', 100)).toBe('pdf');
    expect(previewKindOf('a.docx', 100)).toBe('docx');
  });

  it('offers no preview for unknown types', () => {
    expect(previewKindOf('archive.zip', 100)).toBe('none');
    expect(previewKindOf('program', 100)).toBe('none');
  });

  it('offers no preview for text and Word files over 2 MB but still shows big images', () => {
    const tooBig = largestReadablePreviewBytes + 1;
    expect(largestReadablePreviewBytes).toBe(2 * 1024 * 1024);
    expect(previewKindOf('huge.log', tooBig)).toBe('none');
    expect(previewKindOf('huge.docx', tooBig)).toBe('none');
    expect(previewKindOf('huge.png', tooBig)).toBe('image');
    expect(previewKindOf('huge.log', largestReadablePreviewBytes)).toBe('text');
  });

  it('gives images and PDFs the type the browser needs to show them', () => {
    expect(blobTypeOf('a.svg')).toBe('image/svg+xml');
    expect(blobTypeOf('a.jpg')).toBe('image/jpeg');
    expect(blobTypeOf('a.pdf')).toBe('application/pdf');
    expect(blobTypeOf('a.txt')).toBe('text/plain');
    expect(blobTypeOf('a.html')).toBe('text/plain');
  });
});

describe('reading a table', () => {
  it('splits quoted cells, whatever the delimiter', () => {
    expect(tablePreviewOf('name,note\r\nAda,"a, ""b""\nc"\r\n', 'a.csv')).toEqual({
      header: ['name', 'note'],
      rows: [['Ada', 'a, "b"\nc']],
      hiddenRowCount: 0,
    });
    expect(tablePreviewOf('a;b\n1,5;2', 'a.csv').rows).toEqual([['1,5', '2']]);
    expect(tablePreviewOf('a\tb\n1\t2', 'a.tsv').rows).toEqual([['1', '2']]);
  });

  it('shows the first 1000 rows and counts the rest', () => {
    const table = tablePreviewOf(`n\n${'1\n'.repeat(1003)}`, 'a.csv');
    expect(table.rows).toHaveLength(largestPreviewedRowCount);
    expect(table.hiddenRowCount).toBe(3);
  });
});

describe('rendering Markdown', () => {
  it('renders headings, tables, task lists and code', async () => {
    const html = htmlOf(
      await markdownPreviewOf('# Plan\n\n- [x] done\n- [ ] open\n\n|a|\n|-|\n|1|\n\n`x < y`'),
    );
    expect(html).toContain('<h1>Plan</h1>');
    expect(html).toContain('☑ done');
    expect(html).toContain('☐ open');
    expect(html).toContain('<td>1</td>');
    expect(html).toContain('<code>x &lt; y</code>');
  });

  it('opens web links in a new tab and drops scripts and script links', async () => {
    const html = htmlOf(
      await markdownPreviewOf(
        '[site](https://example.com) [bad](javascript:alert(1)) <script>alert(1)</script><b onclick="x()">b</b>',
      ),
    );
    expect(html).toContain(
      '<a href="https://example.com" target="_blank" rel="noopener noreferrer">site</a>',
    );
    expect(html).toContain('<a>bad</a>');
    expect(html).not.toContain('alert(1)');
    expect(html).toContain('<b>b</b>');
  });

  it('shows front matter as code instead of a heading', async () => {
    const html = htmlOf(await markdownPreviewOf('---\nname: skill\n---\n\nText'));
    expect(html).toContain('<pre><code>name: skill');
    expect(html).toContain('<p>Text</p>');
  });
});

describe('sanitizing a converted Word document', () => {
  it('drops script tags with their content', () => {
    expect(htmlOf(sanitizedDocumentFragment('<p>Hi<script>alert(1)</script></p>'))).toBe(
      '<p>Hi</p>',
    );
  });

  it('drops event handler and style attributes', () => {
    expect(
      htmlOf(
        sanitizedDocumentFragment(
          '<p onclick="alert(1)" style="color:red" class="x">a<strong onmouseover="x()">b</strong></p>',
        ),
      ),
    ).toBe('<p>a<strong>b</strong></p>');
  });

  it('keeps document structure: headings, lists, tables and footnote anchors', () => {
    const html =
      '<h1>T</h1><ul><li>one</li></ul><table><tbody><tr><td colspan="2">c</td></tr></tbody></table><p><a href="#footnote-1" id="footnote-ref-1">[1]</a></p>';
    expect(htmlOf(sanitizedDocumentFragment(html))).toBe(html);
  });

  it('turns links that leave the document into plain text', () => {
    expect(
      htmlOf(
        sanitizedDocumentFragment(
          '<p><a href="https://evil.example">x</a><a href="javascript:alert(1)">y</a></p>',
        ),
      ),
    ).toBe('<p><a>x</a><a>y</a></p>');
  });

  it('keeps images only from blob URLs', () => {
    expect(
      htmlOf(
        sanitizedDocumentFragment(
          '<p><img src="blob:http://localhost/1" alt="chart"><img src="https://evil.example/t.png"><img src="data:image/png;base64,AA"></p>',
        ),
      ),
    ).toBe('<p><img src="blob:http://localhost/1" alt="chart"></p>');
  });

  it('unwraps unknown elements and drops embedded content entirely', () => {
    expect(
      htmlOf(
        sanitizedDocumentFragment(
          '<div><span>kept</span><iframe src="x"></iframe><style>p{}</style><svg><circle></circle></svg><form><input></form></div>',
        ),
      ),
    ).toBe('kept');
  });
});
