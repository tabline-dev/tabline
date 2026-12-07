import { existsSync } from 'node:fs';
import {
  adoptMachineSession,
  findProjectRoot,
  getSpace,
  listLiveSessions,
  listTrackedSessions,
  type MachineSession,
  type MachineSessionList,
  pathIsInSpace,
  realPathOf,
} from '@tracker/core';
import { HttpError } from './http-json.ts';
import type { MachineTranscript } from './machine-sessions.ts';
import { ok, type RouteContext, type RouteResult } from './routes.ts';
import { requireTmux, resumeAdoptedSession } from './session-launch.ts';
import { requireKnownSpace } from './space-api.ts';

const shownTitleLength = 200;

function cutTitle(text: string): string {
  return Array.from(text.trim()).slice(0, shownTitleLength).join('').trimEnd();
}

function fallbackTitleOf(transcript: MachineTranscript): string {
  return transcript.firstPrompt ?? `Session ${transcript.id.slice(0, 8)}`;
}

function newestFirst(left: MachineSession, right: MachineSession): number {
  if (left.lastActivityAt !== right.lastActivityAt) {
    return left.lastActivityAt > right.lastActivityAt ? -1 : 1;
  }
  return left.id < right.id ? -1 : left.id > right.id ? 1 : 0;
}

export async function listMachineSessions(context: RouteContext): Promise<RouteResult> {
  const filter = requireKnownSpace(context);
  const space = filter.spaceId === undefined ? null : getSpace(context.db, filter.spaceId);
  const sessions = listLiveSessions(context.db, filter);
  const tracked = new Map(listTrackedSessions(context.db).map((entry) => [entry.id, entry]));
  const scan = await context.machineSessions.scan(context.machineScanWaitMs);
  const machine: MachineSession[] = scan.transcripts
    .flatMap((transcript) => {
      const known = tracked.get(transcript.id);
      if (known !== undefined && known.state !== 'ended') return [];
      if (space !== null && !pathIsInSpace(realPathOf(transcript.cwd), space)) return [];
      return [
        {
          id: transcript.id,
          title: cutTitle(
            transcript.title?.text ?? known?.cardTitle ?? fallbackTitleOf(transcript),
          ),
          cwd: transcript.cwd,
          lastActivityAt: transcript.modifiedAt,
          live: false as const,
          cardId: known?.cardId ?? null,
        },
      ];
    })
    .sort((left, right) => newestFirst(left, right));
  const list: MachineSessionList = {
    sessions,
    machine,
    complete: scan.complete,
    home: context.userHome,
  };
  return ok(list);
}

export async function resumeMachineSession(
  context: RouteContext,
  sessionId: string,
): Promise<RouteResult> {
  requireTmux(context.env);
  const transcript = await context.machineSessions.find(sessionId);
  if (transcript === null) {
    throw new HttpError(404, `No transcript of session ${sessionId} on this machine`);
  }
  if (!existsSync(transcript.cwd)) {
    throw new HttpError(409, `Folder ${transcript.cwd} does not exist`);
  }
  const projectPath = await findProjectRoot(transcript.cwd);
  const { launch, cardId } = await resumeAdoptedSession(context, sessionId, () =>
    adoptMachineSession(context.db, {
      sessionId,
      projectPath,
      cwd: transcript.cwd,
      title: transcript.title,
      fallbackTitle: fallbackTitleOf(transcript),
    }),
  );
  return { status: launch.status, body: { ...(launch.body as object), cardId } };
}
