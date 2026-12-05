import { type Reference, referenceLabel, type TextSegment } from '../workbench/references.ts';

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

export function ReferenceFlash() {
  return <span className="reference-flash" aria-hidden="true" />;
}
