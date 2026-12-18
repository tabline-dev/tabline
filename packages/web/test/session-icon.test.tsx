import { render, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const client = vi.hoisted(() => ({ fetchSessionIconImage: vi.fn() }));

vi.mock('../src/api/client.ts', () => client);

const { SessionIcon } = await import('../src/components/SessionIcon.tsx');

const photoHash = 'd'.repeat(64);
const photoIcon = `image:${photoHash}`;

describe('SessionIcon', () => {
  beforeEach(() => {
    client.fetchSessionIconImage.mockReset();
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:session-photo');
  });

  it('shows an emoji icon as text', () => {
    const { container } = render(<SessionIcon icon="🧪" />);
    expect(container.textContent).toBe('🧪');
    expect(container.querySelector('img')).toBeNull();
  });

  it('shows nothing for a session without an icon', () => {
    const { container } = render(<SessionIcon icon={null} />);
    expect(container.innerHTML).toBe('');
  });

  it('shows a photo icon as a decorative image loaded once for every place that shows it', async () => {
    client.fetchSessionIconImage.mockResolvedValue(new Blob(['png'], { type: 'image/png' }));
    const { container } = render(
      <>
        <SessionIcon icon={photoIcon} />
        <SessionIcon icon={photoIcon} />
      </>,
    );
    await waitFor(() => {
      expect(container.querySelectorAll('img')).toHaveLength(2);
    });
    const image = container.querySelector('img');
    expect(image?.getAttribute('src')).toBe('blob:session-photo');
    expect(image?.getAttribute('alt')).toBe('');
    expect(image?.getAttribute('aria-hidden')).toBe('true');
    expect(image?.classList.contains('session-icon')).toBe(true);
    expect(image?.classList.contains('session-icon-image')).toBe(true);
    expect(container.textContent).toBe('');
    render(<SessionIcon icon={photoIcon} />);
    expect(client.fetchSessionIconImage).toHaveBeenCalledTimes(1);
    expect(client.fetchSessionIconImage).toHaveBeenCalledWith(photoHash);
  });

  it('keeps an empty box of the icon size while the photo loads and when it fails, and tries again later', async () => {
    const otherIcon = `image:${'e'.repeat(64)}`;
    client.fetchSessionIconImage.mockRejectedValue(new Error('offline'));
    const { container, unmount } = render(<SessionIcon icon={otherIcon} />);
    const box = container.querySelector('.session-icon-image');
    expect(box?.tagName).toBe('SPAN');
    await waitFor(() => {
      expect(client.fetchSessionIconImage).toHaveBeenCalledTimes(1);
    });
    unmount();
    client.fetchSessionIconImage.mockResolvedValue(new Blob(['png'], { type: 'image/png' }));
    const again = render(<SessionIcon icon={otherIcon} />);
    await waitFor(() => {
      expect(again.container.querySelector('img')).not.toBeNull();
    });
    expect(client.fetchSessionIconImage).toHaveBeenCalledTimes(2);
  });
});
