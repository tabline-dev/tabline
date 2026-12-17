import { SheetGrip } from './SheetGrip.tsx';

export interface SheetBarProps {
  readonly title: string;
  readonly onClose: () => void;
}

export function SheetBar({ title, onClose }: SheetBarProps) {
  return (
    <>
      <SheetGrip onClose={onClose} />
      <div className="sheet-bar">
        <span className="sheet-title">{title}</span>
        <button type="button" className="sheet-close" onClick={onClose}>
          Close
        </button>
      </div>
    </>
  );
}
