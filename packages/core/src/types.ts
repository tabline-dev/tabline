import type { StepStatus } from './step-status.ts';

export const cardStatuses = ['backlog', 'in_progress', 'done'] as const;
export type CardStatus = (typeof cardStatuses)[number];

export const sessionStates = ['working', 'asking', 'done', 'idle', 'paused', 'ended'] as const;
export type SessionState = (typeof sessionStates)[number];

export const pauseReasons = ['usage', 'manual'] as const;
export type PauseReason = (typeof pauseReasons)[number];

export const usageWindowNames = ['five-hour', 'seven-day'] as const;
export type UsageWindowName = (typeof usageWindowNames)[number];

export interface UsageWindow {
  readonly usedPercent: number;
  readonly resetsAt: string;
}

export interface UsageWindows {
  readonly fiveHour: UsageWindow | null;
  readonly sevenDay: UsageWindow | null;
}

export interface UsageSnapshot extends UsageWindows {
  readonly observedAt: string;
}

export interface UsageLimit {
  readonly window: UsageWindowName;
  readonly usedPercent: number;
  readonly resetsAt: string;
  readonly pauseAtPercent: number;
  readonly pausedUntil: string;
}

export const sessionTitleKinds = ['ai-title', 'agent-name', 'custom-title'] as const;
export type SessionTitleKind = (typeof sessionTitleKinds)[number];

export interface SessionTitle {
  readonly text: string;
  readonly kind: SessionTitleKind;
}

export const cardCreators = ['user', 'agent'] as const;
export type CardCreator = (typeof cardCreators)[number];

export const userAuthor = 'user';
export const deviceAuthorPrefix = 'device:';

export function deviceAuthor(deviceId: number): string {
  return `${deviceAuthorPrefix}${String(deviceId)}`;
}

export function isSessionAuthor(author: string): boolean {
  return author !== userAuthor && !author.startsWith(deviceAuthorPrefix);
}

export const cardEventActions = [
  'added',
  'edited',
  'checked',
  'unchecked',
  'moved',
  'deleted',
  'restored',
  'started',
  'paused',
  'resumed',
  'returned',
  'sent',
  'asked',
  'ended',
] as const;
export type CardEventAction = (typeof cardEventActions)[number];

export const cardEventSubjects = ['card', 'list', 'step', 'substep', 'note', 'session'] as const;
export type CardEventSubject = (typeof cardEventSubjects)[number];

export interface CardEvent {
  readonly id: number;
  readonly at: string;
  readonly by: string;
  readonly action: CardEventAction;
  readonly subject: CardEventSubject;
  readonly text: string;
  readonly place: string | null;
  readonly list: string | null;
  readonly before: string | null;
}

export interface CardHistoryPage {
  readonly events: readonly CardEvent[];
  readonly hasOlder: boolean;
  readonly deviceNames: Readonly<Record<string, string>>;
}

export type ItemPlacement =
  | { readonly to: number; readonly before?: never; readonly after?: never }
  | { readonly before: number; readonly to?: never; readonly after?: never }
  | { readonly after: number; readonly to?: never; readonly before?: never };

export interface Project {
  readonly id: number;
  readonly path: string;
  readonly name: string;
}

export interface Space {
  readonly id: number;
  readonly name: string;
  readonly folders: readonly string[];
  readonly createdAt: string;
}

export interface SpaceFolderCheck {
  readonly path: string;
  readonly exists: boolean;
}

export interface FolderEntry {
  readonly name: string;
  readonly path: string;
  readonly hidden: boolean;
}

export interface FolderListing {
  readonly path: string;
  readonly parent: string | null;
  readonly truncated: boolean;
  readonly folders: readonly FolderEntry[];
}

export interface Card {
  readonly id: number;
  readonly projectId: number;
  readonly title: string;
  readonly description: string;
  readonly status: CardStatus;
  readonly createdBy: CardCreator;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly autoSend: boolean;
  readonly pauseAtPercent: number | null;
}

export const attachmentSizeLimit = 25 * 1024 * 1024;
export const attachmentsPerEntryLimit = 10;

