import type { ReactNode } from 'react';
import {
  type Reference,
  type ReferenceLinks,
  referenceLabel,
  referenceSegments,
  type TextSegment,
} from '../workbench/references.ts';
import { webTextSegments } from '../workbench/web-links.ts';

export interface ReferenceTextProps {
  readonly segments: readonly TextSegment[];
  readonly onFollow: (reference: Reference) => void;
}

export function ReferenceText({ segments, onFollow }: ReferenceTextProps) {
  let offset = 0;
  return segments.map(({ text, reference }) => {
    const key = offset;
    offset += text.length;
    if (reference === null) return <span key={key}>{text}</span>;
    return (
      <button
        key={key}
        type="button"
        className="reference-link"
        aria-label={referenceLabel(reference)}
        onClick={(event) => {
          event.stopPropagation();
          onFollow(reference);
        }}
      >
        {text}
      </button>
    );
  });
}

function WebLink({ url }: { readonly url: string }) {
  return (
    <a
      className="web-link"
      href={url}
      target="_blank"
      rel="noreferrer"
      draggable={false}
      onClick={(event) => {
        event.stopPropagation();
      }}
    >
      {url}
    </a>
  );
}

function referencesIn(text: string, links: ReferenceLinks | undefined): ReactNode | null {
  if (links === undefined) return null;
  const segments = referenceSegments(text, links.exists);
  if (segments.every(({ reference }) => reference === null)) return null;
  return <ReferenceText segments={segments} onFollow={links.follow} />;
}

export function linkedText(text: string, links: ReferenceLinks | undefined): ReactNode | null {
  const segments = webTextSegments(text);
  if (segments.every(({ url }) => url === null)) return referencesIn(text, links);
  let offset = 0;
  return segments.map((segment) => {
    const key = offset;
    offset += segment.text.length;
    return segment.url === null ? (
      <span key={key}>{referencesIn(segment.text, links) ?? segment.text}</span>
    ) : (
      <WebLink key={key} url={segment.url} />
    );
  });
}

export function ReferenceFlash() {
  return <span className="reference-flash" aria-hidden="true" />;
}
