import { describe, expect, it } from 'vitest';
import {
  CardNotFound,
  PlanItemNotFound,
  ProjectNotFound,
  SessionHasNoCard,
  SessionNotFound,
  SessionNotOnCard,
  TrackerError,
} from '../src/errors.ts';

describe('tracker errors', () => {
  it.each([
    new CardNotFound(1),
    new PlanItemNotFound(1, 2),
    new ProjectNotFound(1),
    new SessionNotFound('s1'),
    new SessionNotOnCard('s1', 1),
    new SessionHasNoCard('s1'),
  ])('carry the name of their class: $name', (error) => {
    expect(error).toBeInstanceOf(TrackerError);
    expect(error.name).toBe(error.constructor.name);
  });
});
