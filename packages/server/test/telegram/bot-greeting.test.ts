import { describe, expect, it } from 'vitest';
import { greetingText } from '../../src/telegram/bot-greeting.ts';

describe('greetingText', () => {
  it('names the session, its folder under the home folder and the card it works on', () => {
    expect(
      greetingText(
        {
          sessionName: 'test',
          folder: '/home/ada/Projects/tracker',
          card: { id: 12, title: 'test' },
        },
        '/home/ada',
      ),
    ).toBe(
      'Ready. Connected to session “test”.\nFolder: ~/Projects/tracker\nCard #12\nWrite here to talk to the session. /files lists the files it wrote.',
    );
  });

  it('adds the card title when the session goes by another name', () => {
    expect(
      greetingText(
        { sessionName: 'Login fix', folder: '/work/app', card: { id: 3, title: 'Fix login' } },
        '/home/ada',
      ),
    ).toBe(
      'Ready. Connected to session “Login fix”.\nFolder: /work/app\nCard #3: Fix login\nWrite here to talk to the session. /files lists the files it wrote.',
    );
  });

  it('leaves out the card of a session without one', () => {
    expect(greetingText({ sessionName: 'app', folder: '/home/ada', card: null }, '/home/ada')).toBe(
      'Ready. Connected to session “app”.\nFolder: ~\nWrite here to talk to the session. /files lists the files it wrote.',
    );
  });
});
