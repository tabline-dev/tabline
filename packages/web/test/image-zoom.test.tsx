import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { ZoomableImage } from '../src/components/ZoomableImage.tsx';
import {
  largestImageScale,
  movedBy,
  toggledAt,
  wheelFactorOf,
  wholeImage,
  zoomedAt,
} from '../src/workbench/image-zoom.ts';

const frame = { width: 400, height: 200 };

describe('zooming an image', () => {
  it('keeps the point under the pointer in place', () => {
    const view = zoomedAt(wholeImage, 2, { x: 100, y: 50 }, frame);
    expect(view).toEqual({ scale: 2, x: -100, y: -50 });
  });

  it('never gets smaller than the whole image or larger than ten times', () => {
    expect(zoomedAt({ scale: 2, x: 80, y: 0 }, 0.1, { x: 0, y: 0 }, frame)).toEqual({
      scale: 1,
      x: 0,
      y: 0,
    });
    expect(zoomedAt(wholeImage, 99, { x: 0, y: 0 }, frame).scale).toBe(largestImageScale);
  });

  it('moves an enlarged image only as far as its edges', () => {
    expect(movedBy({ scale: 2, x: 0, y: 0 }, { x: 900, y: -30 }, frame)).toEqual({
      scale: 2,
      x: 200,
      y: -30,
    });
    expect(movedBy(wholeImage, { x: 50, y: 50 }, frame)).toEqual(wholeImage);
  });

  it('enlarges on a double click and goes back to the whole image on the next', () => {
    const enlarged = toggledAt(wholeImage, { x: 0, y: 0 }, frame);
    expect(enlarged.scale).toBeGreaterThan(1);
    expect(toggledAt(enlarged, { x: 0, y: 0 }, frame)).toEqual(wholeImage);
  });

  it('enlarges when the wheel turns away and shrinks when it turns back', () => {
    expect(wheelFactorOf({ deltaY: -100, deltaMode: 0, ctrlKey: false })).toBeGreaterThan(1);
    expect(wheelFactorOf({ deltaY: 3, deltaMode: 1, ctrlKey: true })).toBeLessThan(1);
  });
});

describe('ZoomableImage', () => {
  it('zooms the image instead of the page on Ctrl and the wheel', () => {
    render(<ZoomableImage url="blob:1" name="chart.png" />);
    const image = screen.getByRole('img', { name: 'chart.png' });
    const pageMayZoom = fireEvent.wheel(image, { deltaY: -100, ctrlKey: true });
    expect(pageMayZoom).toBe(false);
    expect(image.style.transform).not.toContain('scale(1)');
  });

  it('zooms with its buttons and goes back to the whole image', async () => {
    render(<ZoomableImage url="blob:1" name="chart.png" />);
    const whole = screen.getByRole('button', { name: 'Show the whole image' });
    await userEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    expect(whole.textContent).toBe('150%');
    await userEvent.click(whole);
    expect(whole.textContent).toBe('100%');
    expect(screen.getByRole('button', { name: 'Zoom out' }).hasAttribute('disabled')).toBe(true);
  });
});
