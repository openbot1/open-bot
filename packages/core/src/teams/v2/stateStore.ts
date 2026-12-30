/**
 * Agent Teams v2 — trạng thái v2 bền vững trên disk (v1.10, Đội T3).
 *
 * File `teams-v2/<teamId>/v2.json` (ghi nguyên tử temp + rename,
 * mode 0600, cùng mẫu TeamsV109Store): cấu hình v2, assignment
 * lead giao, feedback reviewer, snapshot fork. Team v1 không có
 * file v2 → load trả về state mặc định (migration trong suốt).
 */

import * as fs from 'node:fs';
import * as path from 'node:path';

import {
  defaultTeamV2State,
  validateTeamV2Config,
  type TeamV2Config,
  type TeamV2State,
} from './types';

/** Thư mục v2 của một team: `<baseDir>/teams-v2/<teamId>/`. */
export function teamV2Dir(baseDir: string, teamId: string): string {
  return path.join(baseDir, 'teams-v2', teamId);
}

/** Đường dẫn file trạng thái v2 của team. */
export function teamV2StatePath(baseDir: string, teamId: string): string {
  return path.join(teamV2Dir(baseDir, teamId), 'v2.json');
}

/** File-backed store cho trạng thái v2 của team. */
export class TeamV2Store {
  private readonly filePath: string;

  constructor(baseDir: string, teamId: string) {
    this.filePath = teamV2StatePath(baseDir, teamId);
  }

  /** Đường dẫn file trạng thái (để tool/UI hiển thị). */
  get path(): string {
    return this.filePath;
  }

  /** Đọc trạng thái v2; chỉ file chưa tồn tại mới dùng migration mặc định. */
  load(): { state: TeamV2State; loadError?: string } {
    const teamId = this.teamIdFromPath();
    let raw: string;
    try {
      raw = fs.readFileSync(this.filePath, 'utf8');
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
        return { state: defaultTeamV2State(teamId) };
      }
      return {
        state: defaultTeamV2State(teamId),
        loadError: `Không đọc được file trạng thái v2: ${(err as Error).message}`,
      };
    }