export interface Attachment {
  readonly id: number;
  readonly cardId: number;
  readonly noteId: number | null;
  readonly planItemId: number | null;
  readonly substepId: number | null;
  readonly name: string;
  readonly mime: string;
  readonly size: number;
  readonly storedName: string;
  readonly path: string;
  readonly createdAt: string;
  readonly createdBy: string;
}

const kilobyte = 1024;
const megabyte = 1024 * kilobyte;

export function fileSizeText(bytes: number): string {
  if (bytes < kilobyte) return `${String(bytes)} B`;
  if (bytes < megabyte) return `${String(Math.round(bytes / kilobyte))} KB`;
  return `${(bytes / megabyte).toFixed(1)} MB`;
}

export interface SessionFile {
  readonly id: number;
  readonly sessionId: string;
  readonly path: string;
  readonly title: string | null;
  readonly offeredAt: string | null;
  readonly firstSeenAt: string;
  readonly lastChangedAt: string;
}

export interface SessionFileEntry {
  readonly id: number;
  readonly name: string;
  readonly dir: string;
  readonly path: string;
  readonly size: number | null;
  readonly exists: boolean;
  readonly lastChangedAt: string;
  readonly offered: boolean;
  readonly title: string | null;
}

export interface CardFileEntry extends SessionFileEntry {
  readonly sessionId: string;
  readonly sessionTitle: string | null;
}

export interface SharedFileLink {
  readonly start: number;
  readonly end: number;
  readonly title: string;
  readonly fileId: number;
}

export const sharedFileTitleLimit = 200;

export function sharedFileTitle(title: string): string {
  return title
    .replaceAll('[', '(')
    .replaceAll(']', ')')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, sharedFileTitleLimit);
}

export function sharedFileNoteBody(title: string, fileId: number): string {
  return `[${sharedFileTitle(title)}](tabline-file:${String(fileId)})`;
}

const sharedFileLinkPattern = /\[([^\][\n]{1,200})\]\(tabline-file:([1-9][0-9]{0,14})\)/g;

export function sharedFileLinksOf(text: string): SharedFileLink[] {
  return [...text.matchAll(sharedFileLinkPattern)].map((match) => ({
    start: match.index,
    end: match.index + match[0].length,
    title: match[1] ?? '',
    fileId: Number(match[2]),
  }));
}

export const planListNameLimit = 40;

export interface PlanList {
  readonly id: number;
  readonly cardId: number;
  readonly name: string;
  readonly position: number;
  readonly working: boolean;
}

export interface Substep {
  readonly id: number;
  readonly stepId: number;
  readonly position: number;
  readonly text: string;
  readonly done: boolean;
  readonly doneAt: string | null;
  readonly doneBy: string | null;
  readonly addedBy: string;
  readonly editedAt: string | null;
  readonly editedBy: string | null;
  readonly attachments: readonly Attachment[];
}

export interface PlanItem {
  readonly id: number;
  readonly cardId: number;
  readonly listId: number;
  readonly position: number;
  readonly text: string;
  readonly done: boolean;
  readonly doneAt: string | null;
  readonly doneBy: string | null;
  readonly startedAt: string | null;
  readonly pausedAt: string | null;
  readonly sentAt: string | null;
  readonly takenAt: string | null;
  readonly awaitingSend: boolean;
  readonly doneUnseen: boolean;
  readonly addedBy: string;
  readonly editedAt: string | null;
  readonly editedBy: string | null;
  readonly substeps: readonly Substep[];
  readonly attachments: readonly Attachment[];
}

export function substepNumber(
  step: Pick<PlanItem, 'position'>,
  substep: Pick<Substep, 'position'>,
): string {
  return `${String(step.position)}.${String(substep.position)}`;
}

export interface Note {
  readonly id: number;
  readonly cardId: number;
  readonly author: string;
  readonly body: string;
  readonly createdAt: string;
  readonly attachments: readonly Attachment[];
}

export interface NumberedNote {
  readonly note: Note;
  readonly number: number;
}

export function numberNotes(notes: readonly Note[]): NumberedNote[] {
  const ids = notes.map((note) => note.id).toSorted((left, right) => left - right);
  return notes.map((note) => ({ note, number: ids.indexOf(note.id) + 1 }));
}

