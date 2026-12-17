import { useSwipeDismiss } from '../workbench/use-swipe-dismiss.ts';

export function SheetGrip({ onClose }: { readonly onClose: () => void }) {
  const swipeDismiss = useSwipeDismiss(onClose);
  return (
    <div className="sheet-grip" aria-hidden="true" {...swipeDismiss}>
      <span className="sheet-grip-handle" />
    </div>
  );
}
