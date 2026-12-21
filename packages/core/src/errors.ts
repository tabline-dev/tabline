export class TrackerError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = new.target.name;
  }
}

export class DatabaseNewerThanThisTabline extends TrackerError {
  constructor() {
    super('The database is newer than this Tabline; restart tabline board or run tabline update');
  }
}

export class CardNotFound extends TrackerError {
  readonly cardId: number;

  constructor(cardId: number) {
    super(`Card #${String(cardId)} does not exist`);
    this.cardId = cardId;
  }
}

export class CardNotEmpty extends TrackerError {
  readonly cardId: number;

  constructor(cardId: number) {
    super(`Card #${String(cardId)} is not empty, so it was kept`);
    this.cardId = cardId;
  }
}

export class PlanItemNotFound extends TrackerError {
  readonly cardId: number;
  readonly reference: number;

  constructor(cardId: number, reference: number, referenceKind: 'position' | 'id' = 'position') {
    super(
      `Card #${String(cardId)} has no plan item ${referenceKind === 'id' ? 'with id ' : ''}${String(reference)}`,
    );
    this.cardId = cardId;
    this.reference = reference;
  }
}

export class SubstepNotFound extends TrackerError {
  readonly cardId: number;
  readonly reference: string;

  constructor(cardId: number, reference: string) {
    super(`Card #${String(cardId)} has no sub-step ${reference}`);
    this.cardId = cardId;
    this.reference = reference;
  }
}

export class PlanItemAlreadyDone extends TrackerError {
  readonly cardId: number;
  readonly position: number;

  constructor(cardId: number, position: number) {
    super(`Step ${String(position)} of card #${String(cardId)} is already done`);
    this.cardId = cardId;
    this.position = position;
  }
}

export class DoneStepNotPausable extends TrackerError {
  readonly cardId: number;
  readonly position: number;

  constructor(cardId: number, position: number) {
    super(`Step ${String(position)} of card #${String(cardId)} is done, so it cannot be paused`);
    this.cardId = cardId;
    this.position = position;
  }
}

export type PlanListReference =
  | { readonly id: number }
  | { readonly position: number }
  | { readonly name: string; readonly known: readonly string[] };

function planListReferenceText(reference: PlanListReference): string {
  if ('id' in reference) return `with id ${String(reference.id)}`;
  if ('position' in reference) return `at place ${String(reference.position)}`;
  return `"${reference.name}" (lists: ${reference.known.join(', ')})`;
}

export class PlanListNotFound extends TrackerError {
  readonly cardId: number;

  constructor(cardId: number, reference: PlanListReference) {
    super(`Card #${String(cardId)} has no plan list ${planListReferenceText(reference)}`);
    this.cardId = cardId;
  }
}

export class PlanListNameInvalid extends TrackerError {
  constructor(limit: number) {
    super(`A plan list needs a name of 1 to ${String(limit)} characters`);
  }
}

export class PlanListNameTaken extends TrackerError {
  readonly cardId: number;

  constructor(cardId: number, name: string) {
    super(`Card #${String(cardId)} already has a plan list "${name}"`);
    this.cardId = cardId;
  }
}

export class PlanListNotEmpty extends TrackerError {
  readonly cardId: number;

  constructor(cardId: number, name: string, stepCount: number) {
    super(
      `Plan list "${name}" of card #${String(cardId)} still has ${String(stepCount)} ${stepCount === 1 ? 'step' : 'steps'}`,
    );
    this.cardId = cardId;
  }
}

export class LastPlanList extends TrackerError {
  readonly cardId: number;

  constructor(cardId: number) {
    super(`Plan list is the last one of card #${String(cardId)}, so it was kept`);
    this.cardId = cardId;
  }
}

export class NoteNotFound extends TrackerError {
  readonly cardId: number;
  readonly noteId: number;

  constructor(cardId: number, noteId: number) {
    super(`Card #${String(cardId)} has no note with id ${String(noteId)}`);
    this.cardId = cardId;
    this.noteId = noteId;
  }
}

export class AttachmentNotFound extends TrackerError {
  readonly attachmentId: number;

