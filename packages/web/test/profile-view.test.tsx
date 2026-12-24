import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { getCloudUrl, joinWaitlist } = vi.hoisted(() => ({
  getCloudUrl: vi.fn(),
  joinWaitlist: vi.fn(),
}));

vi.mock('../src/api/client.ts', () => ({ getCloudUrl, joinWaitlist }));

const { ProfileView } = await import('../src/components/ProfileView.tsx');

const landing = new DOMParser().parseFromString(
  readFileSync(join(import.meta.dirname, '../../../site/index.html'), 'utf8'),
  'text/html',
);

const landingPlans = [...landing.querySelectorAll('#pricing article.plan')];

function landingWordingOf(plan: Element) {
  return {
    name: plan.querySelector('h3')?.firstChild?.textContent?.trim() ?? '',
    price: [...(plan.querySelector('.price')?.children ?? [])].map((part) => part.textContent),
    note: plan.querySelector('.plan-note')?.textContent ?? '',
    bullets: [...plan.querySelectorAll('ul li')].map((item) => item.textContent),
  };
}

function card(name: string): HTMLElement {
  return screen.getByRole('article', { name: new RegExp(`^${name}\\b`) });
}

const agreeTo = (plan: HTMLElement) => userEvent.click(within(plan).getByRole('checkbox'));

const hint = "Join the waitlist on the board's own machine.";