export interface Session {
  readonly id: string;
  readonly projectId: number;
  readonly cardId: number | null;
  readonly tmuxTarget: string | null;
  readonly tmuxSocket: string | null;
  readonly tmuxServerPid: number | null;
  readonly state: SessionState;
  readonly startedAt: string;
  readonly runStartedAt: string;
  readonly lastActivityAt: string;
  readonly lastMessage: string | null;
  readonly title: string | null;
  readonly titleKind: SessionTitleKind | null;
  readonly claudePid: number | null;
  readonly contextCardId: number | null;
  readonly pausedUntil: string | null;
  readonly pauseReason: PauseReason | null;
  readonly contextPercent: number | null;
  readonly costUsd: number | null;
  readonly cwd: string | null;
  readonly askingMessage: string | null;
  readonly claudeArgs: readonly string[] | null;
  readonly icon: string | null;
  readonly runningAgents: number;
}

export function agentsAwaitedBy(session: Pick<Session, 'state' | 'runningAgents'>): number {
  return session.state === 'done' || session.state === 'idle' ? session.runningAgents : 0;
}

export interface ProxySetting {
  readonly url: string;
  readonly noProxy: string;
}

export type SessionProxyChoice =
  | { readonly kind: 'board-default' }
  | { readonly kind: 'off' }
  | { readonly kind: 'custom'; readonly proxy: ProxySetting };

export type SessionProxyKind = SessionProxyChoice['kind'];

export type LaunchProxy =
  | { readonly kind: 'inherit' }
  | { readonly kind: 'off' }
  | { readonly kind: 'through'; readonly proxy: ProxySetting };

export interface LaunchProfileFields {
  readonly name: string;
  readonly command: string;
  readonly environment: Readonly<Record<string, string>>;
  readonly args: readonly string[];
}

export interface LaunchProfile extends LaunchProfileFields {
  readonly id: number;
  readonly createdAt: string;
}

export interface LaunchProfileVariableView {
  readonly name: string;
  readonly value: string | null;
}

export interface LaunchProfileView {
  readonly id: number;
  readonly name: string;
  readonly command: string;
  readonly args: readonly string[];
  readonly environment: readonly LaunchProfileVariableView[];
  readonly sessionCount: number;
}

export interface LaunchProfileChoice {
  readonly id: number;
  readonly name: string;
}

export interface SessionLaunchProfile {
  readonly profileId: number | null;
  readonly profiles: readonly LaunchProfileChoice[];
  readonly running: boolean;
  readonly appliesAfterRestart: boolean;
}

export interface ProxyView {
  readonly url: string;
  readonly noProxy: string;
  readonly hasPassword: boolean;
}

export interface NamedSession {
  readonly id: string;
  readonly title: string;
}

export interface StaleSession extends NamedSession {
  readonly outsideBoard: boolean;
}

export interface BoardProxy {
  readonly proxy: ProxyView | null;
  readonly staleSessions: readonly StaleSession[];
}

export interface SessionRestart extends NamedSession {
  readonly error: string | null;
}

export interface StaleSessionsRestart {
  readonly sessions: readonly SessionRestart[];
}

export interface ProxyStatus {
  readonly effective: { readonly url: string } | null;
  readonly matchesSaved: boolean;
}

export interface SessionProxy {
  readonly kind: SessionProxyKind;
  readonly custom: ProxyView | null;
  readonly boardDefault: ProxyView | null;
  readonly running: boolean;
  readonly status: ProxyStatus | null;
}

export const proxyCheckOutcomes = [
  'unreachable',
  'needs-credentials',
  'network-refused',
  'reachable',
] as const;

export type ProxyCheckOutcome = (typeof proxyCheckOutcomes)[number];

export interface ProxyCheck {
  readonly outcome: ProxyCheckOutcome;
  readonly message: string;
}

export const sessionIconLengthLimit = 16;

const emojiStart = /^\p{Emoji}/u;
const emojiPresentation = /\p{Emoji_Presentation}|\uFE0F|\u20E3/u;

const sessionImageIconPattern = /^image:([0-9a-f]{64})$/;

export function sessionImageIconOf(contentHash: string): string {
  return `image:${contentHash}`;
}