  constructor(attachmentId: number) {
    super(`Attachment ${String(attachmentId)} does not exist`);
    this.attachmentId = attachmentId;
  }
}

export type AttachmentRefusal = 'unknown' | 'other-card' | 'attached';

function attachmentRefusalText(
  cardId: number,
  attachmentId: number,
  refusal: AttachmentRefusal,
): string {
  const named = `Attachment ${String(attachmentId)}`;
  if (refusal === 'unknown') return `${named} does not exist; upload the file again`;
  if (refusal === 'other-card')
    return `${named} was uploaded to another card, not card #${String(cardId)}`;
  return `${named} is already attached to another step or note`;
}

export class AttachmentNotPending extends TrackerError {
  readonly cardId: number;
  readonly attachmentId: number;
  readonly refusal: AttachmentRefusal;

  constructor(cardId: number, attachmentId: number, refusal: AttachmentRefusal) {
    super(attachmentRefusalText(cardId, attachmentId, refusal));
    this.cardId = cardId;
    this.attachmentId = attachmentId;
    this.refusal = refusal;
  }
}

export class TooManyAttachments extends TrackerError {
  readonly limit: number;

  constructor(limit: number) {
    super(`A note or step holds at most ${String(limit)} files`);
    this.limit = limit;
  }
}

export class ProjectNotFound extends TrackerError {
  readonly projectId: number;

  constructor(projectId: number) {
    super(`Project ${String(projectId)} does not exist`);
    this.projectId = projectId;
  }
}

export class SharedFileUnreadable extends TrackerError {
  readonly path: string;

  constructor(path: string) {
    super(`${path} is not a file this session can read`);
    this.path = path;
  }
}

export class SessionFileNotFound extends TrackerError {
  readonly fileId: number;

  constructor(fileId: number) {
    super(`Session file ${String(fileId)} does not exist`);
    this.fileId = fileId;
  }
}

export class SessionNotFound extends TrackerError {
  readonly sessionId: string;

  constructor(sessionId: string) {
    super(`Session ${sessionId} is not known to Tabline`);
    this.sessionId = sessionId;
  }
}

export class SessionNotOnCard extends TrackerError {
  readonly sessionId: string;
  readonly cardId: number;

  constructor(sessionId: string, cardId: number) {
    super(`Session ${sessionId} does not belong to card #${String(cardId)}`);
    this.sessionId = sessionId;
    this.cardId = cardId;
  }
}

export class SessionHasNoCard extends TrackerError {
  readonly sessionId: string;

  constructor(sessionId: string) {
    super(
      `Session ${sessionId} has no card. Create one with \`tabline card new\` or take one with \`tabline card take <id>\``,
    );
    this.sessionId = sessionId;
  }
}

export class SessionAlreadyHasCard extends TrackerError {
  readonly sessionId: string;
  readonly cardId: number;

  constructor(sessionId: string, cardId: number) {
    super(`Session ${sessionId} already belongs to card #${String(cardId)}`);
    this.sessionId = sessionId;
    this.cardId = cardId;
  }
}

export class UsageStillAtLimit extends TrackerError {
  readonly usedPercent: number;
  readonly pauseAtPercent: number;

  constructor(usedPercent: number, pauseAtPercent: number) {
    super(
      `Usage is still at ${String(Math.floor(usedPercent))}%, at or over the pause threshold of ${String(pauseAtPercent)}%`,
    );
    this.usedPercent = usedPercent;
    this.pauseAtPercent = pauseAtPercent;
  }
}

export class SpaceNotFound extends TrackerError {
  readonly reference: number | string;

  constructor(reference: number | string) {
    super(
      typeof reference === 'number'
        ? `Space ${String(reference)} does not exist`
        : `There is no space named ${reference}`,
    );
    this.reference = reference;
  }
}

export class SpaceNameTaken extends TrackerError {
  readonly spaceName: string;

  constructor(spaceName: string) {
    super(`A space named ${spaceName} already exists`);
    this.spaceName = spaceName;
  }
}

export class SpaceNameMissing extends TrackerError {
  constructor() {
    super('A space needs a name');
  }
}

