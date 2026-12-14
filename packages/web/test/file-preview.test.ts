import { describe, expect, it } from 'vitest';
import { sanitizedDocumentFragment } from '../src/workbench/document-html.ts';
import {
  blobTypeOf,
  largestReadablePreviewBytes,
  previewKindOf,
} from '../src/workbench/file-preview.ts';

function htmlOf(fragment: DocumentFragment): string {
  const holder = document.createElement('div');
  holder.append(fragment);
  return holder.innerHTML;
}

describe('choosing how to preview a file', () => {
  it('reads text and code files as text', () => {
    for (const name of ['notes.txt', 'README.md', 'data.json', 'main.tsx', 'run.sh', 'a.csv']) {
      expect(previewKindOf(name, 100)).toBe('text');
    }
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
