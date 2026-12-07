import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { EmptyLine, Page, Panel, Row } from '../src/components/Page.tsx';

describe('Page', () => {
  it('shows its title as the only top heading with a muted subtitle under it', () => {
    render(
      <Page title="Remote" subtitle="Nothing is set up yet.">
        <p>body</p>
      </Page>,
    );
    const title = screen.getByRole('heading', { level: 1, name: 'Remote' });
    const subtitle = screen.getByText('Nothing is set up yet.');
    expect(subtitle.classList.contains('page-subtitle')).toBe(true);
    expect(title.nextElementSibling).toBe(subtitle);
    expect(screen.getByText('body')).toBeDefined();
  });

  it('leaves the subtitle out when there is none', () => {
    const { container } = render(<Page title="Settings">body</Page>);
    expect(container.querySelector('.page-subtitle')).toBeNull();
  });

  it('keeps the page class so a view can add its own', () => {
    const { container } = render(
      <Page title="Settings" className="settings">
        body
      </Page>,
    );
    expect(container.firstElementChild?.className).toBe('page settings');
  });

  it('keeps a readable width unless asked to use the full width of the view', () => {
    const { container, rerender } = render(<Page title="Profile">body</Page>);
    expect(container.firstElementChild?.classList.contains('page-wide')).toBe(false);
    rerender(
      <Page title="Remote" width="full" className="remote">
        body
      </Page>,
    );
    expect(container.firstElementChild?.className).toBe('page page-wide remote');
  });

  it('puts its actions beside the title in a header', () => {
    const { container } = render(
      <Page title="Dashboard" actions={<button type="button">Filter</button>}>
        body
      </Page>,
    );
    const header = container.querySelector('.page-header');
    expect(header?.querySelector('h1')?.textContent).toBe('Dashboard');
    expect(within(header as HTMLElement).getByRole('button', { name: 'Filter' })).toBeDefined();
  });
});

describe('Panel', () => {
  it('is a region named by its heading', () => {
    render(
      <Panel id="telegram" title="Telegram" description="Give every session its own bot.">
        <p>inside</p>
      </Panel>,
    );
    const panel = screen.getByRole('region', { name: 'Telegram' });
    const heading = within(panel).getByRole('heading', { level: 2, name: 'Telegram' });
    expect(panel.getAttribute('aria-labelledby')).toBe(heading.id);
    expect(panel.id).toBe('telegram');
    expect(within(panel).getByText('Give every session its own bot.').className).toBe(
      'panel-description',
    );
    expect(within(panel).getByText('inside')).toBeDefined();
  });

  it('is not focusable, so a click on blank space does not focus it', () => {
    render(
      <Panel id="appearance" title="Appearance">
        body
      </Panel>,
    );
    expect(screen.getByRole('region', { name: 'Appearance' }).hasAttribute('tabindex')).toBe(false);
  });

  it('shows its actions beside its heading', () => {
    render(
      <Panel id="done" title="Done" actions={<button type="button">Today</button>}>
        body
      </Panel>,
    );
    const heading = screen.getByRole('heading', { level: 2, name: 'Done' });
    expect(heading.parentElement?.className).toBe('panel-header');
    expect(heading.nextElementSibling?.textContent).toBe('Today');
  });

  it('has no heading and no name when it has no title', () => {
    const { container } = render(<Panel id="plain">body</Panel>);
    const panel = container.querySelector('.panel');
    expect(panel?.hasAttribute('aria-labelledby')).toBe(false);
    expect(screen.queryByRole('heading')).toBeNull();
  });
});

describe('Row', () => {
  it('puts the label and its hint before the control', () => {
    const { container } = render(
      <Row label="Theme" hint="Follows the system">
        <button type="button">Dark</button>
      </Row>,
    );
    const row = container.querySelector('.row');
    expect(row?.querySelector('.row-label')?.textContent).toBe('Theme');
    expect(row?.querySelector('.row-hint')?.textContent).toBe('Follows the system');
    expect(row?.querySelector('.row-control button')?.textContent).toBe('Dark');
  });

  it('names a control by its label', () => {
    render(
      <Row label="Desktop notifications" labelFor="notifications">
        <input id="notifications" type="checkbox" />
      </Row>,
    );
    expect(screen.getByRole('checkbox', { name: 'Desktop notifications' })).toBeDefined();
  });

  it('gives the label an id a group can point to', () => {
    render(
      <Row label="Text size" labelId="text-size-label">
        <div role="radiogroup" aria-labelledby="text-size-label" />
      </Row>,
    );
    expect(screen.getByRole('radiogroup', { name: 'Text size' })).toBeDefined();
  });

  it('keeps the label text and the control in their own boxes, so on a phone the control can wrap under the label', () => {
    const { container } = render(
      <Row label="Relay">
        <span>https://relay.example</span>
      </Row>,
    );
    const row = container.querySelector('.row');
    expect([...(row?.children ?? [])].map((child) => child.className)).toEqual([
      'row-text',
      'row-control',
    ]);
    expect(row?.querySelector('.row-hint')).toBeNull();
  });
});

describe('EmptyLine', () => {
  it('shows a muted line for nothing here', () => {
    render(<EmptyLine>No device is paired.</EmptyLine>);
    expect(screen.getByText('No device is paired.').className).toBe('empty-line');
  });
});
