/**
 * Agent Teams v1 — persistence (v1.09, Đội T1).
 *
 * Lưu toàn bộ team vào một file JSON (`agent-teams-v109.json` trong
 * thư mục dữ liệu của app), ghi nguyên tử (temp + rename, mode 0600)
 * cùng mẫu registry của fleet / orchestra store. File hỏng → load
 * trả về danh sách rỗng (fail-closed, không crash app) và ghi rõ lỗi
 * qua `loadError`.
 *
 * Không chứa secret: team chỉ lưu tên/model/goal/task/message — model
 * là tên model, không phải API key.
 */

import * as fs from 'node:fs';
import * as path from 'node:path';

import {
  AGENT_TEAMS_V109_FILE,
  MAX_FORMER_TEAMMATES,
  MAX_TEAM_EVENTS,
  validateTeamV109Config,
  type AgentTeamV109,
  type TeamV109Config,
} from './types';

export interface TeamsV109FileData {
  version: 1;
  teams: AgentTeamV109[];
}

export interface TeamsV109StoreResult {
  teams: AgentTeamV109[];
  loadError?: string;
}

/**
 * Backfill former teammate identities for pre-tombstone V1 files.
 * Only retained teammate-removed events authorize migration; arbitrary
 * unknown mailbox ids still fail closed. load() never rewrites the source file.
 */
function migrateLegacyFormerTeammateHistory(team: AgentTeamV109): AgentTeamV109 {
  if (team.formerTeammates !== undefined
    || !Array.isArray(team.teammates)
    || !Array.isArray(team.messages)
    || !Array.isArray(team.events)) return team;

  const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value);
  const currentIds = new Set(
    team.teammates
      .filter((member) => isRecord(member) && typeof member.id === 'string')
      .map((member) => (member as unknown as Record<string, unknown>).id as string),
  );
  const removedAtById = new Map<string, number>();
  for (const event of team.events as unknown[]) {
    if (!isRecord(event)
      || event.type !== 'teammate-removed'
      || typeof event.teammateId !== 'string'
      || typeof event.at !== 'number'
      || !Number.isFinite(event.at)
      || event.at < 0) continue;
    removedAtById.set(event.teammateId, Math.max(
      removedAtById.get(event.teammateId) ?? 0,
      event.at,
    ));
  }

  // Mailbox writes in the legacy service validated both participants against
  // the live roster. A missing participant in a pre-tombstone file therefore
  // represents a former teammate. Prefer the exact retained removal event;
  // when that event has rolled out of the bounded 1,000-entry audit log,
  // use the oldest surviving audit timestamp as a conservative upper bound.
  // Every retained event follows the pruned removal event; any mailbox message
  // later than the oldest retained event cannot be proven to predate removal.
  // The next ordinary save persists the inferred tombstone.
  const latestMailboxAtById = new Map<string, number>();
  for (const message of team.messages as unknown[]) {
    if (!isRecord(message)
      || typeof message.createdAt !== 'number'
      || !Number.isFinite(message.createdAt)
      || message.createdAt < 0) continue;
    for (const participantId of [message.fromId, message.toId]) {
      if (typeof participantId !== 'string'
        || participantId === '*'
        || currentIds.has(participantId)) continue;
      latestMailboxAtById.set(participantId, Math.max(
        latestMailboxAtById.get(participantId) ?? 0,
        message.createdAt,
      ));
    }
  }

  const formerById = new Map<string, number>();
  for (const [participantId, latestMailboxAt] of latestMailboxAtById) {
    const recordedRemovalAt = removedAtById.get(participantId);
    if (recordedRemovalAt !== undefined) {
      // A retained event is authoritative; any later message remains invalid.
      if (latestMailboxAt <= recordedRemovalAt) {
        formerById.set(participantId, recordedRemovalAt);
      }
    } else if (team.events.length === MAX_TEAM_EVENTS) {
      // Only a full bounded audit log can explain a missing removal event:
      // TeamService truncates older entries once the retention limit is hit.
      // The first retained timestamp bounds messages that can safely be
      // migrated; using the mailbox's own latest timestamp would accept a
      // forged post-removal message by construction.
      const oldestRetainedEventAt = team.events.reduce<number | undefined>((oldest, event) => {
        if (!isRecord(event)
          || typeof event.at !== 'number'
          || !Number.isFinite(event.at)
          || event.at < 0) return oldest;
        return oldest === undefined ? event.at : Math.min(oldest, event.at);
      }, undefined);
      if (oldestRetainedEventAt !== undefined) {
        formerById.set(participantId, oldestRetainedEventAt);
      }
    }
  }

  if (formerById.size === 0 || formerById.size > MAX_FORMER_TEAMMATES) return team;
  return {
    ...team,
    formerTeammates: [...formerById].map(([id, removedAt]) => ({ id, removedAt })),
  };
}

