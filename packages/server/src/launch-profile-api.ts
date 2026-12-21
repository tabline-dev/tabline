import {
  createLaunchProfile,
  deleteLaunchProfile,
  getLaunchProfile,
  type LaunchProfile,
  type LaunchProfileFields,
  type LaunchProfileView,
  listLaunchProfiles,
  type SessionLaunchProfile,
  sessionCountOfLaunchProfile,
  sessionLaunchProfileId,
  updateLaunchProfile,
} from '@tracker/core';
import { numberParam, sessionIdParam } from './fields.ts';
import { HttpError, type JsonObject } from './http-json.ts';
import { launchCommandOf } from './launch-command.ts';
import { created, ok, type Route, type RouteContext, type RouteResult } from './routes.ts';
import {
  restartWithNewProfile,
  type SessionRun,
  saveSessionLaunchProfile,
  sessionRunOf,
} from './session-launch.ts';

const longestProfileName = 60;
const secretVariableName = /TOKEN|KEY|SECRET|PASSWORD|AUTH/i;
const variableNamePattern = /^[A-Za-z_][A-Za-z0-9_]*$/;
const profileRoute = /^\/api\/launch-profiles\/([0-9]+)$/;
const sessionProfileRoute = (suffix: string) =>
  new RegExp(`^/api/sessions/([^/]+)/launch-profile${suffix}$`);

export function isSecretVariable(name: string): boolean {
  return secretVariableName.test(name);
}

function viewOf(context: RouteContext, profile: LaunchProfile): LaunchProfileView {
  return {
    id: profile.id,
    name: profile.name,
    command: profile.command,
    args: profile.args,
    environment: Object.entries(profile.environment).map(([name, value]) => ({
      name,
      value: isSecretVariable(name) ? null : value,
    })),
    sessionCount: sessionCountOfLaunchProfile(context.db, profile.id),
  };
}

function profileList(context: RouteContext): { profiles: LaunchProfileView[] } {
  return { profiles: listLaunchProfiles(context.db).map((profile) => viewOf(context, profile)) };
}

function nameFrom(body: JsonObject): string {
  const value = body['name'];
  if (typeof value !== 'string' || value.trim() === '')
    throw new HttpError(400, 'Name the profile');
  const name = value.trim();
  if (name.length > longestProfileName) {
    throw new HttpError(400, `A profile name is at most ${String(longestProfileName)} characters`);
  }
  return name;
}

function commandFrom(context: RouteContext): string {
  const value = context.body['command'];
  if (typeof value !== 'string') throw new HttpError(400, 'command must be a string');
  const command = launchCommandOf(value, context.env);
  if (!command.found) throw new HttpError(400, command.problem);
  return value.trim();
}

function passesToTheProgram(argument: string): boolean {
  return !argument.includes('\0') && !argument.endsWith(';');
}

function argsFrom(body: JsonObject): string[] {
  const value = body['args'] ?? [];
  if (!Array.isArray(value) || !value.every((item) => typeof item === 'string')) {
    throw new HttpError(400, 'args must be a list of strings');
  }
  if (!value.every(passesToTheProgram)) {
    throw new HttpError(400, 'An argument cannot hold a NUL character or end in ;');
  }
  return value;
}

interface VariableRequest {
  readonly name: string;
  readonly value: string | null;
}

function variableOf(entry: unknown): VariableRequest {
  if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
    throw new HttpError(400, 'environment must be a list of names and values');
  }
  const { name, value } = entry as Record<string, unknown>;
  if (typeof name !== 'string' || (typeof value !== 'string' && value !== null)) {
    throw new HttpError(400, 'environment must be a list of names and values');
  }
  if (!variableNamePattern.test(name)) {
    throw new HttpError(400, `${name} is not a valid variable name`);
  }
  if (name.startsWith('TABLINE_')) throw new HttpError(400, `${name} belongs to the board`);
  if (value !== null && !passesToTheProgram(value)) {
    throw new HttpError(400, `The value of ${name} cannot hold a NUL character or end in ;`);
  }
  return { name, value };
}