export function sessionImageIconHash(icon: string): string | null {
  return sessionImageIconPattern.exec(icon)?.[1] ?? null;
}

export function isSessionImageIcon(icon: string): boolean {
  return sessionImageIconHash(icon) !== null;
}

export function isSessionIcon(text: string): boolean {
  if (isSessionImageIcon(text)) return true;
  if (text.length === 0 || text.length > sessionIconLengthLimit) return false;
  const graphemes = [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(text)];
  return graphemes.length === 1 && emojiStart.test(text) && emojiPresentation.test(text);
}

export interface QuestionOption {
  readonly label: string;
  readonly description: string;
}

export interface AskedQuestion {
  readonly question: string;
  readonly header: string;
  readonly multiSelect: boolean;
  readonly options: readonly QuestionOption[];
}

export type QuestionAnswers = Readonly<Record<string, string>>;

export interface SessionQuestion {
  readonly id: number;
  readonly sessionId: string;
  readonly toolUseId: string;
  readonly questions: readonly AskedQuestion[];
  readonly createdAt: string;
}

export interface QuestionExchange {
  readonly question: string;
  readonly answer: string | null;
  readonly abandoned?: true;
}

export type QuestionAsker = 'user' | 'session';

export interface PastQuestion {
  readonly id: number;
  readonly sessionId: string;
  readonly askedBy: QuestionAsker;
  readonly itemId: number | null;
  readonly otherItemIds?: readonly number[];
  readonly substepId?: number;
  readonly askedAt: string;
  readonly exchanges: readonly QuestionExchange[];
}

export const multiSelectSeparator = ', ';

export interface CardView {
  readonly card: Card;
  readonly project: Project;
  readonly lists: readonly PlanList[];
  readonly items: readonly PlanItem[];
  readonly notes: readonly Note[];
  readonly sessions: readonly Session[];
  readonly question: SessionQuestion | null;
  readonly pastQuestions: readonly PastQuestion[];
  readonly liveSessionOutOfReach?: true;
  readonly deviceNames?: Readonly<Record<string, string>>;
  readonly viewedBy?: string;
}

export interface DoneStep {
  readonly id: number;
  readonly text: string;
  readonly doneAt: string;
}

export interface OpenStep {
  readonly id: number;
  readonly text: string;
  readonly status: StepStatus;
}

export interface NotePreview {
  readonly body: string;
  readonly createdAt: string;
}

export interface CardSummary {
  readonly card: Card;
  readonly projectName: string;
  readonly doneCount: number;
  readonly itemCount: number;
  readonly latestSession: Session | null;
  readonly currentSession: Session | null;
  readonly recentDoneSteps: readonly DoneStep[];
  readonly latestDoneSteps: readonly DoneStep[];
  readonly nextSteps: readonly OpenStep[];
  readonly openStepCount: number;
  readonly pausedStepCount: number;
  readonly lastNote: NotePreview | null;
}

export interface SessionSummary {
  readonly session: Session;
  readonly projectName: string;
  readonly projectPath: string;
  readonly cardTitle: string | null;
}

export interface TrackedSession {
  readonly id: string;
  readonly state: SessionState;
  readonly cardId: number | null;
  readonly cardTitle: string | null;
}

export interface MachineSession {
  readonly id: string;
  readonly title: string;
  readonly cwd: string;
  readonly lastActivityAt: string;
  readonly live: false;
  readonly cardId: number | null;
}

export interface MachineSessionList {
  readonly sessions: readonly SessionSummary[];
  readonly machine: readonly MachineSession[];
  readonly complete: boolean;
  readonly home: string;
}

export type BotLaunchStage = 'telegram' | 'bot-father' | 'bot-chat';
export type LaunchStage = BotLaunchStage | 'claude';

export interface LaunchStages {
  readonly stages: readonly LaunchStage[];
}

export const telegramStates = [
  'signed-out',
  'awaiting-code',
  'awaiting-password',
  'signed-in',
  'session-expired',
] as const;
export type TelegramState = (typeof telegramStates)[number];

export interface TelegramAccountSummary {
  readonly userId: string;
  readonly username: string | null;
  readonly phone: string | null;
}