    try {
      const parsed: unknown = JSON.parse(raw);
      const isRecord = (value: unknown): value is Record<string, unknown> =>
        typeof value === 'object' && value !== null && !Array.isArray(value);
      const isText = (value: unknown): value is string =>
        typeof value === 'string' && value.trim().length > 0;
      const isTimestamp = (value: unknown): value is number =>
        typeof value === 'number' && Number.isFinite(value) && value >= 0;
      const isOptionalText = (value: unknown): boolean =>
        value === undefined || typeof value === 'string';

      if (!isRecord(parsed)) {
        return { state: defaultTeamV2State(teamId), loadError: 'File v2 không phải JSON object.' };
      }

      const errors: string[] = [];
      if (parsed.version !== 2) errors.push('version phải bằng 2.');
      if (parsed.teamId !== teamId) errors.push('teamId không khớp thư mục lưu v2.');

      if (!isRecord(parsed.config)) {
        errors.push('config phải là object.');
      } else {
        const config = parsed.config;
        const requiredConfigFields = [
          'recommendedMinTeammates',
          'recommendedMaxTeammates',
          'allowOverRecommended',
          'tokenBudget',
          'tokenWarnRatio',
          'tokensPerTeammate',
          'tokensPerTask',
          'tokensPerMessage',
          'tokensPerFork',
          'claimLeaseMs',
          'heartbeatIntervalMs',
          'maxForkDepth',
          'maxConcurrentForks',
          'hookTimeoutMs',
        ];
        for (const field of requiredConfigFields) {
          if (!(field in config)) errors.push(`config thiếu ${field}.`);
        }
        if (typeof config.allowOverRecommended !== 'boolean') {
          errors.push('config.allowOverRecommended phải là boolean.');
        }
        if (!isOptionalText(config.taskCompletedHookCommand)) {
          errors.push('config.taskCompletedHookCommand phải là string nếu được đặt.');
        }
        errors.push(...validateTeamV2Config(config as unknown as Partial<TeamV2Config>));
      }

      if (!Array.isArray(parsed.assignments)) {
        errors.push('assignments phải là array.');
      } else {
        const assignmentTaskIds = new Set<string>();
        for (const [index, value] of parsed.assignments.entries()) {
          if (!isRecord(value)) {
            errors.push(`assignment ${index + 1} không phải object.`);
            continue;
          }
          if (!isText(value.taskId) || !isText(value.teammateId)
            || !isText(value.teammateName) || !isText(value.assignedById)
            || !isTimestamp(value.assignedAt)) {
            errors.push(`assignment ${index + 1} có trường không hợp lệ.`);
            continue;
          }
          if (assignmentTaskIds.has(value.taskId)) {
            errors.push(`assignment taskId bị trùng: ${value.taskId}.`);
          }
          assignmentTaskIds.add(value.taskId);
        }
      }

      if (!Array.isArray(parsed.reviewFeedback)) {
        errors.push('reviewFeedback phải là array.');
      } else {
        const feedbackTaskIds = new Set<string>();
        for (const [index, value] of parsed.reviewFeedback.entries()) {
          if (!isRecord(value)) {
            errors.push(`reviewFeedback ${index + 1} không phải object.`);
            continue;
          }
          if (!isText(value.taskId) || !isText(value.feedback)
            || !isText(value.reviewer) || !isTimestamp(value.at)) {
            errors.push(`reviewFeedback ${index + 1} có trường không hợp lệ.`);
            continue;
          }
          if (feedbackTaskIds.has(value.taskId)) {
            errors.push(`reviewFeedback taskId bị trùng: ${value.taskId}.`);
          }
          feedbackTaskIds.add(value.taskId);
        }
      }

      if (!Array.isArray(parsed.forks)) {
        errors.push('forks phải là array.');
      } else {
        const forkIds = new Set<string>();
        const parentForkIds: string[] = [];
        const forkStatuses = ['running', 'done', 'error', 'merged'];
        for (const [index, value] of parsed.forks.entries()) {
          if (!isRecord(value)) {
            errors.push(`fork ${index + 1} không phải object.`);
            continue;
          }
          if (!isText(value.id) || !isText(value.teamId) || value.teamId !== teamId
            || !isText(value.parentTaskId) || !isText(value.name) || !isText(value.task)
            || !isText(value.spawnedById) || !isText(value.spawnedByName)
            || typeof value.status !== 'string' || !forkStatuses.includes(value.status)
            || !Number.isSafeInteger(value.depth) || (value.depth as number) < 1
            || !Array.isArray(value.artifacts) || !value.artifacts.every((item) => isText(item))
            || typeof value.merged !== 'boolean'
            || !isTimestamp(value.createdAt) || !isTimestamp(value.updatedAt)) {
            errors.push(`fork ${index + 1} có trường không hợp lệ.`);
            continue;
          }
          if (forkIds.has(value.id)) errors.push(`fork id bị trùng: ${value.id}.`);
          forkIds.add(value.id);
          if (!isOptionalText(value.parentForkId)
            || !isOptionalText(value.resultSummary)
            || !isOptionalText(value.error)
            || (value.tokensUsed !== undefined
              && (typeof value.tokensUsed !== 'number' || !Number.isFinite(value.tokensUsed) || value.tokensUsed < 0))
            || (value.finishedAt !== undefined && !isTimestamp(value.finishedAt))) {
            errors.push(`fork ${index + 1} có metadata không hợp lệ.`);
          }
          if (typeof value.parentForkId === 'string') parentForkIds.push(value.parentForkId);
          if (isRecord(parsed.config)
            && Number.isSafeInteger(parsed.config.maxForkDepth)
            && (value.depth as number) > (parsed.config.maxForkDepth as number)) {
            errors.push(`fork ${value.id} vượt maxForkDepth.`);
          }
        }
        for (const parentForkId of parentForkIds) {
          if (!forkIds.has(parentForkId)) {
            errors.push(`fork parentForkId không tồn tại: ${parentForkId}.`);
          }
        }
      }

      if (!isTimestamp(parsed.updatedAt)) errors.push('updatedAt không hợp lệ.');
      if (errors.length > 0) {
        return {
          state: defaultTeamV2State(teamId),
          loadError: 'File v2 có dữ liệu không hợp lệ: ' + errors.join(' '),
        };
      }

      return {
        state: {
          version: 2,
          teamId,
          config: { ...defaultTeamV2State('').config, ...(parsed.config as TeamV2Config) },
          assignments: parsed.assignments as TeamV2State['assignments'],
          reviewFeedback: parsed.reviewFeedback as TeamV2State['reviewFeedback'],
          forks: parsed.forks as TeamV2State['forks'],
          updatedAt: parsed.updatedAt as number,
        },
      };
    } catch (err) {
      return {
        state: defaultTeamV2State(teamId),
        loadError: `File v2 JSON hỏng: ${(err as Error).message}`,
      };
    }
  }

  /** Ghi trạng thái v2 (ghi nguyên tử, mode 0600). */
  save(state: TeamV2State): void {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    const payload: TeamV2State = { ...state, version: 2, updatedAt: Date.now() };
    const tmp = `${this.filePath}.tmp-${process.pid}`;
    fs.writeFileSync(tmp, JSON.stringify(payload, null, 2), { mode: 0o600 });
    fs.renameSync(tmp, this.filePath);
  }

  private teamIdFromPath(): string {
    return path.basename(path.dirname(this.filePath));
  }
}
