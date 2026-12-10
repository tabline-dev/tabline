export interface Box {
  readonly top: number;
  readonly left: number;
  readonly width: number;
  readonly height: number;
}

export interface Size {
  readonly width: number;
  readonly height: number;
}

export type PopoverSide =
  | 'below'
  | 'above'
  | 'right'
  | 'left'
  | 'inside'
  | 'center'
  | 'docked-top'
  | 'docked-bottom';

export interface PopoverPlacement {
  readonly side: PopoverSide;
  readonly top: number;
  readonly left: number;
}

const cutoutPadding = 6;
const popoverGap = 12;
const viewportMargin = 12;

function clamped(value: number, lowest: number, highest: number): number {
  return Math.max(lowest, Math.min(value, Math.max(lowest, highest)));
}

export function cutoutOf(target: Box, viewport: Size): Box {
  const top = clamped(target.top - cutoutPadding, 0, viewport.height);
  const left = clamped(target.left - cutoutPadding, 0, viewport.width);
  const bottom = clamped(target.top + target.height + cutoutPadding, 0, viewport.height);
  const right = clamped(target.left + target.width + cutoutPadding, 0, viewport.width);
  return { top, left, width: right - left, height: bottom - top };
}

function dockedPlacement(
  cutout: Box,
  popover: Size,
  viewport: Size,
  left: number,
): PopoverPlacement | null {
  const bottom = cutout.top + cutout.height;
  const dockedTop = viewport.height - viewportMargin - popover.height;
  if (cutout.top + cutout.height / 2 < viewport.height / 2) {
    return dockedTop >= bottom + popoverGap
      ? { side: 'docked-bottom', top: dockedTop, left }
      : null;
  }
  return viewportMargin + popover.height + popoverGap <= cutout.top
    ? { side: 'docked-top', top: viewportMargin, left }
    : null;
}

function besidePlacement(
  column: Box,
  top: number,
  popover: Size,
  viewport: Size,
): PopoverPlacement | null {
  const right = column.left + column.width + popoverGap;
  if (right + popover.width <= viewport.width - viewportMargin) {
    return { side: 'right', top, left: right };
  }
  const left = column.left - popoverGap - popover.width;
  return left >= viewportMargin ? { side: 'left', top, left } : null;
}

export function popoverPlacement(
  cutout: Box | null,
  popover: Size,
  viewport: Size,
  docked = false,
  beside: Box | null = null,
): PopoverPlacement {
  const highestLeft = viewport.width - viewportMargin - popover.width;
  const highestTop = viewport.height - viewportMargin - popover.height;
  const centredLeft = clamped((viewport.width - popover.width) / 2, viewportMargin, highestLeft);
  if (cutout === null) {
    return {
      side: 'center',
      top: clamped((viewport.height - popover.height) / 2, viewportMargin, highestTop),
      left: centredLeft,
    };
  }
  const dockedAt = docked ? dockedPlacement(cutout, popover, viewport, centredLeft) : null;
  if (dockedAt !== null) return dockedAt;
  const bottom = cutout.top + cutout.height;
  const right = cutout.left + cutout.width;
  const alignedLeft = clamped(
    cutout.left + cutout.width / 2 - popover.width / 2,
    viewportMargin,
    highestLeft,
  );
  const alignedTop = clamped(
    cutout.top + cutout.height / 2 - popover.height / 2,
    viewportMargin,
    highestTop,
  );
  const besideAt = beside === null ? null : besidePlacement(beside, alignedTop, popover, viewport);
  if (besideAt !== null) return besideAt;
  if (bottom + popoverGap + popover.height <= viewport.height - viewportMargin) {
    return { side: 'below', top: bottom + popoverGap, left: alignedLeft };
  }
  if (cutout.top - popoverGap - popover.height >= viewportMargin) {
    return { side: 'above', top: cutout.top - popoverGap - popover.height, left: alignedLeft };
  }
  if (right + popoverGap + popover.width <= viewport.width - viewportMargin) {
    return { side: 'right', top: alignedTop, left: right + popoverGap };
  }
  if (cutout.left - popoverGap - popover.width >= viewportMargin) {
    return { side: 'left', top: alignedTop, left: cutout.left - popoverGap - popover.width };
  }
  return {
    side: 'inside',
    top: clamped(bottom - viewportMargin - popover.height, viewportMargin, highestTop),
    left: centredLeft,
  };
}