function environmentFrom(
  body: JsonObject,
  stored: Readonly<Record<string, string>>,
): Record<string, string> {
  const value = body['environment'] ?? [];
  if (!Array.isArray(value)) {
    throw new HttpError(400, 'environment must be a list of names and values');
  }
  const environment: Record<string, string> = {};
  for (const { name, value: given } of value.map(variableOf)) {
    if (Object.hasOwn(environment, name)) throw new HttpError(400, `${name} is listed twice`);
    const kept = given ?? stored[name];
    if (kept === undefined) throw new HttpError(400, `${name} needs a value`);
    environment[name] = kept;
  }
  return environment;
}

function fieldsFrom(
  context: RouteContext,
  stored: Readonly<Record<string, string>>,
): LaunchProfileFields {
  return {
    name: nameFrom(context.body),
    command: commandFrom(context),
    args: argsFrom(context.body),
    environment: environmentFrom(context.body, stored),
  };
}

const launchedProfilePrefix = 'TABLINE_LAUNCH_PROFILE=';

function launchedProfileOf(environment: readonly string[]): number | null {
  const entry = environment.find((variable) => variable.startsWith(launchedProfilePrefix));
  const raw = entry?.slice(launchedProfilePrefix.length) ?? '';
  return /^[1-9][0-9]*$/.test(raw) ? Number(raw) : null;
}

function appliesAfterRestart(run: SessionRun, profileId: number | null): boolean {
  if (!run.running || run.environment === null) return false;
  return launchedProfileOf(run.environment) !== profileId;
}

async function sessionProfile(context: RouteContext, sessionId: string): Promise<RouteResult> {
  const profileId = sessionLaunchProfileId(context.db, sessionId);
  const run = await sessionRunOf(context, sessionId);
  const answer: SessionLaunchProfile = {
    profileId,
    profiles: listLaunchProfiles(context.db).map(({ id, name }) => ({ id, name })),
    running: run.running,
    appliesAfterRestart: appliesAfterRestart(run, profileId),
  };
  return ok(answer);
}

export function launchProfileIdFrom(body: JsonObject, field: string): number | null {
  const value = body[field];
  if (value === null) return null;
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) {
    throw new HttpError(400, `${field} must be a profile id or null`);
  }
  return value;
}

function sessionOf(context: RouteContext): string {
  return sessionIdParam(context.params, 0, 'session');
}

export const launchProfileRoutes: readonly Route[] = [
  {
    method: 'GET',
    pattern: /^\/api\/launch-profiles$/,
    changesData: false,
    access: 'full-access',
    handle: (context) => ok(profileList(context)),
  },
  {
    method: 'POST',
    pattern: /^\/api\/launch-profiles$/,
    changesData: false,
    access: 'full-access',
    handle: (context) => {
      createLaunchProfile(context.db, fieldsFrom(context, {}));
      return created(profileList(context));
    },
  },
  {
    method: 'PUT',
    pattern: profileRoute,
    changesData: false,
    access: 'full-access',
    handle: (context) => {
      const profileId = numberParam(context.params, 0);
      const stored = getLaunchProfile(context.db, profileId);
      updateLaunchProfile(context.db, profileId, fieldsFrom(context, stored.environment));
      return ok(profileList(context));
    },
  },
  {
    method: 'DELETE',
    pattern: profileRoute,
    changesData: false,
    access: 'full-access',
    handle: (context) => {
      deleteLaunchProfile(context.db, numberParam(context.params, 0));
      return ok(profileList(context));
    },
  },
  {
    method: 'GET',
    pattern: sessionProfileRoute(''),
    changesData: false,
    access: 'full-access',
    handle: (context) => sessionProfile(context, sessionOf(context)),
  },
  {
    method: 'PUT',
    pattern: sessionProfileRoute(''),
    changesData: false,
    access: 'full-access',
    handle: async (context) => {
      const sessionId = sessionOf(context);
      await saveSessionLaunchProfile(
        context,
        sessionId,
        launchProfileIdFrom(context.body, 'profileId'),
      );
      return await sessionProfile(context, sessionId);
    },
  },
  {
    method: 'POST',
    pattern: sessionProfileRoute('/restart'),
    changesData: true,
    access: 'full-access',
    handle: (context) => restartWithNewProfile(context, sessionOf(context)),
  },
];