export interface TelegramPrerequisites {
  readonly plugin: boolean;
  readonly bun: boolean;
}

export interface TelegramSessionBot {
  readonly sessionId: string;
  readonly sessionTitle: string | null;
  readonly username: string;
  readonly sessionState: SessionState;
}

export interface TelegramStatus {
  readonly state: TelegramState;
  readonly enabled: boolean;
  readonly account: TelegramAccountSummary | null;
  readonly prerequisites: TelegramPrerequisites;
  readonly viewer: Viewer;
  readonly sessionBots: readonly TelegramSessionBot[];
}

export interface TelegramBot {
  readonly id: number;
  readonly telegramBotId: string;
  readonly username: string;
  readonly token: string;
  readonly sessionId: string | null;
  readonly reservedFor: string | null;
  readonly reservedAt: string | null;
  readonly createdAt: string;
  readonly releasedAt: string | null;
}

export type TelegramBotHolder =
  | { readonly kind: 'this-session' }
  | {
      readonly kind: 'other-session';
      readonly sessionId: string;
      readonly sessionTitle: string | null;
      readonly cardId: number | null;
    }
  | { readonly kind: 'reserved' }
  | { readonly kind: 'free' };

export interface TelegramBotChoice {
  readonly username: string;
  readonly name: string | null;
  readonly holder: TelegramBotHolder;
}

export interface SessionTelegramBots {
  readonly bots: readonly TelegramBotChoice[];
}

export interface SessionTelegram {
  readonly bot: { readonly username: string } | null;
  readonly ownBot: boolean;
  readonly declined: boolean;
  readonly connectable: boolean;
  readonly outsideBoard: boolean;
  readonly instructions: string | null;
  readonly instructionsApplyAfterRestart: boolean;
}

export const botProfileParts = ['name', 'description', 'about', 'userpic', 'commands'] as const;
export type BotProfilePart = (typeof botProfileParts)[number];

export interface BotMenuCommand {
  readonly command: string;
  readonly description: string;
}

export type BotAvatarType = 'png' | 'jpeg';

export interface TelegramBotProfile {
  readonly nameTemplate: string;
  readonly description: string;
  readonly about: string;
  readonly commands: readonly BotMenuCommand[];
  readonly avatar: BotAvatarType | null;
}

export interface BotProfileFailure {
  readonly username: string;
  readonly reason: string;
}

export interface BotProfileQueue {
  readonly state: 'up-to-date' | 'updating' | 'waiting';
  readonly bots: number;
  readonly waitSeconds: number | null;
  readonly failures: readonly BotProfileFailure[];
}

export const tunnelStates = ['off', 'connecting', 'connected', 'reconnecting'] as const;
export type TunnelState = (typeof tunnelStates)[number];

export interface RemoteStatus {
  readonly configured: boolean;
  readonly enabled: boolean;
  readonly relayUrl: string | null;
  readonly tunnel: TunnelState;
  readonly lastError: string | null;
}

export type Viewer = 'local' | 'remote';

export interface RemoteView extends RemoteStatus {
  readonly viewer: Viewer;
}

export interface PairingLink {
  readonly code: string;
  readonly url: string;
  readonly expiresAt: string;
}

export const deviceAccessLevels = ['full', 'limited'] as const;
export type DeviceAccessLevel = (typeof deviceAccessLevels)[number];

export const deviceSessionReaches = ['own', 'selected'] as const;
export type DeviceSessionReach = (typeof deviceSessionReaches)[number];

export interface DevicePermissions {
  readonly access: DeviceAccessLevel;
  readonly sees: DeviceSessionReach;
  readonly selectedSessionIds: readonly string[];
  readonly canCreateSessions: boolean;
  readonly allowedFolders: readonly string[];
  readonly sessionLimit: number | null;
}

export interface Device {
  readonly id: number;
  readonly name: string;
  readonly createdAt: string;
  readonly pairedAt: string;
  readonly lastSeenAt: string | null;
  readonly signedOutAt: string | null;
  readonly permissions: DevicePermissions;
}

export interface ListedDevice extends Device {
  readonly linkExpiresAt: string | null;
}

