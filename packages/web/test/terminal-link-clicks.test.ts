import { fireEvent } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { keepLinkClicksFromApp } from '../src/terminal-link-clicks.ts';

describe('keepLinkClicksFromApp', () => {
  const host = document.createElement('div');
  const screenElement = document.createElement('div');
  host.append(screenElement);
  const follow = vi.fn();
  const reachedApp = vi.fn((event: Event) => event.type);
  let tracks = true;
  let stop: () => void = () => undefined;

  beforeEach(() => {
    tracks = true;
    follow.mockClear();
    reachedApp.mockClear();
    document.body.append(host);
    screenElement.addEventListener('mousedown', reachedApp);
    screenElement.addEventListener('mouseup', reachedApp);
    stop = keepLinkClicksFromApp(host, {
      appTracksMouse: () => tracks,
      isLink: ({ x }) => x < 100,
      follow,
    });
  });

  afterEach(() => {
    stop();
    host.remove();
  });

  const click = (clientX: number, modifiers: MouseEventInit = {}) => {
    fireEvent.mouseDown(screenElement, { clientX, clientY: 5, ...modifiers });
    fireEvent.mouseUp(screenElement, { clientX, clientY: 5, ...modifiers });
  };

  it('follows a clicked link without the program in the terminal seeing the click', () => {
    click(50);
    expect(follow).toHaveBeenCalledExactlyOnceWith({ x: 50, y: 5 });
    expect(reachedApp).not.toHaveBeenCalled();
  });

  it('passes on clicks beside a link, with another button or with a modifier key', () => {
    click(150);
    click(50, { button: 2 });
    click(50, { shiftKey: true });
    expect(follow).not.toHaveBeenCalled();
    expect(reachedApp).toHaveBeenCalledTimes(6);
  });

  it('leaves links to the terminal when its program does not follow the mouse', () => {
    tracks = false;
    click(50);
    expect(follow).not.toHaveBeenCalled();
    expect(reachedApp).toHaveBeenCalledTimes(2);
  });

  it('hands a drag that starts on a link to the program from where it started', () => {
    fireEvent.mouseDown(screenElement, { clientX: 50, clientY: 5 });
    fireEvent.mouseMove(screenElement, { clientX: 52, clientY: 5 });
    expect(reachedApp).not.toHaveBeenCalled();
    fireEvent.mouseMove(screenElement, { clientX: 70, clientY: 5 });
    fireEvent.mouseUp(screenElement, { clientX: 70, clientY: 5 });
    expect(reachedApp.mock.results.map(({ value }) => value as string)).toEqual([
      'mousedown',
      'mouseup',
    ]);
    expect(reachedApp.mock.calls[0]?.[0]).toMatchObject({ clientX: 50 });
    expect(follow).not.toHaveBeenCalled();
  });
});
