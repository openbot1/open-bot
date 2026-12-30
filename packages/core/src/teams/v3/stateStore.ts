/**
 * Agent Teams v3 — trạng thái v3 bền vững trên disk (v1.11, Đội T3).
 *
 * File `teams-v3/<teamId>/v3.json` (ghi nguyên tử temp + rename,
 * mode 0600, cùng mẫu TeamV2Store): cấu hình v3, lead mode + lịch
 * sử chuyển mode, challenge, log hội thoại team, panes tmux.
 * Team v1/v2 cũ không có file v3 → load trả về state mặc định
 * (migration trong suốt).
 */

import * as fs from 'node:fs';
import * as path from 'node:path';

import {
  defaultTeamV3State,
  MAX_PANE_LOG_LINES,
  MAX_TEAM_CHALLENGES,
  MAX_TEAM_CONVERSATION_ENTRIES,
  MAX_TEAM_LEAD_MODE_HISTORY,
  TEAM_V3_STATE_FILE,
  validateTeamV3Config,
  type TeamV3Config,
  type TeamV3State,
} from './types';
import { teamV3Dir } from './sessionRegistry';

/** Đường dẫn file trạng thái v3 của team. */
export function teamV3StatePath(baseDir: string, teamId: string): string {
  return path.join(teamV3Dir(baseDir), teamId, TEAM_V3_STATE_FILE);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isText(value: unknown, maxLength: number, allowEmpty = false): value is string {
  return typeof value === 'string'
    && value.length <= maxLength
    && (allowEmpty || value.trim().length > 0);
}

function isStringValue(value: unknown): value is string {
  return typeof value === 'string';
}

function isOptionalText(value: unknown, maxLength: number): boolean {
  return value === undefined || isText(value, maxLength, true);
}

function isOptionalStringValue(value: unknown): boolean {
  return value === undefined || typeof value === 'string';
}

function isTimestamp(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function isOptionalTimestamp(value: unknown): boolean {
  return value === undefined || isTimestamp(value);
}

// Pre-cap V3 releases appended lead-mode history without a retention bound.
// Read a bounded legacy window, then retain only the current 1,000-entry budget.
const MAX_LEGACY_TEAM_LEAD_MODE_HISTORY = MAX_TEAM_LEAD_MODE_HISTORY * 10;

/** Validate the complete persisted V3 snapshot before it reaches service methods. */
function validateTeamV3Snapshot(value: unknown, teamId: string): string[] {
  if (!isRecord(value)) return ['File v3 không phải JSON object.'];
  const errors: string[] = [];
  if (value.version !== 3 || value.teamId !== teamId) {
    errors.push('version/teamId không khớp team đang load.');
  }
  if (value.config !== undefined) {
    if (!isRecord(value.config)) errors.push('config phải là object.');
    else errors.push(...validateTeamV3Config(value.config as Partial<TeamV3Config>));
  }
  if (value.leadMode !== undefined
    && value.leadMode !== 'delegate' && value.leadMode !== 'implement') {
    errors.push('leadMode không hợp lệ.');
  }
  if (!isOptionalText(value.leadWorkerId, 128)) errors.push('leadWorkerId không hợp lệ.');
  if (!isOptionalStringValue(value.sessionId)) errors.push('sessionId không hợp lệ.');
  if (value.updatedAt !== undefined && !isTimestamp(value.updatedAt)) errors.push('updatedAt không hợp lệ.');

  if (value.leadModeHistory !== undefined
    && (!Array.isArray(value.leadModeHistory) || value.leadModeHistory.length > MAX_LEGACY_TEAM_LEAD_MODE_HISTORY)) {
    errors.push(`leadModeHistory phải là array, tối đa ${MAX_LEGACY_TEAM_LEAD_MODE_HISTORY} mục trong dữ liệu legacy.`);
  } else {
    for (const [index, entry] of (Array.isArray(value.leadModeHistory) ? value.leadModeHistory : []).entries()) {
      if (!isRecord(entry)
        || (entry.mode !== 'delegate' && entry.mode !== 'implement')
        || !isTimestamp(entry.at)
        || !isStringValue(entry.byName)) {
        errors.push(`leadModeHistory ${index + 1} không hợp lệ.`);
      }
    }
  }

  if (value.challenges !== undefined
    && (!Array.isArray(value.challenges) || value.challenges.length > MAX_TEAM_CHALLENGES)) {
    errors.push(`challenges phải là array, tối đa ${MAX_TEAM_CHALLENGES} mục.`);
  } else {
    const challengeIds = new Set<string>();
    const statuses = new Set(['open', 'answered', 'resolved']);
    for (const [index, entry] of (Array.isArray(value.challenges) ? value.challenges : []).entries()) {
      if (!isRecord(entry)
        || !isText(entry.id, 128)
        || entry.teamId !== teamId
        || !isText(entry.taskId, 128)
        || !isStringValue(entry.taskTitle)
        || !isText(entry.challengerId, 128)
        || !isStringValue(entry.challengerName)
        || !isText(entry.targetId, 128)
        || !isStringValue(entry.targetName)
        || !isStringValue(entry.conclusion)
        || !isText(entry.body, 2_000)
        || typeof entry.status !== 'string'
        || !statuses.has(entry.status)
        || !isOptionalText(entry.answer, 2_000)
        || !isOptionalText(entry.answeredBy, 128)
        || !isOptionalTimestamp(entry.answeredAt)
        || !isOptionalText(entry.resolution, 2_000)
        || !isOptionalText(entry.resolvedBy, 128)
        || !isOptionalTimestamp(entry.resolvedAt)
        || !isTimestamp(entry.createdAt)
        || !isTimestamp(entry.updatedAt)) {
        errors.push(`challenge ${index + 1} không hợp lệ.`);
        continue;
      }
      if (challengeIds.has(entry.id)) errors.push(`challenge id bị trùng: ${entry.id}.`);
      challengeIds.add(entry.id);
    }
  }

  const conversationKinds = new Set([
    'message', 'challenge', 'challenge-answer', 'challenge-resolved',
    'mode-switch', 'wave-advance', 'wave-blocked', 'file-override',
    'lifecycle', 'team-created', 'teammate-spawned',
  ]);
  if (value.conversation !== undefined
    && (!Array.isArray(value.conversation) || value.conversation.length > MAX_TEAM_CONVERSATION_ENTRIES)) {
    errors.push(`conversation phải là array, tối đa ${MAX_TEAM_CONVERSATION_ENTRIES} mục.`);
  } else {
    for (const [index, entry] of (Array.isArray(value.conversation) ? value.conversation : []).entries()) {
      if (!isRecord(entry)
        || !isTimestamp(entry.at)
        || typeof entry.kind !== 'string'
        || !conversationKinds.has(entry.kind)
        || !isStringValue(entry.fromName)
        || !isOptionalText(entry.fromId, 128)
        || !isOptionalText(entry.taskId, 128)
        || !isStringValue(entry.body)) {
        errors.push(`conversation entry ${index + 1} không hợp lệ.`);
      }
    }
  }

  if (value.panes !== undefined && (!Array.isArray(value.panes) || value.panes.length > 32)) {
    errors.push('panes phải là array, tối đa 32 pane.');
  } else {
    const paneIds = new Set<string>();
    const coordinates = new Set<string>();
    const roles = new Set(['lead', 'teammate']);
    const teammateStatuses = new Set(['idle', 'working', 'waiting', 'blocked', 'done', 'failed']);
    for (const [index, entry] of (Array.isArray(value.panes) ? value.panes : []).entries()) {
      if (!isRecord(entry)
        || !isText(entry.teammateId, 128)
        || !isStringValue(entry.name)
        || typeof entry.role !== 'string'
        || !roles.has(entry.role)
        || typeof entry.status !== 'string'
        || !teammateStatuses.has(entry.status)
        || !isOptionalStringValue(entry.currentTaskTitle)
        || !Number.isSafeInteger(entry.row)
        || (entry.row as number) < 0 || (entry.row as number) > 31
        || !Number.isSafeInteger(entry.col)
        || (entry.col as number) < 0 || (entry.col as number) > 31
        || !Array.isArray(entry.logLines)
        || entry.logLines.length > MAX_PANE_LOG_LINES
        || !entry.logLines.every((line: unknown) => isRecord(line)
          && isTimestamp(line.at) && isText(line.line, 2_000))
        || typeof entry.focused !== 'boolean'
        || !isTimestamp(entry.updatedAt)) {
        errors.push(`pane ${index + 1} không hợp lệ.`);
        continue;
      }
      const paneId = entry.teammateId as string;
      const coordinate = (entry.row as number) + ':' + (entry.col as number);
      if (paneIds.has(paneId)) errors.push(`pane teammateId bị trùng: ${paneId}.`);
      if (coordinates.has(coordinate)) errors.push(`pane coordinate bị trùng: ${coordinate}.`);
      paneIds.add(paneId);
      coordinates.add(coordinate);
    }
    if ((Array.isArray(value.panes) ? value.panes : []).filter((pane: Record<string, unknown>) => pane.focused === true).length > 1) {
      errors.push('Chỉ một pane được focus tại một thời điểm.');
    }
  }
  return errors;
}

/** File-backed store cho trạng thái v3 của team. */
export class TeamV3Store {
  private readonly filePath: string;

  constructor(
    baseDir: string,
    private readonly teamId: string,
  ) {
    this.filePath = teamV3StatePath(baseDir, teamId);
  }

  /** Đường dẫn file trạng thái (để tool/UI hiển thị). */
  get path(): string {
    return this.filePath;
  }

  /** Validate trạng thái hiện tại trước khi bất kỳ lớp store nào được ghi. */
  validateForSave(state: unknown): string[] {
    const errors = validateTeamV3Snapshot(state, this.teamId);
    if (!isRecord(state)
      || !isRecord(state.config)
      || state.leadMode === undefined
      || !Array.isArray(state.leadModeHistory)
      || state.leadModeHistory.length > MAX_TEAM_LEAD_MODE_HISTORY
      || !Array.isArray(state.challenges)
      || !Array.isArray(state.conversation)
      || !Array.isArray(state.panes)
      || state.updatedAt === undefined) {
      errors.push('Không thể lưu snapshot V3 thiếu hoặc sai trường bắt buộc.');
    }
    return errors;
  }

  /** Đọc trạng thái v3; file v3 hỏng/không đúng shape phải fail closed. */
  load(): { state: TeamV3State; loadError?: string } {
    let raw: string;
    try {
      raw = fs.readFileSync(this.filePath, 'utf8');
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
        return { state: defaultTeamV3State(this.teamId) };
      }
      return {
        state: defaultTeamV3State(this.teamId),
        loadError: `Không đọc được file trạng thái v3: ${(err as Error).message}`,
      };
    }
    try {
      const parsed: unknown = JSON.parse(raw);
      const errors = validateTeamV3Snapshot(parsed, this.teamId);
      if (errors.length > 0) {
        return {
          state: defaultTeamV3State(this.teamId),
          loadError: 'File v3 có dữ liệu không hợp lệ: ' + errors.join(' '),
        };
      }
      const obj = parsed as TeamV3State;
      return {
        state: {
          ...obj,
          config: {
            ...defaultTeamV3State(this.teamId).config,
            ...(obj.config ?? {}),
            v2: { ...(obj.config?.v2 ?? {}) },
          },
          leadMode: obj.leadMode ?? obj.config?.leadMode ?? defaultTeamV3State(this.teamId).leadMode,
          leadModeHistory: [...(obj.leadModeHistory ?? [])].slice(-MAX_TEAM_LEAD_MODE_HISTORY),
          challenges: [...(obj.challenges ?? [])],
          conversation: [...(obj.conversation ?? [])],
          panes: (obj.panes ?? []).map((pane) => ({ ...pane, logLines: [...pane.logLines] })),
          updatedAt: obj.updatedAt ?? defaultTeamV3State(this.teamId).updatedAt,
        },
      };
    } catch (err) {
      return {
        state: defaultTeamV3State(this.teamId),
        loadError: `File v3 lỗi JSON: ${(err as Error).message}`,
      };
    }
  }

  /** Ghi trạng thái v3 (nguyên tử temp + rename, mode 0600). */
  save(state: TeamV3State): void {
    const errors = this.validateForSave(state);
    if (errors.length > 0) {
      throw new Error('Refusing to persist invalid Agent Teams v3 state: ' + errors.join(' '));
    }
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    const tmpPath = `${this.filePath}.tmp-${process.pid}`;
    fs.writeFileSync(tmpPath, JSON.stringify(state, null, 2), { mode: 0o600 });
    fs.renameSync(tmpPath, this.filePath);
  }
}