export interface AccessView {
  readonly viewer: Viewer;
  readonly opensFiles: boolean;
  readonly permissions: DevicePermissions;
}

export interface RelayServerSettings {
  readonly host: string;
  readonly port: number;
  readonly user: string;
  readonly domain: string;
  readonly keyPath: string | null;
}

export interface HostKeyView {
  readonly type: string;
  readonly fingerprint: string;
}

export interface HostKeyOffer extends HostKeyView {
  readonly previous: HostKeyView | null;
}

export interface SshKeyChoice {
  readonly name: string;
  readonly path: string;
}

export interface SshKeyList {
  readonly keys: readonly SshKeyChoice[];
  readonly agent: boolean;
}

export interface ServerCheck {
  readonly name: string;
  readonly ok: boolean;
  readonly reason: string;
}

export type RelayJobKind = 'deploy' | 'remove';
export type RelayJobState = 'running' | 'done' | 'failed';
export type RelayStepState = 'pending' | 'running' | 'done' | 'failed';

export interface RelayJobStep {
  readonly name: string;
  readonly state: RelayStepState;
  readonly output: string;
}

export const cancelledJobError = 'Cancelled';

export interface RelayJob {
  readonly kind: RelayJobKind;
  readonly state: RelayJobState;
  readonly steps: readonly RelayJobStep[];
  readonly error: string | null;
}

export interface RelayServerView {
  readonly settings: RelayServerSettings | null;
  readonly hostKey: HostKeyView | null;
  readonly relayUrl: string | null;
  readonly relayReachable: boolean;
  readonly deployedVersion: string | null;
  readonly boardRelayVersion: string;
  readonly job: RelayJob | null;
}

export type AccountPlan = 'free' | 'trial' | 'pro';

export interface CloudPlan {
  readonly id: string;
  readonly months: number;
  readonly price: string;
}

export interface CloudPayment {
  readonly id: number;
  readonly createdAt: string;
  readonly planId: string;
  readonly months: number;
  readonly amount: string;
  readonly status: string;
  readonly receiptUrl: string | null;
}

export interface CloudSession {
  readonly id: number;
  readonly name: string;
  readonly createdAt: string;
  readonly lastSeenAt: string;
  readonly current: boolean;
}

export interface CloudAccount {
  readonly email: string;
  readonly plan: AccountPlan;
  readonly proUntil: string | null;
  readonly payments: readonly CloudPayment[];
  readonly plans: readonly CloudPlan[];
  readonly sessions: readonly CloudSession[];
}

export interface ReleaseNotes {
  readonly added: readonly string[];
  readonly fixed: readonly string[];
}

export interface ReleaseView {
  readonly current: string;
  readonly currentNotes: ReleaseNotes;
  readonly available: string | null;
  readonly availableNotes: ReleaseNotes | null;
  readonly updateCommand: string | null;
}

export interface AccountView {
  readonly signedIn: boolean;
  readonly email: string | null;
  readonly plan: AccountPlan;
  readonly proUntil: string | null;
  readonly payments?: readonly CloudPayment[];
  readonly plans: readonly CloudPlan[];
  readonly sessions?: readonly CloudSession[];
  readonly cloudUrl: string;
  readonly cloudKey: string | null;
  readonly offline: boolean;
  readonly pendingEmail: string | null;
  readonly viewer: Viewer;
}

export type WaitlistPlan = 'pro' | 'team';

export interface WaitlistSignUp {
  readonly joined: true;
  readonly email: string;
  readonly plan: WaitlistPlan;
}

export const boardScreens = [
  'card',
  'plan on phone',
  'notes on phone',
  'files on phone',
  'terminal on phone',
  'remote access',
  'remote telegram',
  'profile',
  'settings appearance',
  'settings notifications',
  'settings launch-profiles',
  'settings network',
  'settings spaces',
  'settings states',
  'settings layout',
  'settings privacy',
  'settings shortcuts',
] as const;

export type BoardScreen = (typeof boardScreens)[number];

export interface StatisticsState {
  readonly available: boolean;
  readonly allowed: boolean | null;
}

export interface TourState {
  readonly welcomeDismissed: boolean;
  readonly demo: { readonly spaceId: number; readonly cardId: number } | null;
}