/** File-backed store cho Agent Teams v1. */
export class TeamsV109Store {
  private readonly filePath: string;

  constructor(baseDir: string) {
    this.filePath = path.join(baseDir, AGENT_TEAMS_V109_FILE);
  }

  /** Đường dẫn file lưu (để tool/UI hiển thị). */
  get path(): string {
    return this.filePath;
  }

  /** Đọc toàn bộ team; file chưa có → rỗng; file hỏng → rỗng + loadError. */
  load(): TeamsV109StoreResult {
    let raw: string;
    try {
      raw = fs.readFileSync(this.filePath, 'utf8');
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return { teams: [] };
      return { teams: [], loadError: `Không đọc được file team: ${(err as Error).message}` };
    }
    try {
      const parsed: unknown = JSON.parse(raw);
      if (typeof parsed !== 'object' || parsed === null) {
        return { teams: [], loadError: 'File team không phải JSON object.' };
      }
      const data = parsed as Partial<TeamsV109FileData>;
      if (data.version !== 1) {
        return { teams: [], loadError: `File team sai version: ${String(data.version)} (expected 1).` };
      }
      if (!Array.isArray(data.teams)) {
        return { teams: [], loadError: 'File team thiếu mảng teams.' };
      }
      const parsedTeams = data.teams.filter(
        (t): t is AgentTeamV109 =>
          typeof t === 'object' && t !== null && typeof (t as AgentTeamV109).id === 'string',
      );
      if (parsedTeams.length !== data.teams.length) {
        return {
          teams: [],
          loadError: 'File team có một hoặc nhiều entry không hợp lệ hoặc thiếu id.',
        };
      }
      const teams = parsedTeams.map(migrateLegacyFormerTeammateHistory);
      const teamIds = new Set<string>();
      for (const [index, team] of teams.entries()) {
        const validationErrors = validateStoredTeam(team);
        if (validationErrors.length > 0) {
          return {
            teams: [],
            loadError: `File team có entry không hợp lệ tại vị trí ${index + 1}: ${validationErrors.join(' ')}`,
          };
        }
        if (teamIds.has(team.id)) {
          return { teams: [], loadError: `File team có id bị trùng: ${team.id}.` };
        }
        teamIds.add(team.id);
      }
      return { teams };
    } catch (err) {
      return { teams: [], loadError: `File team JSON hỏng: ${(err as Error).message}` };
    }
  }

  /** Ghi toàn bộ team (ghi nguyên tử, mode 0600). */
  save(teams: AgentTeamV109[]): void {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    const payload: TeamsV109FileData = { version: 1, teams };
    const tmp = `${this.filePath}.tmp-${process.pid}`;
    fs.writeFileSync(tmp, JSON.stringify(payload, null, 2), { mode: 0o600 });
    fs.renameSync(tmp, this.filePath);
  }

  /** Tìm một team theo id (undefined = không có); lỗi store phải được giữ nguyên. */
  find(teamId: string): AgentTeamV109 | undefined {
    const loaded = this.load();
    if (loaded.loadError) {
      throw new Error('Agent Teams store could not load: ' + loaded.loadError);
    }
    return loaded.teams.find((team) => team.id === teamId);
  }
}

