export class TrackerError extends Error {
  constructor(message: string) {
    super(message);
    this.name = new.target.name;
  }
}

export class DatabaseNewerThanThisTrk extends TrackerError {
  constructor() {
    super('The tracker database is newer than this trk; restart trk board / update trk');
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

export class PlanItemAlreadyDone extends TrackerError {
  readonly cardId: number;
  readonly position: number;

  constructor(cardId: number, position: number) {
    super(`Step ${String(position)} of card #${String(cardId)} is already done`);
    this.cardId = cardId;
    this.position = position;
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

export class ProjectNotFound extends TrackerError {
  readonly projectId: number;

  constructor(projectId: number) {
    super(`Project ${String(projectId)} does not exist`);
    this.projectId = projectId;
  }
}

export class SessionNotFound extends TrackerError {
  readonly sessionId: string;

  constructor(sessionId: string) {
    super(`Session ${sessionId} is not known to the tracker`);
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
      `Session ${sessionId} has no card. Create one with \`trk card new\` or take one with \`trk card take <id>\``,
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
