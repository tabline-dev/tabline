import { describe, expect, it } from 'vitest';
import { cutoutOf, popoverPlacement } from '../src/workbench/tour-placement.ts';

const viewport = { width: 1440, height: 900 };
const popover = { width: 340, height: 180 };

describe('the tour cutout', () => {
  it('pads the target and stays inside the viewport', () => {
    expect(cutoutOf({ top: 100, left: 200, width: 120, height: 40 }, viewport)).toEqual({
      top: 94,
      left: 194,
      width: 132,
      height: 52,
    });
    expect(cutoutOf({ top: 0, left: 0, width: 48, height: 48 }, viewport)).toEqual({
      top: 0,
      left: 0,
      width: 54,
      height: 54,
    });
    expect(cutoutOf({ top: 860, left: 1400, width: 40, height: 40 }, viewport)).toEqual({
      top: 854,
      left: 1394,
      width: 46,
      height: 46,
    });
  });
});

describe('the tour popover', () => {
  it('sits centred under a target with room below', () => {
    expect(
      popoverPlacement({ top: 40, left: 600, width: 200, height: 40 }, popover, viewport),
    ).toEqual({
      side: 'below',
      top: 92,
      left: 530,
    });
  });

  it('sits above a target near the bottom', () => {
    expect(
      popoverPlacement({ top: 820, left: 600, width: 200, height: 40 }, popover, viewport),
    ).toEqual({
      side: 'above',
      top: 628,
      left: 530,
    });
  });

  it('sits beside a tall target and keeps to the viewport', () => {
    expect(
      popoverPlacement({ top: 0, left: 0, width: 56, height: 900 }, popover, viewport),
    ).toEqual({
      side: 'right',
      top: 360,
      left: 68,
    });
  });

  it('sits inside a target that fills the screen', () => {
    expect(
      popoverPlacement({ top: 0, left: 0, width: 1440, height: 900 }, popover, viewport),
    ).toEqual({
      side: 'inside',
      top: 708,
      left: 550,
    });
  });

  it('keeps a target at the edge from pushing it off screen', () => {
    expect(
      popoverPlacement({ top: 40, left: 1400, width: 40, height: 40 }, popover, viewport),
    ).toEqual({
      side: 'below',
      top: 92,
      left: 1088,
    });
  });

  it('is centred without a target', () => {
    expect(popoverPlacement(null, popover, viewport)).toEqual({
      side: 'center',
      top: 360,
      left: 550,
    });
  });

  it('fits a phone screen', () => {
    const phone = { width: 390, height: 844 };
    expect(
      popoverPlacement(
        { top: 780, left: 300, width: 60, height: 56 },
        { width: 366, height: 200 },
        phone,
      ),
    ).toEqual({
      side: 'above',
      top: 568,
      left: 12,
    });
  });

  it('docks to the bottom of a phone under a target near the top, leaving the page between visible', () => {
    const phone = { width: 390, height: 844 };
    expect(
      popoverPlacement(
        { top: 40, left: 210, width: 60, height: 50 },
        { width: 366, height: 180 },
        phone,
        true,
      ),
    ).toEqual({ side: 'docked-bottom', top: 652, left: 12 });
  });

  it('docks to the top of a phone over a target near the bottom', () => {
    const phone = { width: 390, height: 844 };
    expect(
      popoverPlacement(
        { top: 780, left: 300, width: 60, height: 56 },
        { width: 366, height: 180 },
        phone,
        true,
      ),
    ).toEqual({ side: 'docked-top', top: 12, left: 12 });
  });

  it('does not dock over a target that fills the phone', () => {
    const phone = { width: 390, height: 844 };
    expect(
      popoverPlacement(
        { top: 0, left: 0, width: 390, height: 844 },
        { width: 366, height: 180 },
        phone,
        true,
      ).side,
    ).toBe('inside');
  });

  describe('beside a column', () => {
    const sendArrow = { top: 292, left: 506, width: 50, height: 40 };
    const sendPopover = { width: 372, height: 180 };

    it('sits to the right of the column, level with the target', () => {
      const plan = { top: 90, left: 48, width: 557, height: 540 };
      expect(popoverPlacement(sendArrow, sendPopover, viewport, false, plan)).toEqual({
        side: 'right',
        top: 222,
        left: 617,
      });
    });

    it('sits to the left of the column when there is no room on its right', () => {
      const plan = { top: 90, left: 420, width: 900, height: 540 };
      expect(popoverPlacement(sendArrow, sendPopover, viewport, false, plan)).toEqual({
        side: 'left',
        top: 222,
        left: 36,
      });
    });

    it('falls back to the target alone when the column leaves no room on either side', () => {
      const plan = { top: 90, left: 100, width: 1240, height: 540 };
      expect(popoverPlacement(sendArrow, sendPopover, viewport, false, plan).side).toBe('below');
    });
  });
});