/** Validate the complete persisted team shape before any service/dashboard consumer reads it. */
export function validateStoredTeam(team: unknown): string[] {
  if (typeof team !== 'object' || team === null || Array.isArray(team)) {
    return ['Team không phải object.'];
  }

  const errors: string[] = [];
  const record = team as Record<string, unknown>;
  const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value);
  const isText = (value: unknown): value is string =>
    typeof value === 'string' && value.trim().length > 0;
  const isFiniteTimestamp = (value: unknown): value is number =>
    typeof value === 'number' && Number.isFinite(value) && value >= 0;
  const optionalTextIsValid = (value: unknown): boolean =>
    value === undefined || typeof value === 'string';
  const optionalTimestampIsValid = (value: unknown): boolean =>
    value === undefined || isFiniteTimestamp(value);

  const teamId = isText(record.id) ? record.id : '';
  if (!teamId) errors.push('Team thiếu id.');
  if (!isText(record.name)) errors.push('Team thiếu tên.');
  if (!isText(record.goal)) errors.push('Team thiếu mục tiêu.');
  const leadId = isText(record.leadId) ? record.leadId : '';
  if (!leadId) errors.push('Team thiếu leadId.');
  if (!optionalTextIsValid(record.defaultModel)) errors.push('Team có defaultModel không hợp lệ.');
  if (!optionalTextIsValid(record.endReason)) errors.push('Team có endReason không hợp lệ.');
  if (!isFiniteTimestamp(record.createdAt)) errors.push('Team có createdAt không hợp lệ.');
  if (!isFiniteTimestamp(record.updatedAt)) errors.push('Team có updatedAt không hợp lệ.');

  const teamStatuses = ['active', 'paused', 'completed', 'dissolved'];
  if (typeof record.status !== 'string' || !teamStatuses.includes(record.status)) {
    errors.push('Team có status không hợp lệ.');
  }

  const teammates: Record<string, unknown>[] = [];
  const teammateIds = new Set<string>();
  const teammateWorkerIds = new Set<string>();
  const teammateNames = new Set<string>();
  const leadMemberIds = new Set<string>();
  if (!Array.isArray(record.teammates)) {
    errors.push('Team thiếu mảng teammates.');
  } else {
    if (record.teammates.length < 1 || record.teammates.length > 32) {
      errors.push('Team có số teammate ngoài giới hạn 1..32.');
    }
    for (const [index, member] of record.teammates.entries()) {
      if (!isRecord(member)) {
        errors.push(`Teammate ${index + 1} không phải object hợp lệ.`);
        continue;
      }
      teammates.push(member);
      const id = isText(member.id) ? member.id : '';
      const name = isText(member.name) ? member.name : '';
      if (!id) errors.push(`Teammate ${index + 1} thiếu id.`);
      else {
        if (teammateIds.has(id)) errors.push(`Trùng id teammate: ${id}.`);
        teammateIds.add(id);
      }
      if (!name) errors.push(`Teammate ${index + 1} thiếu tên.`);
      else {
        if (teammateNames.has(name)) errors.push(`Trùng tên teammate: ${name}.`);
        teammateNames.add(name);
      }

      if (member.role !== 'lead' && member.role !== 'teammate') {
        errors.push(`Teammate ${index + 1} có role không hợp lệ.`);
      } else if (member.role === 'lead' && id) {
        leadMemberIds.add(id);
      } else if (member.role === 'teammate' && id) {
        teammateWorkerIds.add(id);
      }
      const teammateStatuses = ['idle', 'working', 'waiting', 'blocked', 'done', 'failed'];
      if (typeof member.status !== 'string' || !teammateStatuses.includes(member.status)) {
        errors.push(`Teammate ${index + 1} có status không hợp lệ.`);
      }
      if (!Number.isSafeInteger(member.tasksDone) || (member.tasksDone as number) < 0) {
        errors.push(`Teammate ${index + 1} có tasksDone không hợp lệ.`);
      }
      if (!Number.isSafeInteger(member.tasksFailed) || (member.tasksFailed as number) < 0) {
        errors.push(`Teammate ${index + 1} có tasksFailed không hợp lệ.`);
      }
      for (const field of ['model', 'specialty', 'currentTaskId', 'partition', 'worktreePath']) {
        if (!optionalTextIsValid(member[field])) {
          errors.push(`Teammate ${index + 1} có ${field} không hợp lệ.`);
        }
      }
      if (!isFiniteTimestamp(member.createdAt) || !isFiniteTimestamp(member.updatedAt)) {
        errors.push(`Teammate ${index + 1} có timestamp không hợp lệ.`);
      }
    }
    const leadCount = teammates.filter((member) => member.role === 'lead').length;
    if (leadCount !== 1) errors.push(`Team phải có đúng 1 lead (hiện ${leadCount}).`);
    if (!leadMemberIds.has(leadId)) errors.push('leadId không trỏ tới teammate lead hợp lệ.');
  }

  const formerTeammateIds = new Map<string, number>();
  if (record.formerTeammates !== undefined) {
    if (!Array.isArray(record.formerTeammates)) {
      errors.push('Team có formerTeammates không phải array.');
    } else {
      if (record.formerTeammates.length > MAX_FORMER_TEAMMATES) {
        errors.push(`Team vượt quá ${MAX_FORMER_TEAMMATES} former teammate identities.`);
      }
      for (const [index, value] of record.formerTeammates.entries()) {
        if (!isRecord(value) || !isText(value.id) || !isFiniteTimestamp(value.removedAt)) {
          errors.push(`Former teammate ${index + 1} có trường không hợp lệ.`);
          continue;
        }
        if (teammateIds.has(value.id)) {
          errors.push(`Former teammate ${value.id} vẫn còn trong roster hiện tại.`);
        }
        if (formerTeammateIds.has(value.id)) {
          errors.push(`Trùng former teammate id: ${value.id}.`);
        } else {
          formerTeammateIds.set(value.id, value.removedAt);
        }
      }
    }
  }

  const tasks: Record<string, unknown>[] = [];
  const taskIds = new Set<string>();
  const taskDependencies = new Map<string, string[]>();
  const taskStatuses = ['pending', 'claimed', 'in-progress', 'done', 'failed', 'blocked'];
  if (!Array.isArray(record.tasks)) {
    errors.push('Team thiếu mảng tasks.');
  } else {
    if (record.tasks.length > 500) errors.push('Team vượt quá 500 task.');
    for (const [index, taskValue] of record.tasks.entries()) {
      if (!isRecord(taskValue)) {
        errors.push(`Task ${index + 1} không phải object hợp lệ.`);
        continue;
      }
      tasks.push(taskValue);
      const id = isText(taskValue.id) ? taskValue.id : '';
      if (!id) errors.push(`Task ${index + 1} thiếu id.`);
      else {
        if (taskIds.has(id)) errors.push(`Trùng id task: ${id}.`);
        taskIds.add(id);
      }
      if (!isText(taskValue.title)) errors.push(`Task ${index + 1} thiếu tiêu đề.`);
      if (typeof taskValue.status !== 'string' || !taskStatuses.includes(taskValue.status)) {
        errors.push(`Task ${index + 1} có status không hợp lệ.`);
      }
      if (!Array.isArray(taskValue.dependsOn)
        || !taskValue.dependsOn.every((value) => isText(value))) {
        errors.push(`Task ${index + 1} có dependsOn không hợp lệ.`);
      } else {
        const dependencies = taskValue.dependsOn as string[];
        if (new Set(dependencies).size !== dependencies.length) {
          errors.push(`Task ${index + 1} có dependency trùng lặp.`);
        }
        if (id) taskDependencies.set(id, dependencies);
      }
      if (!Array.isArray(taskValue.touchesFiles)
        || !taskValue.touchesFiles.every((value) => isText(value))) {
        errors.push(`Task ${index + 1} có touchesFiles không hợp lệ.`);
      }
      if (!Number.isSafeInteger(taskValue.priority)
        || (taskValue.priority as number) < 1
        || (taskValue.priority as number) > 5) {
        errors.push(`Task ${index + 1} có priority ngoài 1..5.`);
      }
      if (!Number.isSafeInteger(taskValue.attempts) || (taskValue.attempts as number) < 0) {
        errors.push(`Task ${index + 1} có attempts không hợp lệ.`);
      }
      if (!Number.isSafeInteger(taskValue.maxAttempts) || (taskValue.maxAttempts as number) < 1
        || (Number.isSafeInteger(taskValue.attempts)
          && (taskValue.attempts as number) > (taskValue.maxAttempts as number))) {
        errors.push(`Task ${index + 1} có maxAttempts không hợp lệ.`);
      }
      if (!optionalTextIsValid(taskValue.detail)
        || !optionalTextIsValid(taskValue.claimedBy)
        || !optionalTextIsValid(taskValue.resultSummary)
        || !optionalTextIsValid(taskValue.error)) {
        errors.push(`Task ${index + 1} có trường text không hợp lệ.`);
      }
      for (const field of ['claimedAt', 'startedAt', 'finishedAt']) {
        if (!optionalTimestampIsValid(taskValue[field])) {
          errors.push(`Task ${index + 1} có ${field} không hợp lệ.`);
        }
      }
      if (!isFiniteTimestamp(taskValue.createdAt) || !isFiniteTimestamp(taskValue.updatedAt)) {
        errors.push(`Task ${index + 1} có timestamp không hợp lệ.`);
      }
      if (taskValue.status === 'claimed' || taskValue.status === 'in-progress') {
        if (!isText(taskValue.claimedBy) || !teammateWorkerIds.has(taskValue.claimedBy)) {
          errors.push(`Task ${index + 1} có owner không hợp lệ.`);
        }
        if (!isFiniteTimestamp(taskValue.claimedAt)) {
          errors.push(`Task ${index + 1} đang active nhưng thiếu claimedAt.`);
        }
        if (taskValue.status === 'in-progress' && !isFiniteTimestamp(taskValue.startedAt)) {
          errors.push(`Task ${index + 1} đang in-progress nhưng thiếu startedAt.`);
        }
      }
    }
  }

  for (const member of teammates) {
    if (member.currentTaskId !== undefined
      && isText(member.currentTaskId)
      && !taskIds.has(member.currentTaskId)) {
      errors.push(`Teammate ${String(member.id)} trỏ tới currentTaskId không tồn tại.`);
    }
  }
  for (const [taskId, dependencies] of taskDependencies) {
    for (const dependencyId of dependencies) {
      if (!taskIds.has(dependencyId)) {
        errors.push(`Task ${taskId} có dependency không tồn tại: ${dependencyId}.`);
      }
      if (dependencyId === taskId) {
        errors.push(`Task ${taskId} phụ thuộc chính nó.`);
      }
    }
  }
  if (tasks.length === (Array.isArray(record.tasks) ? record.tasks.length : -1)
    && tasks.every((task) => isText(task.id)
      && Array.isArray(task.dependsOn)
      && task.dependsOn.every((value) => isText(value)))) {
    const dependencyById = new Map(tasks.map((task) => [task.id as string, task.dependsOn as string[]]));
    const visiting = new Set<string>();
    const visited = new Set<string>();
    const visit = (id: string): boolean => {
      if (visiting.has(id)) return true;
      if (visited.has(id)) return false;
      visiting.add(id);
      for (const dependencyId of dependencyById.get(id) ?? []) {
        if (dependencyById.has(dependencyId) && visit(dependencyId)) return true;
      }
      visiting.delete(id);
      visited.add(id);
      return false;
    };
    if ([...dependencyById.keys()].some((id) => visit(id))) {
      errors.push('Task dependencies có chu trình.');
    }
  }

  const messageKinds = ['request', 'result', 'question', 'broadcast'];
  const messageIds = new Set<string>();
  if (!Array.isArray(record.messages)) {
    errors.push('Team thiếu mảng messages.');
  } else {
    for (const [index, messageValue] of record.messages.entries()) {
      if (!isRecord(messageValue)) {
        errors.push(`Mailbox message ${index + 1} không phải object hợp lệ.`);
        continue;
      }
      if (!isText(messageValue.id)) errors.push(`Mailbox message ${index + 1} thiếu id.`);
      else {
        if (messageIds.has(messageValue.id)) errors.push(`Trùng id mailbox message: ${messageValue.id}.`);
        messageIds.add(messageValue.id);
      }
      if (messageValue.teamId !== teamId) errors.push(`Mailbox message ${index + 1} sai teamId.`);
      const messageCreatedAt = isFiniteTimestamp(messageValue.createdAt) ? messageValue.createdAt : null;
      if (messageCreatedAt === null) {
        errors.push(`Mailbox message ${index + 1} có createdAt không hợp lệ.`);
      }
      if (!isText(messageValue.fromId) || !isText(messageValue.fromName) || !isText(messageValue.toId)) {
        errors.push(`Mailbox message ${index + 1} có sender/recipient không hợp lệ.`);
      } else {
        const senderId = messageValue.fromId;
        const recipientId = messageValue.toId;
        const senderRemovedAt = formerTeammateIds.get(senderId);
        const recipientRemovedAt = recipientId === '*' ? undefined : formerTeammateIds.get(recipientId);
        if (!teammateIds.has(senderId) && senderRemovedAt === undefined) {
          errors.push(`Mailbox message ${index + 1} có sender không thuộc team.`);
        } else if (senderRemovedAt !== undefined
          && messageCreatedAt !== null && messageCreatedAt > senderRemovedAt) {
          errors.push(`Mailbox message ${index + 1} được gửi sau khi sender đã rời team.`);
        }
        if (recipientId !== '*' && !teammateIds.has(recipientId) && recipientRemovedAt === undefined) {
          errors.push(`Mailbox message ${index + 1} có recipient không thuộc team.`);
        } else if (recipientRemovedAt !== undefined
          && messageCreatedAt !== null && messageCreatedAt > recipientRemovedAt) {
          errors.push(`Mailbox message ${index + 1} được gửi sau khi recipient đã rời team.`);
        }
        if (recipientId !== '*' && senderId === recipientId) {
          errors.push(`Mailbox message ${index + 1} tự gửi cho chính mình.`);
        }
        if (recipientId === '*' && messageValue.kind === 'broadcast'
          && !leadMemberIds.has(senderId)) {
          errors.push(`Mailbox message ${index + 1} broadcast không do lead gửi.`);
        }
        if (messageValue.kind === 'question'
          && recipientId !== '*' && recipientId !== leadId) {
          errors.push(`Mailbox message ${index + 1} question không gửi cho lead.`);
        }
      }
      if (typeof messageValue.kind !== 'string' || !messageKinds.includes(messageValue.kind)) {
        errors.push(`Mailbox message ${index + 1} có kind không hợp lệ.`);
      }
      if (!isText(messageValue.body) || messageValue.body.length > 8000) {
        errors.push(`Mailbox message ${index + 1} có body không hợp lệ.`);
      }
      if (typeof messageValue.read !== 'boolean') {
        errors.push(`Mailbox message ${index + 1} có read không hợp lệ.`);
      }
      if (!optionalTextIsValid(messageValue.taskId)
        || (messageValue.taskId !== undefined && isText(messageValue.taskId) && !taskIds.has(messageValue.taskId))) {
        errors.push(`Mailbox message ${index + 1} có taskId không hợp lệ.`);
      }
      if (messageValue.kind === 'result' && !isText(messageValue.taskId)) {
        errors.push(`Mailbox message ${index + 1} result thiếu taskId.`);
      }
    }
  }

  if (!isRecord(record.config)) {
    errors.push('Team thiếu config hợp lệ.');
  } else {
    const config = record.config;
    if (!Number.isSafeInteger(config.maxTeammates)) {
      errors.push('Team có maxTeammates không hợp lệ.');
    }
    if (!Number.isSafeInteger(config.maxParallelTasks)) {
      errors.push('Team có maxParallelTasks không hợp lệ.');
    }
    if (!isFiniteTimestamp(config.claimTimeoutMs) || config.claimTimeoutMs === 0) {
      errors.push('Team có claimTimeoutMs không hợp lệ.');
    }
    if (!isFiniteTimestamp(config.taskTimeoutMs) || config.taskTimeoutMs === 0) {
      errors.push('Team có taskTimeoutMs không hợp lệ.');
    }
    errors.push(...validateTeamV109Config(config as unknown as Partial<TeamV109Config>));
    if (config.partitionMode !== 'directory' && config.partitionMode !== 'worktree') {
      errors.push('Team có partitionMode không hợp lệ.');
    }
    if (typeof config.allowQuestionsToLead !== 'boolean') {
      errors.push('Team có allowQuestionsToLead không hợp lệ.');
    }
    if (Number.isSafeInteger(config.maxTeammates)
      && teammates.length > (config.maxTeammates as number)) {
      errors.push('Team có số teammate vượt maxTeammates.');
    }
    if (Number.isSafeInteger(config.maxParallelTasks)
      && Number.isSafeInteger(config.maxTeammates)
      && (config.maxParallelTasks as number) > (config.maxTeammates as number)) {
      errors.push('maxParallelTasks không được vượt maxTeammates.');
    }
  }

  const eventTypes = [
    'created', 'teammate-added', 'teammate-removed', 'task-added',
    'task-claimed', 'task-started', 'task-done', 'task-failed',
    'task-released', 'message-sent', 'conflict-detected', 'paused',
    'resumed', 'completed', 'dissolved',
  ];
  if (!Array.isArray(record.events)) {
    errors.push('Team thiếu mảng events.');
  } else {
    if (record.events.length > 1000) errors.push('Team vượt quá 1000 event.');
    for (const [index, eventValue] of record.events.entries()) {
      if (!isRecord(eventValue)) {
        errors.push(`Team event ${index + 1} không phải object hợp lệ.`);
        continue;
      }
      if (!isFiniteTimestamp(eventValue.at)
        || typeof eventValue.type !== 'string'
        || !eventTypes.includes(eventValue.type)
        || !isText(eventValue.message)) {
        errors.push(`Team event ${index + 1} có cấu trúc không hợp lệ.`);
      }
      if (!optionalTextIsValid(eventValue.teammateId)
        || !optionalTextIsValid(eventValue.taskId)) {
        errors.push(`Team event ${index + 1} có tham chiếu không hợp lệ.`);
      }
    }
  }

  return errors;
}
