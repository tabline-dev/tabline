export interface HookInput {
  readonly sessionId: string;
  readonly cwd: string;
  readonly transcriptPath: string | null;
  readonly source: string | null;
  readonly reason: string | null;
  readonly notificationType: string | null;
  readonly message: string | null;
  readonly prompt: string | null;
  readonly agentId: string | null;
  readonly lastAssistantMessage: string | null;
  readonly stopHookActive: boolean;
  readonly toolName: string | null;
  readonly toolUseId: string | null;
  readonly toolInput: unknown;
  readonly toolResponse: unknown;
  readonly durationMs: number | null;
  readonly runningAgents: number | null;
}

export function parseHookInput(raw: string): HookInput {
  const data: unknown = JSON.parse(raw);
  if (!isRecord(data)) throw new TypeError('Hook input is not a JSON object');
  return {
    sessionId: requiredString(data, 'session_id'),
    cwd: requiredString(data, 'cwd'),
    transcriptPath: optionalString(data, 'transcript_path'),
    source: optionalString(data, 'source'),
    reason: optionalString(data, 'reason'),
    notificationType: optionalString(data, 'notification_type'),
    message: optionalString(data, 'message'),
    prompt: optionalString(data, 'prompt'),
    agentId: optionalString(data, 'agent_id'),
    lastAssistantMessage: optionalString(data, 'last_assistant_message'),
    stopHookActive: data['stop_hook_active'] === true,
    toolName: optionalString(data, 'tool_name'),
    toolUseId: optionalString(data, 'tool_use_id'),
    toolInput: data['tool_input'] ?? null,
    toolResponse: data['tool_response'] ?? null,
    durationMs: optionalDuration(data, 'duration_ms'),
    runningAgents: runningAgentsOf(data),
  };
}

const agentTaskTypes: ReadonlySet<unknown> = new Set(['subagent', 'teammate', 'workflow']);
const finishedTaskStatuses: ReadonlySet<unknown> = new Set([
  'completed',
  'failed',
  'killed',
  'stopped',
  'cancelled',
]);

function runningAgentsOf(data: Record<string, unknown>): number | null {
  const tasks = data['background_tasks'];
  if (!Array.isArray(tasks)) return null;
  const stoppedAgentId = data['agent_id'];
  return tasks.filter(
    (task) =>
      isRecord(task) &&
      agentTaskTypes.has(task['type']) &&
      !finishedTaskStatuses.has(task['status']) &&
      (typeof stoppedAgentId !== 'string' || task['id'] !== stoppedAgentId),
  ).length;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function requiredString(data: Record<string, unknown>, field: string): string {
  const value = data[field];
  if (typeof value !== 'string' || value === '') {
    throw new TypeError(`Hook input has no ${field}`);
  }
  return value;
}

function optionalString(data: Record<string, unknown>, field: string): string | null {
  const value = data[field];
  return typeof value === 'string' ? value : null;
}

function optionalDuration(data: Record<string, unknown>, field: string): number | null {
  const value = data[field];
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
}