export class SpaceNeedsFolder extends TrackerError {
  constructor() {
    super('A space needs at least one folder');
  }
}

export class SpaceFolderInvalid extends TrackerError {
  readonly folder: string;

  constructor(folder: string, problem: string) {
    super(`${folder} ${problem}`);
    this.folder = folder;
  }
}

export class SessionQuestionNotFound extends TrackerError {
  readonly sessionId: string;
  readonly questionId: number;

  constructor(sessionId: string, questionId: number) {
    super(`Session ${sessionId} has no question ${String(questionId)}`);
    this.sessionId = sessionId;
    this.questionId = questionId;
  }
}

export class SessionQuestionClosed extends TrackerError {
  readonly questionId: number;

  constructor(questionId: number) {
    super(`Question ${String(questionId)} is no longer waiting for an answer`);
    this.questionId = questionId;
  }
}

export class QuestionAnswersInvalid extends TrackerError {}

export class TelegramRequestFailed extends TrackerError {
  readonly code: string;
  readonly waitSeconds: number | null;

  constructor(code: string, waitSeconds: number | null = null, options?: ErrorOptions) {
    super(`Telegram refused the request: ${code}`, options);
    this.code = code;
    this.waitSeconds = waitSeconds;
  }
}

export class TelegramSignInRefused extends TrackerError {}

export class TelegramUnreachable extends TrackerError {}

export class TelegramSignInNotWaiting extends TrackerError {
  constructor(expected: 'code' | 'password') {
    super(`No Telegram sign-in is waiting for a ${expected}; start signing in again`);
  }
}

export class TelegramAlreadySignedIn extends TrackerError {
  constructor() {
    super('A Telegram account is already signed in; disconnect it first');
  }
}

export class BotFatherBusy extends TrackerError {
  readonly retryAfterSeconds: number;

  constructor(retryAfterSeconds: number) {
    super(`BotFather asks to wait ${String(retryAfterSeconds)} seconds`);
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export class BotLimitReached extends TrackerError {
  constructor() {
    super('The Telegram account already has as many bots as BotFather allows');
  }
}

export class BotFatherRefused extends TrackerError {
  readonly reply: string;

  constructor(reply: string) {
    super(`BotFather refused: ${reply}`);
    this.reply = reply;
  }
}

export class BotFatherSilent extends TrackerError {
  readonly waitedMs: number;

  constructor(waitedMs: number) {
    super(`BotFather did not answer within ${String(Math.round(waitedMs / 1000))} seconds`);
    this.waitedMs = waitedMs;
  }
}

export class TelegramSignedOut extends TrackerError {
  constructor() {
    super('The Telegram account is signed out');
  }
}

export class RemoteConfigInvalid extends TrackerError {
  readonly path: string;

  constructor(path: string) {
    super(
      `${path} is not valid remote access settings; run tabline remote connect <relay-url> again`,
    );
    this.path = path;
  }
}

export class RemoteAccessNotSetUp extends TrackerError {
  constructor() {
    super('Remote access is not set up; run tabline remote connect <relay-url>');
  }
}

export class DeviceNotFound extends TrackerError {
  readonly deviceId: number;

  constructor(deviceId: number) {
    super(`No paired device has id ${String(deviceId)}`);
    this.deviceId = deviceId;
  }
}

export class InvalidSessionIcon extends TrackerError {
  constructor() {
    super('A session icon must be a single emoji or an uploaded photo');
  }
}

export class RelayEnrollmentFailed extends TrackerError {}

export class InvalidRelayAddress extends TrackerError {}

export class AccountFileInvalid extends TrackerError {
  readonly path: string;

  constructor(path: string) {
    super(`${path} is not a valid account file; remove it and sign in again in Profile`);
    this.path = path;
  }
}

export class LaunchProfileNotFound extends TrackerError {
  constructor(reference: number | string) {
    super(
      typeof reference === 'number'
        ? `Launch profile ${String(reference)} does not exist`
        : `No launch profile named ${reference}`,
    );
  }
}

export class LaunchProfileNameTaken extends TrackerError {
  constructor(name: string) {
    super(`A launch profile named ${name} already exists`);
  }
}