describe('ProfileView', () => {
  beforeEach(() => {
    getCloudUrl.mockReset();
    joinWaitlist.mockReset();
    getCloudUrl.mockResolvedValue('https://cloud.tabline.tech');
  });

  it('opens with one page heading saying everything is free and nothing is for sale yet', async () => {
    render(<ProfileView viewer="local" />);
    expect(
      screen.getAllByRole('heading', { level: 1 }).map((heading) => heading.textContent),
    ).toEqual(['Tabline is free']);
    expect(
      screen.getByText('There is nothing to buy yet. Every feature works without an account.'),
    ).toBeDefined();
    expect(screen.queryByText(/\u2014/)).toBeNull();
    await screen.findByRole('link', { name: 'Privacy policy' });
  });

  it('lists the plans as what comes next, after the free hero', async () => {
    render(<ProfileView viewer="local" />);
    const next = screen.getByRole('region', { name: "What's next" });
    expect(within(next).getAllByRole('article')).toHaveLength(3);
    const hero = screen.getByRole('heading', { level: 1 });
    expect(hero.compareDocumentPosition(next) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(next).getByText(/Features in Free will never become paid/)).toBeDefined();
    expect(await within(next).findByRole('link', { name: 'Privacy policy' })).toBeDefined();
  });

  it('shows the Free, Pro and Team plans and nothing to sign in with', async () => {
    render(<ProfileView viewer="local" />);
    expect(screen.getByRole('heading', { level: 2, name: "What's next" })).toBeDefined();
    expect(screen.getByText('Free for you. Pay for our servers.')).toBeDefined();
    expect(screen.getAllByRole('article').map((plan) => plan.getAttribute('aria-label'))).toEqual([
      'Free, current plan',
      'Pro, planned',
      'Team, coming soon',
    ]);
    expect(within(card('Free')).getByText('Current plan')).toBeDefined();
    expect(within(card('Free')).getByText('$0')).toBeDefined();
    expect(within(card('Pro')).getByText('Planned')).toBeDefined();
    expect(within(card('Team')).getByText('Coming soon')).toBeDefined();
    expect(
      screen.getByText(
        'Features in Free will never become paid. If our hosting ever shuts down, you can run every hosted part yourself.',
      ),
    ).toBeDefined();
    expect(screen.queryByText(/sign in/i)).toBeNull();
    expect(screen.queryByRole('button', { name: /sign/i })).toBeNull();
    expect(screen.queryByRole('table')).toBeNull();
    expect(within(card('Free')).queryByRole('textbox')).toBeNull();
    expect(await screen.findByRole('link', { name: 'Privacy policy' })).toBeDefined();
  });

  it('copies every plan word for word from the landing pricing block', async () => {
    render(<ProfileView viewer="local" />);
    const shown = screen.getAllByRole('article').map((plan) => ({
      name: plan.querySelector('h2')?.firstChild?.textContent?.trim() ?? '',
      price: [...(plan.querySelector('.plan-card-price')?.children ?? [])].map(
        (part) => part.textContent,
      ),
      note: plan.querySelector('.plan-card-note')?.textContent ?? '',
      bullets: within(plan)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    }));
    expect(landingPlans).toHaveLength(3);
    expect(shown).toEqual(landingPlans.map(landingWordingOf));
    expect(landingPlans.map((plan) => plan.querySelector('.badge')?.textContent ?? null)).toEqual([
      null,
      'Planned',
      'Coming soon',
    ]);
    const promise = landing.querySelector('#pricing .promise')?.textContent ?? '';
    expect(screen.getByText(promise)).toBeDefined();
    await screen.findByRole('link', { name: 'Privacy policy' });
  });

  it('links the privacy policy of the cloud the waitlist goes to', async () => {
    getCloudUrl.mockResolvedValue('https://cloud.example.org');
    render(<ProfileView viewer="local" />);
    const privacy = await screen.findByRole('link', { name: 'Privacy policy' });
    expect(privacy.getAttribute('href')).toBe('https://cloud.example.org/privacy');
    expect(privacy.getAttribute('target')).toBe('_blank');
  });

  it.each([
    ['https://cloud.tabline.tech', 'https://tabline.tech/consent'],
    ['https://cloud.example.org', 'https://cloud.example.org/privacy'],
  ])(
    'asks for consent with an empty box and links its text for the cloud %s',
    async (cloud, text) => {
      getCloudUrl.mockResolvedValue(cloud);
      render(<ProfileView viewer="local" />);
      const pro = card('Pro');
      const link = await within(pro).findByRole('link', { name: 'Consent text' });
      expect(link.getAttribute('href')).toBe(text);
      expect(within(pro).getByRole<HTMLInputElement>('checkbox').checked).toBe(false);
    },
  );

  it('asks for the same consent as the landing page, where the box is required and empty', () => {
    render(<ProfileView viewer="local" />);
    const boxes = [...landing.querySelectorAll<HTMLInputElement>('.signup input[type=checkbox]')];
    expect(boxes.map((box) => [box.required, box.checked])).toEqual([
      [true, false],
      [true, false],
    ]);
    boxes.forEach((box, index) => {
      const wording = box.nextElementSibling?.firstChild?.textContent?.trim() ?? '';
      expect(within(card(['Pro', 'Team'][index] ?? '')).getByText(wording)).toBeDefined();
    });
  });

  it('still offers the forms without a privacy link when the cloud address cannot be read', async () => {
    getCloudUrl.mockRejectedValue(new Error('The server answered 500'));
    render(<ProfileView viewer="local" />);
    await vi.waitFor(() => {
      expect(getCloudUrl).toHaveBeenCalled();
    });
    expect(within(card('Pro')).getByRole('button', { name: 'Notify me' })).toBeDefined();
    expect(screen.queryByRole('link', { name: 'Privacy policy' })).toBeNull();
    expect(screen.queryByText('The server answered 500')).toBeNull();
  });

  it('puts the typed address on the Pro waitlist and moves focus to the status', async () => {
    joinWaitlist.mockResolvedValue({ joined: true, email: 'bob@example.com', plan: 'pro' });
    render(<ProfileView viewer="local" />);
    const pro = card('Pro');
    const email = within(pro).getByLabelText('Email for Pro news');
    expect((email as HTMLInputElement).value).toBe('');
    expect(email.getAttribute('placeholder')).toBe('you@example.com');
    const notify = within(pro).getByRole('button', { name: 'Notify me' });
    expect(notify.hasAttribute('disabled')).toBe(true);
    const status = within(pro).getByRole('status');
    expect(status.textContent).toBe('');
    expect(within(pro).getByRole('alert').textContent).toBe('');
    await userEvent.type(email, ' bob@example.com ');
    expect(notify.hasAttribute('disabled')).toBe(true);
    await agreeTo(pro);
    await userEvent.click(notify);
    expect(joinWaitlist).toHaveBeenCalledWith('bob@example.com', 'pro', true);
    expect(await within(pro).findByText("You're on the list as bob@example.com.")).toBe(status);
    expect(document.activeElement).toBe(status);
    expect(within(pro).queryByRole('button', { name: 'Notify me' })).toBeNull();
    expect(within(card('Team')).getByRole('button', { name: 'I want Team' })).toBeDefined();
  });

  it('puts the typed address on the Team waitlist', async () => {
    joinWaitlist.mockResolvedValue({ joined: true, email: 'ann@company.com', plan: 'team' });
    render(<ProfileView viewer="local" />);
    const team = card('Team');
    const email = within(team).getByLabelText('Work email for Team news');
    expect(email.getAttribute('placeholder')).toBe('you@company.com');
    await userEvent.type(email, 'ann@company.com');
    await agreeTo(team);
    await userEvent.click(within(team).getByRole('button', { name: 'I want Team' }));
    expect(joinWaitlist).toHaveBeenCalledWith('ann@company.com', 'team', true);
    expect((await within(team).findByRole('status')).textContent).toBe(
      "You're on the list as ann@company.com.",
    );
  });

  it('says why joining failed in the alert line and keeps the form', async () => {
    joinWaitlist.mockRejectedValueOnce(new Error('Too many sign-ups from this network; try later'));
    joinWaitlist.mockResolvedValueOnce({ joined: true, email: 'bob@example.com', plan: 'pro' });
    render(<ProfileView viewer="local" />);
    const pro = card('Pro');
    const alert = within(pro).getByRole('alert');
    await userEvent.type(within(pro).getByLabelText('Email for Pro news'), 'bob@example.com');
    await agreeTo(pro);
    await userEvent.click(within(pro).getByRole('button', { name: 'Notify me' }));
    expect(await within(pro).findByText('Too many sign-ups from this network; try later')).toBe(
      alert,
    );
    expect(within(pro).getByRole('status').textContent).toBe('');
    await userEvent.click(within(pro).getByRole('button', { name: 'Notify me' }));
    expect(await within(pro).findByText("You're on the list as bob@example.com.")).toBeDefined();
    expect(alert.textContent).toBe('');
  });

  it('shows a viewer through the relay the plans with a hint instead of the forms', () => {
    render(<ProfileView viewer="remote" />);
    expect(screen.getAllByRole('article')).toHaveLength(3);
    expect(within(card('Pro')).getAllByRole('listitem')).toHaveLength(5);
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
    expect(within(card('Pro')).getByText(hint)).toBeDefined();
    expect(within(card('Team')).getByText(hint)).toBeDefined();
    expect(screen.queryByRole('link', { name: 'Privacy policy' })).toBeNull();
    expect(getCloudUrl).not.toHaveBeenCalled();
  });

  it('shows neither a form nor the hint before it knows who is looking', () => {
    render(<ProfileView viewer={null} />);
    expect(screen.getAllByRole('article')).toHaveLength(3);
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByText(hint)).toBeNull();
    expect(getCloudUrl).not.toHaveBeenCalled();
  });
});
