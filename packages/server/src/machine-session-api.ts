import { existsSync } from 'node:fs';
import {
  adoptMachineSession,
  listLiveSessions,
  listTrackedSessions,
  type MachineSession,
  type MachineSessionList,
  projectRootOf,
} from '@tracker/core';
import { HttpError } from './http-json.ts';
import type { MachineTranscript } from './machine-sessions.ts';
import { ok, type RouteContext, type RouteResult } from './routes.ts';
import { requireTmux, resumeSession } from './session-launch.ts';

function fallbackTitleOf(transcript: MachineTranscript): string {
  return transcript.firstPrompt ?? `Session ${transcript.id.slice(0, 8)}`;
}

export async function listMachineSessions(context: RouteContext): Promise<RouteResult> {
  const sessions = listLiveSessions(context.db);
  const tracked = new Map(listTrackedSessions(context.db).map((entry) => [entry.id, entry]));
  const scan = await context.machineSessions.scan(context.machineScanWaitMs);
  const machine: MachineSession[] = scan.transcripts
    .flatMap((transcript) => {
      const known = tracked.get(transcript.id);
      if (known !== undefined && known.state !== 'ended') return [];
      return [
        {
          id: transcript.id,
          title: known?.cardTitle ?? transcript.title?.text ?? fallbackTitleOf(transcript),
          cwd: transcript.cwd,
          lastActivityAt: transcript.modifiedAt,
          live: false as const,
          cardId: known?.cardId ?? null,
        },
      ];
    })
    .sort(
      (left, right) =>
        right.lastActivityAt.localeCompare(left.lastActivityAt) || left.id.localeCompare(right.id),
    );
  const list: MachineSessionList = {
    sessions,
    machine,
    complete: scan.complete,
    home: context.home,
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
  const view = adoptMachineSession(context.db, {
    sessionId,
    projectPath: projectRootOf(transcript.cwd),
    title: transcript.title,
    fallbackTitle: fallbackTitleOf(transcript),
  });
  const launched = await resumeSession(context, sessionId, view.card.id, transcript.cwd);
  return {
    status: launched.status,
    body: { ...(launched.body as object), cardId: view.card.id },
  };
}
