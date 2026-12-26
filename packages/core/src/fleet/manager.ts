/**
 * FleetManager (đội D) — điều phối tầng fleet đa người dùng.
 *
 * Một FleetManager giữ một thư mục gốc của fleet (`<root>/`):
 * - `fleet.json` — registry workspace (xem registry.ts).
 * - `fleet.jsonl` — audit chuỗi hash (xem audit.ts).
 * - `decisions.jsonl` — decision log chuỗi hash.
 * - `usage.jsonl` — usage ledger.
 * - `workspaces/<id>/` — thư mục dữ liệu riêng từng workspace.
 *
 * Thứ tự ghi như TeamStore: lưu state trước, ghi audit sau; nếu ghi
 * audit lỗi thì throw để caller biết (state đã đổi nhưng event thiếu).
 * Quyết định TỪ CHỐI (vd máy không đủ sức chứa) chỉ ghi vào decision
 * log (không có gì thay đổi nên không có audit event).
 *
 * Manager giữ FleetServiceManager trong bộ nhớ — sau khi app khởi
 * động lại, service được coi là 'stopped' cho tới khi start lại
 * (registry chỉ giữ trạng thái đã persist; getStatus kiểm tra
 * liveness của pid đã lưu để không báo chạy khi process đã chết).
 */
import * as fs from 'node:fs';
import * as net from 'node:net';
import * as path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { probeMachine, type ProbeDeps } from '../compute/probe';
import type { MachineProfile, PlannerPolicy } from '../compute/types';
import {
  appendFleetAuditEvent,
  appendFleetDecision,
  withFleetAuditTransaction,
  withFleetAuditTransactionAsync,
  listFleetAuditEvents,
  listFleetDecisions,
  verifyFleetAuditLog,
  verifyFleetDecisionLog,
} from './audit';
import type { AuditEvent, AuditVerifyResult } from '../team/audit';
import { checkFleetCapacity } from './capacity';
import {
  assertWorkspaceRootInsideFleet,
  resolveFleetWorkspaceRootInsideFleet,
  currentOsUser,
  getOsUserUid,
  isRunningPrivileged,
  probeOsUser,
  readWorkspaceFile,
  resolveIsolationLevel,
  writeWorkspaceFile,
} from './isolation';
import {
  FLEET_AUTO_PORT_MAX,
  FLEET_AUTO_PORT_MIN,
  createFleetWorkspace,
  findFleetWorkspace,
  loadFleetWorkspaces,
  pickFreePort,
  removeFleetWorkspace,
  renameFleetWorkspace,
  saveFleetWorkspaces,
  setFleetWorkspaceStatus,
  updateFleetWorkspace,
} from './registry';
import { FleetServiceManager } from './service';
import type { FleetServiceManagerOptions } from './service';
import { withFleetFileLock } from './fileLock';
import {
  measureWorkspaceUsage,
  readUsageSamplesFor,
  recordUsageSample,
  summarizeUsage,
} from './usage';
import type {
  CreateFleetWorkspaceInput,
  FleetCapacityCheck,
  FleetDecision,
  FleetMember,
  FleetRole,
  FleetStatusView,
  FleetUsageSummary,
  FleetWorkspace,
} from './types';

/**
 * Serialize workspace file access with registry removal across Desktop/CLI
 * processes. The lock lives beside the Fleet registry, not inside the data
 * root that deleteData cleanup removes. Hashing the ID keeps the lock path
 * independent of user-supplied workspace identifiers.
 */
function withFleetWorkspaceAccessLock<T>(rootDir: string, workspaceId: string, operation: () => T): T {
  const key = createHash('sha256').update(workspaceId).digest('hex');
  return withFleetFileLock(path.join(rootDir, `.workspace-access-${key}.lock`), operation);
}

export interface FleetManagerOptions {
  /** Thư mục gốc của fleet (vd <userData>/fleet). */
  rootDir: string;
  /** Hàm probe máy (inject để test dùng fake profile). */
  probeFn?: (deps?: ProbeDeps) => Promise<MachineProfile>;
  /** Tuỳ chọn cho FleetServiceManager (workerPath/spawnFn để test). */
  serviceOptions?: FleetServiceManagerOptions;
  /** Chính sách sức chứa (mặc định theo planner của compute). */
  capacityPolicy?: PlannerPolicy;
}

/** Kiểm tra port có đang trống trên loopback không (bind thử rồi đóng). */
async function isPortFree(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once('error', () => resolve(false));
    server.listen(port, '127.0.0.1', () => {
      server.close(() => resolve(true));
    });
  });
}

function isSameOrAncestorPath(parent: string, candidate: string): boolean {
  const relative = path.relative(parent, candidate);
  return relative === ''
    || (relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative));
}

function workspaceRootPathsOverlap(left: string, right: string): boolean {
  return isSameOrAncestorPath(left, right) || isSameOrAncestorPath(right, left);
}

type WorkspaceCleanupFileSystem = Pick<
  typeof fs,
  'rmSync' | 'mkdirSync' | 'renameSync' | 'lstatSync' | 'rmdirSync' | 'unlinkSync' | 'existsSync'
>;

/**
 * Remove the canonical workspace data root and then its legacy path alias.
 * A deterministic, no-overwrite quarantine directory makes interrupted cleanup
 * visible to retries; an existing marker always fails closed for manual recovery.
 */
export function removeCanonicalFleetWorkspaceRoot(
  canonicalRoot: string,
  legacyRoot: string,
  platform: NodeJS.Platform = process.platform,
  fileSystem: WorkspaceCleanupFileSystem = fs,
): void {
  const quarantineDir = legacyRoot === canonicalRoot
    ? undefined
    : path.join(
      path.dirname(legacyRoot),
      `.fleet-cleanup-${createHash('sha256').update(path.resolve(legacyRoot)).digest('hex').slice(0, 24)}`,
    );
  const quarantineEntry = quarantineDir ? path.join(quarantineDir, 'alias') : undefined;

  if (quarantineDir) {
    try {
      fileSystem.lstatSync(quarantineDir);
      throw new Error(
        `A prior Fleet cleanup quarantine remains at "${quarantineDir}"; inspect/remove it manually before retrying.`,
      );
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  }

  // Do not delete the canonical root until we know no earlier cleanup left a
  // quarantine artifact that still needs operator inspection.
  fileSystem.rmSync(canonicalRoot, { recursive: true, force: true });

  if (quarantineDir && quarantineEntry) {
    let legacyEntryPresent = true;
    try {
      fileSystem.lstatSync(legacyRoot);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') legacyEntryPresent = false;
      else throw error;
    }

    if (legacyEntryPresent) {
      // mkdir is an atomic no-overwrite reservation. A crash leaves a stable
      // marker that the next retry detects before deleting any more data.
      fileSystem.mkdirSync(quarantineDir, { mode: 0o700 });
      let movedAlias = false;
      try {
        fileSystem.renameSync(legacyRoot, quarantineEntry);
        movedAlias = true;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
          throw new Error(
            `Could not move the legacy workspace alias into quarantine "${quarantineDir}"; the suspended row requires manual recovery.`,
            { cause: error },
          );
        }
        // The alias disappeared before rename. Remove our empty reservation;
        // the final lstat below still detects any path recreated afterwards.
        fileSystem.rmdirSync(quarantineDir);
      }

      if (movedAlias) {
        let aliasEntry: ReturnType<typeof fs.lstatSync>;
        try {
          aliasEntry = fileSystem.lstatSync(quarantineEntry);
        } catch (error) {
          throw new Error(
            `Quarantined workspace alias is unavailable at "${quarantineEntry}"; keep the registry row suspended for manual recovery.`,
            { cause: error },
          );
        }
        if (!aliasEntry.isSymbolicLink()) {
          throw new Error(
            `Legacy workspace path was not a symlink/junction; preserved at "${quarantineEntry}". Refusing to release its suspended registry row.`,
          );
        }
        // Windows directory junctions must be removed with rmdir;
        // POSIX directory symlinks are unlinked as filesystem entries.
        if (platform === 'win32') fileSystem.rmdirSync(quarantineEntry);
        else fileSystem.unlinkSync(quarantineEntry);
        fileSystem.rmdirSync(quarantineDir);
      }
    }

    // A concurrent writer may have recreated the old path after quarantine.
    // Preserve it and keep the registry row suspended for recovery.
    try {
      fileSystem.lstatSync(legacyRoot);
      throw new Error('Legacy workspace path was recreated during cleanup; refusing to release its suspended registry row.');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  }

  if (fileSystem.existsSync(canonicalRoot)) {
    throw new Error('Canonical workspace data root still exists after recursive cleanup.');
  }
}
export class FleetManager {
  readonly rootDir: string;
  private readonly probeFn: (deps?: ProbeDeps) => Promise<MachineProfile>;
  private readonly services: FleetServiceManager;
  private readonly capacityPolicy?: PlannerPolicy;

  constructor(options: FleetManagerOptions) {
    if (typeof options.rootDir !== 'string' || options.rootDir.trim() === '') {
      throw new Error('FleetManager cần rootDir không rỗng.');
    }
    this.rootDir = path.resolve(options.rootDir);
    this.probeFn = options.probeFn ?? probeMachine;
    this.services = new FleetServiceManager({
      ...options.serviceOptions,
      // Initial start is called inside startService's transaction. Automatic
      // restarts acquire one transaction before spawn and keep it through
      // PID persistence, health and the final running-state transition.
      onSpawn: async (workspaceId, pid, restartCount, previousPid, transactionHeld) => {
        if (pid === undefined || pid <= 0) {
          throw new Error('Fleet service spawn did not return a valid PID.');
        }
        const persistStarting = () => {
          const latest = this.getWorkspace(workspaceId);
          if (latest.status !== 'active') {
            throw new Error(`Workspace "${latest.name}" is suspended; service start was refused.`);
          }
          if (restartCount > 0 && (latest.serviceState !== 'running' || latest.pid !== previousPid)) {
            throw new Error('automatic restart cancelled because the registry owner changed before spawn');
          }
          saveFleetWorkspaces(
            this.rootDir,
            updateFleetWorkspace(this.listWorkspaces(), workspaceId, {
              serviceState: 'starting',
              pid,
              lastError: undefined,
            }),
          );
        };
        if (restartCount === 0 || transactionHeld) {
          persistStarting();
        } else {
          // Keep compatibility for standalone service-manager integrations
          // which provide onSpawn but do not provide a restart transaction.
          await withFleetAuditTransactionAsync(this.rootDir, {
            actor: 'system',
            action: 'service.auto-restart.starting',
            target: `workspace:${workspaceId}`,
            detail: { previousPid, nextPid: pid, restartCount },
          }, async () => persistStarting());
        }
      },
      // Reserve the shared audit lock before an automatic replacement process
      // can be spawned. Recheck the exact old PID owner while holding it so a
      // stop transaction that won the lock cannot be followed by a late spawn.
      withAutoRestartTransaction: (workspaceId, previousPid, restartCount, operation) => {
        const detail: { previousPid: number | undefined; restartCount: number; nextPid?: number } = {
          previousPid,
          restartCount,
        };
        return withFleetAuditTransactionAsync(this.rootDir, {
          actor: 'system',
          action: 'service.auto-restart',
          target: `workspace:${workspaceId}`,
          detail,
        }, async () => {
          const latest = this.getWorkspace(workspaceId);
          if (latest.serviceState !== 'running' || latest.pid !== previousPid) {
            throw new Error('automatic restart cancelled because the registry owner changed before spawn');
          }
          const next = await operation();
          detail.nextPid = next.pid;
          return next;
        });
      },
      // Auto-restart is allowed only while the shared registry still records
      // this exact PID as the running service owner. Cross-process stop marks
      // the registry error/pending before killing the child.
      shouldRestart: (workspaceId, previousPid) => {
        try {
          const latest = this.getWorkspace(workspaceId);
          return latest.serviceState === 'running' && latest.pid === previousPid;
        } catch {
          return false;
        }
      },
      // After health succeeds, transition starting(new PID) to running under
      // the audit lock. A concurrent stop wins by changing the registry first.
      onRestart: async (workspaceId, previousPid, next, transactionHeld) => {
        const persistRunning = () => {
          const latest = this.getWorkspace(workspaceId);
          if (latest.serviceState !== 'starting' || latest.pid !== next.pid) {
            throw new Error('automatic restart cancelled because the registry owner changed');
          }
          if (next.state !== 'running' || next.pid === undefined) {
            throw new Error('automatic restart did not return a running process PID');
          }
          saveFleetWorkspaces(
            this.rootDir,
            updateFleetWorkspace(this.listWorkspaces(), workspaceId, {
              serviceState: 'running',
              pid: next.pid,
              lastError: undefined,
            }),
          );
        };
        if (transactionHeld) {
          persistRunning();
        } else {
          await withFleetAuditTransactionAsync(this.rootDir, {
            actor: 'system',
            action: 'service.auto-restart',
            target: `workspace:${workspaceId}`,
            detail: { previousPid, nextPid: next.pid },
          }, async () => persistRunning());
        }
      },
    });
    this.capacityPolicy = options.capacityPolicy;
  }

  // -------------------------------------------------------------------------
  // Registry
  // -------------------------------------------------------------------------

  listWorkspaces(): FleetWorkspace[] {
    return loadFleetWorkspaces(this.rootDir);
  }

  getWorkspace(id: string): FleetWorkspace {
    const ws = findFleetWorkspace(this.listWorkspaces(), id);
    if (!ws) throw new Error(`Không có workspace fleet "${id}".`);
    return ws;
  }

  /** Kiểm tra sức chứa cho một yêu cầu (probe máy tươi). */
  async checkCapacity(request: { cpuCores: number; ramBytes: number; diskBytes: number }): Promise<FleetCapacityCheck> {
    const profile = await this.probeFn();
    return checkFleetCapacity(profile, this.listWorkspaces(), request, this.capacityPolicy);
  }

  /**
   * Tạo workspace: kiểm tra sức chứa trước (không đủ → ghi decision
   * deny + throw, không tạo gì), rồi lưu registry, tạo thư mục
   * (0700), ghi audit + decision allow.
   */
  async createWorkspace(input: CreateFleetWorkspaceInput, actor?: string): Promise<FleetWorkspace> {
    const who = (actor ?? currentOsUser()).trim() || 'system';
    const id = input.id !== undefined && input.id.trim() !== '' ? input.id.trim() : `fw-${randomUUID()}`;
    const rootDir = resolveFleetWorkspaceRootInsideFleet(
      this.rootDir,
      input.rootDir !== undefined ? input.rootDir : path.join(this.rootDir, 'workspaces', id),
    );
    const cpuCores = input.cpuCores ?? 1;
    const ramBytes = input.ramBytes ?? 512 * 1024 ** 2;
    const diskBytes = input.diskBytes ?? 10 * 1024 ** 3;
    const profile = await this.probeFn();

    // Preliminary capacity/port checks provide fast feedback. Repeat all
    // shared-state checks under the cross-process audit lock before committing.
    const preliminary = this.listWorkspaces();
    const preliminaryCheck = checkFleetCapacity(profile, preliminary, { cpuCores, ramBytes, diskBytes }, this.capacityPolicy);
    if (!preliminaryCheck.ok) {
      appendFleetDecision(this.rootDir, {
        actor: who,
        action: 'workspace.create',
        target: `workspace:${input.name.trim()}`,
        decision: 'deny',
        reason: preliminaryCheck.reasonDetail ?? preliminaryCheck.reason ?? 'máy không đủ sức chứa.',
        detail: { cpuCores, ramBytes, diskBytes },
      });
      throw new Error(`Không tạo được workspace "${input.name.trim()}": ${preliminaryCheck.reasonDetail ?? preliminaryCheck.reason ?? 'máy không đủ sức chứa.'}`);
    }

    let port = input.port;
    if (port === undefined) {
      port = pickFreePort(preliminary);
      for (let attempt = 0; attempt < 20 && !(await isPortFree(port)); attempt++) {
        port += 1;
        if (port > FLEET_AUTO_PORT_MAX) port = FLEET_AUTO_PORT_MIN;
      }
      if (!(await isPortFree(port))) {
        throw new Error('Không tìm được port trống cho service fleet (đã thử 20 port).');
      }
    } else if (!(await isPortFree(port))) {
      throw new Error(`Port ${port} đang bị chiếm trên máy này.`);
    }

    const selectedPort = port as number;
    const osUserProbe = probeOsUser(input.osUser.trim());
    const isolation = resolveIsolationLevel({
      runningAsRoot: isRunningPrivileged(),
      osUserExists: osUserProbe.exists,
      platform: process.platform,
    });

    const result = await withFleetAuditTransactionAsync(this.rootDir, {
      actor: who,
      action: 'workspace.create',
      target: `workspace:${id}`,
      detail: {
        name: input.name.trim(),
        osUser: input.osUser.trim(),
        port: selectedPort,
        isolationLevel: isolation.level,
        cpuCores,
        ramBytes,
        diskBytes,
      },
    }, async () => {
      const currentList = this.listWorkspaces();
      const currentCheck = checkFleetCapacity(profile, currentList, { cpuCores, ramBytes, diskBytes }, this.capacityPolicy);
      if (!currentCheck.ok) {
        throw new Error(`Không tạo được workspace "${input.name.trim()}": ${currentCheck.reasonDetail ?? currentCheck.reason ?? 'máy không đủ sức chứa.'}`);
      }
      if (!(await isPortFree(selectedPort))) {
        throw new Error(`Port ${selectedPort} đã bị chiếm trước khi commit workspace.`);
      }
      // Resolve every existing root again under the shared mutation lock.
      // Lexical path equality alone misses symlink aliases and parent/child
      // overlaps that would let two workspaces share the same data tree.
      const canonicalRootDir = resolveFleetWorkspaceRootInsideFleet(this.rootDir, rootDir);
      for (const existing of currentList) {
        const existingRootDir = resolveFleetWorkspaceRootInsideFleet(this.rootDir, existing.rootDir);
        if (workspaceRootPathsOverlap(canonicalRootDir, existingRootDir)) {
          throw new Error('Workspace root overlaps an existing workspace root; workspaces must have separate directories.');
        }
      }
      const { list: next, workspace } = createFleetWorkspace(currentList, {
        ...input,
        id,
        port: selectedPort,
        rootDir: canonicalRootDir,
        cpuCores,
        ramBytes,
        diskBytes,
      });
      const finalWorkspace: FleetWorkspace = {
        ...workspace,
        isolationLevel: isolation.level,
        ...(isolation.reason !== undefined ? { isolationReason: isolation.reason } : {}),
      };
      const finalList = next.map((ws) => (ws.id === finalWorkspace.id ? finalWorkspace : ws));
      let createdRoot = false;
      try {
        // Re-resolve the real ancestor under the mutation lock so a symlinked
        // parent cannot redirect a not-yet-created workspace outside Fleet.
        const verifiedRootDir = resolveFleetWorkspaceRootInsideFleet(this.rootDir, finalWorkspace.rootDir);
        if (verifiedRootDir !== finalWorkspace.rootDir) {
          throw new Error('Workspace root changed while it was being created; refusing to write outside its canonical path.');
        }
        // A removed workspace may intentionally retain its directory when
        // deleteData is false. Never attach that orphaned, non-empty tree to a
        // different workspace ID: it can still contain the previous owner's
        // files or secrets even though its registry row is gone.
        if (fs.existsSync(finalWorkspace.rootDir) && fs.readdirSync(finalWorkspace.rootDir).length > 0) {
          throw new Error('Workspace root already contains data and is not registered; refusing to adopt its contents.');
        }
        if (!fs.existsSync(finalWorkspace.rootDir)) {
          fs.mkdirSync(finalWorkspace.rootDir, { recursive: true, mode: 0o700 });
          createdRoot = true;
        }
        try {
          fs.chmodSync(finalWorkspace.rootDir, 0o700);
        } catch {
          // Windows không có chmod POSIX — bỏ qua.
        }
        saveFleetWorkspaces(this.rootDir, finalList);
      } catch (error) {
        if (createdRoot) {
          try {
            fs.rmSync(finalWorkspace.rootDir, { recursive: true, force: true });
          } catch {
            // Keep the durable requested/failed audit pair; operator can inspect the directory.
          }
        }
        throw error;
      }
      return finalWorkspace;
    });

    try {
      appendFleetDecision(this.rootDir, {
        actor: who,
        action: 'workspace.create',
        target: `workspace:${result.id}`,
        decision: 'allow',
        detail: { name: result.name },
      });
    } catch {
      // The fleet write-ahead transaction is authoritative. A supplemental
      // decision-log lock/write failure must not turn a committed create into
      // a client-visible failure that could cause a duplicate retry.
    }
    return result;
  }

  /** Đổi tên workspace. */
  renameWorkspace(id: string, name: string, actor?: string): FleetWorkspace {
    const who = (actor ?? currentOsUser()).trim() || 'system';
    return withFleetAuditTransaction(this.rootDir, {
      actor: who,
      action: 'workspace.rename',
      target: `workspace:${id}`,
      detail: { name: name.trim() },
    }, () => {
      const next = renameFleetWorkspace(this.listWorkspaces(), id, name);
      saveFleetWorkspaces(this.rootDir, next);
      const ws = findFleetWorkspace(next, id);
      if (!ws) throw new Error(`Không có workspace fleet "${id}".`);
      return ws;
    });
  }

  /**
   * Xoá workspace khỏi registry. Service phải dừng trước (fail-closed).
   * Thư mục dữ liệu chỉ xoá khi `deleteData: true` — và chỉ khi nằm
   * trong thư mục gốc của fleet.
   */
  removeWorkspace(id: string, actor?: string, opts: { deleteData?: boolean } = {}): void {
    const who = (actor ?? currentOsUser()).trim() || 'system';
    const ws = this.getWorkspace(id);
    if (this.services.isRunning(id) || ws.pid !== undefined || ws.serviceState !== 'stopped') {
      throw new Error(`Service của workspace "${ws.name}" đang chạy hoặc chưa xác nhận dừng — dừng service trước khi xoá.`);
    }
    if (opts.deleteData === true) assertWorkspaceRootInsideFleet(this.rootDir, ws.rootDir);

    // Keep registry removal and optional data deletion under one audit lease.
    // A separate cleanup transaction would leave a gap where another process
    // could recreate the same workspace ID/root before the old cleanup runs.
    withFleetAuditTransaction(this.rootDir, {
      actor: who,
      action: 'workspace.remove',
      target: `workspace:${id}`,
      detail: { deleteData: opts.deleteData === true },
    }, () => withFleetWorkspaceAccessLock(this.rootDir, id, () => {
      const latest = this.getWorkspace(id);
      if (this.services.isRunning(id) || latest.pid !== undefined || latest.serviceState !== 'stopped') {
        throw new Error(`Service của workspace "${latest.name}" đang chạy hoặc chưa xác nhận dừng — dừng service trước khi xoá.`);
      }

      if (opts.deleteData === true) {
        // A legacy registry may predate canonical root-overlap validation.
        // Deleting one such root recursively could erase another registered
        // workspace's nested data, so verify every other root under the same
        // mutation lock before making the current row unavailable.
        const removalRoot = resolveFleetWorkspaceRootInsideFleet(this.rootDir, latest.rootDir);
        for (const other of this.listWorkspaces()) {
          if (other.id === id) continue;
          const otherRoot = resolveFleetWorkspaceRootInsideFleet(this.rootDir, other.rootDir);
          if (workspaceRootPathsOverlap(removalRoot, otherRoot)) {
            throw new Error(`Workspace "${latest.name}" root overlaps registered workspace "${other.name}"; refusing recursive data deletion.`);
          }
        }
        // Keep the ID reserved and the service unavailable until recursive
        // cleanup is complete. If rmSync fails part-way, the suspended row
        // prevents another writer from reusing a partially deleted data root.
        assertWorkspaceRootInsideFleet(this.rootDir, latest.rootDir);
        saveFleetWorkspaces(
          this.rootDir,
          setFleetWorkspaceStatus(this.listWorkspaces(), id, 'suspended'),
        );
        try {
          // Delete the canonical target checked above, then remove only a
          // final legacy symlink/junction; any replacement path fails closed.
          removeCanonicalFleetWorkspaceRoot(removalRoot, latest.rootDir);
        } catch (error) {
          throw new Error(
            `Workspace "${latest.name}" data cleanup failed; its registry entry remains suspended for manual recovery.`,
            { cause: error },
          );
        }
      }

      saveFleetWorkspaces(this.rootDir, removeFleetWorkspace(this.listWorkspaces(), id));
    }));
  }

  /** Tạm dừng workspace (đồng thời dừng service nếu đang chạy). */
  async suspendWorkspace(id: string, actor?: string): Promise<FleetWorkspace> {
    const who = (actor ?? currentOsUser()).trim() || 'system';
    return withFleetAuditTransactionAsync(this.rootDir, {
      actor: who,
      action: 'workspace.suspend',
      target: `workspace:${id}`,
      detail: { serviceStopAndSuspendShareTransaction: true },
    }, async () => {
      // Hold one audit lock and publish a stop-requested registry phase before
      // signaling the worker; its owning process will then suppress auto-restart.
      const latest = this.getWorkspace(id);
      const localPid = this.services.status(id).pid;
      const pid = latest.pid ?? localPid;
      if (this.services.isRunning(id) || pid !== undefined || latest.serviceState !== 'stopped') {
        saveFleetWorkspaces(
          this.rootDir,
          updateFleetWorkspace(this.listWorkspaces(), id, {
            serviceState: 'error',
            ...(pid !== undefined ? { pid } : {}),
            lastError: 'Service suspend requested; waiting for process exit confirmation.',
          }),
        );
      }
      await this.stopServiceInternal({ ...latest, serviceState: 'error', ...(pid !== undefined ? { pid } : {}) });
      const withServiceStopped = updateFleetWorkspace(
        this.listWorkspaces(),
        id,
        { serviceState: 'stopped', pid: undefined, lastError: undefined },
      );
      saveFleetWorkspaces(
        this.rootDir,
        setFleetWorkspaceStatus(withServiceStopped, id, 'suspended'),
      );
      return this.getWorkspace(id);
    });
  }

  /** Kích hoạt lại workspace đã tạm dừng. */
  activateWorkspace(id: string, actor?: string): FleetWorkspace {
    const who = (actor ?? currentOsUser()).trim() || 'system';
    withFleetAuditTransaction(this.rootDir, {
      actor: who,
      action: 'workspace.activate',
      target: `workspace:${id}`,
    }, () => saveFleetWorkspaces(
      this.rootDir,
      setFleetWorkspaceStatus(this.listWorkspaces(), id, 'active'),
    ));
    return this.getWorkspace(id);
  }

  // -------------------------------------------------------------------------
  // Thành viên
  // -------------------------------------------------------------------------

  addMember(workspaceId: string, member: { userId: string; role: FleetRole }, actor?: string): FleetWorkspace {
    const who = (actor ?? currentOsUser()).trim() || 'system';
    const userId = member.userId.trim();
    if (userId.length === 0) throw new Error('userId không được rỗng.');
    if (!['admin', 'member', 'chat-only'].includes(member.role)) {
      throw new Error("role phải là 'admin', 'member' hoặc 'chat-only'.");
    }
    withFleetAuditTransaction(this.rootDir, {
      actor: who,
      action: 'member.add',
      target: `workspace:${workspaceId}`,
      detail: { userId, role: member.role },
    }, () => {
      const ws = this.getWorkspace(workspaceId);
      if (ws.members.some((m) => m.userId === userId)) {
        throw new Error(`"${userId}" đã là thành viên của workspace "${ws.name}".`);
      }
      const now = new Date().toISOString();
      const nextMembers: FleetMember[] = [...ws.members, { userId, role: member.role, addedBy: who, addedAt: now }];
      const next = this.listWorkspaces().map((other) =>
        other.id === workspaceId ? { ...other, members: nextMembers, updatedAt: now } : other,
      );
      saveFleetWorkspaces(this.rootDir, next);
    });
    return this.getWorkspace(workspaceId);
  }

  removeMember(workspaceId: string, userId: string, actor?: string): FleetWorkspace {
    const who = (actor ?? currentOsUser()).trim() || 'system';
    withFleetAuditTransaction(this.rootDir, {
      actor: who,
      action: 'member.remove',
      target: `workspace:${workspaceId}`,
      detail: { userId },
    }, () => {
      const ws = this.getWorkspace(workspaceId);
      if (!ws.members.some((m) => m.userId === userId)) {
        throw new Error(`"${userId}" không phải thành viên của workspace "${ws.name}".`);
      }
      const now = new Date().toISOString();
      const next = this.listWorkspaces().map((other) =>
        other.id === workspaceId
          ? { ...other, members: other.members.filter((m) => m.userId !== userId), updatedAt: now }
          : other,
      );
      saveFleetWorkspaces(this.rootDir, next);
    });
    return this.getWorkspace(workspaceId);
  }

  setMemberRole(workspaceId: string, userId: string, role: FleetRole, actor?: string): FleetWorkspace {
    const who = (actor ?? currentOsUser()).trim() || 'system';
    if (!['admin', 'member', 'chat-only'].includes(role)) {
      throw new Error("role phải là 'admin', 'member' hoặc 'chat-only'.");
    }
    withFleetAuditTransaction(this.rootDir, {
      actor: who,
      action: 'member.set-role',
      target: `workspace:${workspaceId}`,
      detail: { userId, role },
    }, () => {
      const ws = this.getWorkspace(workspaceId);
      const previous = ws.members.find((m) => m.userId === userId);
      if (!previous) {
        throw new Error(`"${userId}" không phải thành viên của workspace "${ws.name}".`);
      }
      const now = new Date().toISOString();
      const next = this.listWorkspaces().map((other) =>
        other.id === workspaceId
          ? { ...other, members: other.members.map((m) => (m.userId === userId ? { ...m, role } : m)), updatedAt: now }
          : other,
      );
      saveFleetWorkspaces(this.rootDir, next);
    });
    return this.getWorkspace(workspaceId);
  }

  // -------------------------------------------------------------------------
  // Service
  // -------------------------------------------------------------------------

  /** Start service của workspace (ghi decision allow/deny + audit). */
  async startService(id: string, actor?: string): Promise<FleetStatusView> {
    const who = (actor ?? currentOsUser()).trim() || 'system';
    const ws = this.getWorkspace(id);
    if (ws.status !== 'active') {
      appendFleetDecision(this.rootDir, {
        actor: who,
        action: 'service.start',
        target: `workspace:${id}`,
        decision: 'deny',
        reason: `workspace "${ws.name}" đang tạm dừng.`,
      });
      throw new Error(`Workspace "${ws.name}" đang tạm dừng — kích hoạt lại trước khi start service.`);
    }
    let result: FleetStatusView;
    try {
      result = await withFleetAuditTransactionAsync(this.rootDir, {
        actor: who,
        action: 'service.start',
        target: `workspace:${id}`,
      }, async () => {
        const latest = this.getWorkspace(id);
        if (latest.status !== 'active') {
          throw new Error(`Workspace "${latest.name}" is suspended; service start was refused.`);
        }
        if (this.services.isRunning(id)) {
          const local = this.services.status(id);
          if (local.state !== 'running' || latest.serviceState !== 'running' || latest.pid !== local.pid) {
            throw new Error(
              `Workspace "${latest.name}" has a local service process that is not the registry's confirmed running owner; reconcile/stop it before starting again.`,
            );
          }
        } else if (latest.pid !== undefined && isPidAlive(latest.pid)) {
          throw new Error(`Workspace "${latest.name}" already has a live service PID ${latest.pid}; stop it before starting another worker.`);
        }
        const latestUid = latest.isolationLevel === 'os-user' ? getOsUserUid(latest.osUser) ?? undefined : undefined;
        try {
          await this.services.start(latest, latestUid !== undefined ? { uid: latestUid } : {});
        } catch (err) {
          const message = (err as Error).message;
          try {
            const livePid = this.services.isRunning(id) ? this.services.status(id).pid : undefined;
            saveFleetWorkspaces(
              this.rootDir,
              updateFleetWorkspace(this.listWorkspaces(), id, {
                serviceState: 'error',
                lastError: message,
                pid: livePid,
              }),
            );
          } catch {
            // The durable requested/failed audit pair remains the recovery record.
          }
          throw err;
        }
        const status = this.services.status(id);
        saveFleetWorkspaces(
          this.rootDir,
          updateFleetWorkspace(this.listWorkspaces(), id, {
            serviceState: 'running',
            ...(status.pid !== undefined ? { pid: status.pid } : {}),
            lastError: undefined,
          }),
        );
        return this.getStatus(id);
      });
    } catch (err) {
      const message = (err as Error).message;
      // An applied-event append failure means the operation outcome is
      // explicitly unconfirmed, not denied. Do not create a contradictory
      // decision record that could imply the service did not start.
      const outcomeMayHaveApplied = (
        message.startsWith('Fleet mutation outcome is unconfirmed;') ||
        message.startsWith('Fleet mutation failed and its audit outcome is unconfirmed;') ||
        message.startsWith('Fleet mutation already applied;')
      );
      if (!outcomeMayHaveApplied) {
        try {
          appendFleetDecision(this.rootDir, {
            actor: who,
            action: 'service.start',
            target: `workspace:${id}`,
            decision: 'deny',
            reason: message,
          });
        } catch {
          // The fleet audit transaction is the primary durable operation record.
        }
      }
      throw err;
    }
    try {
      appendFleetDecision(this.rootDir, { actor: who, action: 'service.start', target: `workspace:${id}`, decision: 'allow' });
    } catch {
      // The fleet write-ahead transaction already records the applied start.
      // A supplemental decision-log failure must not make the caller retry it.
    }
    return result;
  }

  /** Dừng service: dùng handle trong bộ nhớ nếu có, còn không thì dừng theo pid đã lưu (vd CLI dừng service do desktop start). */
  private async stopServiceInternal(ws: FleetWorkspace): Promise<void> {
    if (this.services.isRunning(ws.id)) {
      const result = await this.services.stop(ws.id);
      if (result.state !== 'stopped') {
        throw new Error(`Fleet service for workspace "${ws.name}" could not be confirmed stopped.`);
      }
    } else if (ws.pid !== undefined) {
      const result = await this.services.stopByPid(ws.id, ws.pid);
      if (result.state !== 'stopped') {
        throw new Error(`Fleet service for workspace "${ws.name}" could not be confirmed stopped.`);
      }
    } else if (ws.serviceState !== 'stopped' && !this.services.hasTrackedProcess(ws.id)) {
      throw new Error(`Fleet service for workspace "${ws.name}" has no verifiable PID or local process handle; refusing to assume it stopped.`);
    }
  }

  /** Dừng service của workspace. */
  async stopService(id: string, actor?: string): Promise<FleetStatusView> {
    const who = (actor ?? currentOsUser()).trim() || 'system';
    const ws = this.getWorkspace(id);
    return withFleetAuditTransactionAsync(this.rootDir, {
      actor: who,
      action: 'service.stop',
      target: `workspace:${id}`,
    }, async () => {
      const latest = this.getWorkspace(id);
      const localPid = this.services.status(id).pid;
      const pid = latest.pid ?? localPid;
      if (this.services.isRunning(id) || pid !== undefined || latest.serviceState !== 'stopped') {
        // Publish stop intent in the authoritative registry before signaling
        // the child. Its owning process checks this state before auto-restart.
        saveFleetWorkspaces(
          this.rootDir,
          updateFleetWorkspace(this.listWorkspaces(), id, {
            serviceState: 'error',
            ...(pid !== undefined ? { pid } : {}),
            lastError: 'Service stop requested; waiting for process exit confirmation.',
          }),
        );
      }
      await this.stopServiceInternal({ ...latest, serviceState: 'error', ...(pid !== undefined ? { pid } : {}) });
      saveFleetWorkspaces(
        this.rootDir,
        updateFleetWorkspace(this.listWorkspaces(), id, { serviceState: 'stopped', pid: undefined, lastError: undefined }),
      );
      return this.getStatus(id);
    });
  }

  /** Restart service của workspace. */
  async restartService(id: string, actor?: string): Promise<FleetStatusView> {
    const who = (actor ?? currentOsUser()).trim() || 'system';
    const ws = this.getWorkspace(id);
    return withFleetAuditTransactionAsync(this.rootDir, {
      actor: who,
      action: 'service.restart',
      target: `workspace:${id}`,
    }, async () => {
      const latest = this.getWorkspace(id);
      if (latest.status !== 'active') {
        throw new Error(`Workspace "${latest.name}" is suspended; service restart was refused.`);
      }
      const localPid = this.services.status(id).pid;
      const pid = latest.pid ?? localPid;
      const needsStop = this.services.isRunning(id) || pid !== undefined || latest.serviceState !== 'stopped';
      if (needsStop) {
        saveFleetWorkspaces(
          this.rootDir,
          updateFleetWorkspace(this.listWorkspaces(), id, {
            serviceState: 'error',
            ...(pid !== undefined ? { pid } : {}),
            lastError: 'Service restart requested; waiting for previous process exit confirmation.',
          }),
        );
        await this.stopServiceInternal({ ...latest, serviceState: 'error', ...(pid !== undefined ? { pid } : {}) });
      }
      const latestUid = latest.isolationLevel === 'os-user' ? getOsUserUid(latest.osUser) ?? undefined : undefined;
      await this.services.restart(latest, latestUid !== undefined ? { uid: latestUid } : {});
      const status = this.services.status(id);
      saveFleetWorkspaces(
        this.rootDir,
        updateFleetWorkspace(this.listWorkspaces(), id, {
          serviceState: 'running',
          ...(status.pid !== undefined ? { pid: status.pid } : {}),
          lastError: undefined,
        }),
      );
      return this.getStatus(id);
    });
  }

  /** Health check một lần (cần service đang chạy). */
  async healthCheck(id: string): Promise<{ uptimeMs: number; pid: number }> {
    const ws = this.getWorkspace(id);
    return this.services.health(ws);
  }

  // -------------------------------------------------------------------------
  // Trạng thái / mức dùng
  // -------------------------------------------------------------------------

  /** Trạng thái đầy đủ của một workspace (kiểm tra liveness của pid đã lưu). */
  getStatus(id: string): FleetStatusView {
    const ws = this.getWorkspace(id);
    const svc = this.services.status(id);
    let pid: number | undefined;
    let uptimeMs: number | null = null;
    let lastHealthAt: number | null = null;
    let state = svc.state;
    if (svc.pid !== undefined && svc.state !== 'stopped') {
      // A local child handle is not sufficient to claim the service is running:
      // the shared registry may already contain a cross-process stop intent.
      pid = svc.pid;
      if (svc.state === 'error' || ws.serviceState === 'error' || ws.pid !== svc.pid) {
        state = 'error';
      } else if (svc.state === 'starting' || ws.serviceState === 'starting') {
        state = 'starting';
      } else if (svc.state === 'running' && ws.serviceState === 'running') {
        state = 'running';
        uptimeMs = svc.startedAt !== undefined ? Date.now() - svc.startedAt : null;
        lastHealthAt = svc.lastHealthAt ?? null;
      } else {
        state = 'error';
      }
    } else if (svc.state === 'stopped' && ws.pid !== undefined &&
      (ws.serviceState === 'starting' || ws.serviceState === 'running' || ws.serviceState === 'error')) {
      // A different app/CLI process may own the child. Distinguish a live
      // startup from a live failed/stopping process; never assume it is stopped.
      if (isPidAlive(ws.pid)) {
        state = ws.serviceState === 'starting' ? 'starting' : ws.serviceState === 'error' ? 'error' : 'running';
        pid = ws.pid;
      } else {
        state = ws.serviceState === 'starting' ? 'error' : ws.serviceState === 'error' ? 'error' : 'stopped';
      }
    }
    return {
      workspace: { ...ws, serviceState: state },
      service: {
        state,
        ...(pid !== undefined ? { pid } : {}),
        uptimeMs,
        lastHealthAt,
        ...(svc.lastError !== undefined ? { lastError: svc.lastError } : {}),
      },
      usage: summarizeUsage(this.rootDir, id),
    };
  }

  listFleet(): FleetStatusView[] {
    return this.listWorkspaces().map((ws) => this.getStatus(ws.id));
  }

  /** Đo + ghi một mẫu mức dùng cho workspace. */
  recordUsage(id: string): FleetUsageSummary | null {
    const ws = this.getWorkspace(id);
    const svc = this.services.status(id);
    // PID đo CPU/RSS: handle trong bộ nhớ trước, còn không thì pid đã
    // lưu trong registry (service do process khác start, vd desktop) —
    // chỉ khi pid đó còn sống.
    let pid: number | null = null;
    if (svc.state === 'running' && svc.pid !== undefined) {
      pid = svc.pid;
    } else if (ws.serviceState === 'running' && ws.pid !== undefined && isPidAlive(ws.pid)) {
      pid = ws.pid;
    }
    const sample = measureWorkspaceUsage(id, pid, ws.rootDir);
    recordUsageSample(this.rootDir, sample);
    return summarizeUsage(this.rootDir, id);
  }

  getUsage(id: string, opts: { since?: number } = {}): FleetUsageSummary | null {
    this.getWorkspace(id);
    return summarizeUsage(this.rootDir, id, opts);
  }

  // -------------------------------------------------------------------------
  // Audit / decision / file trong workspace
  // -------------------------------------------------------------------------

  verifyAudit(): AuditVerifyResult {
    return verifyFleetAuditLog(this.rootDir);
  }

  verifyDecisions(): AuditVerifyResult {
    return verifyFleetDecisionLog(this.rootDir);
  }

  listAudit(filter: { actor?: string; action?: string; target?: string; since?: number; until?: number; limit?: number } = {}): AuditEvent[] {
    return listFleetAuditEvents(this.rootDir, filter);
  }

  listDecisions(filter: {
    actor?: string;
    action?: string;
    target?: string;
    decision?: 'allow' | 'deny';
    since?: number;
    until?: number;
    limit?: number;
  } = {}): FleetDecision[] {
    return listFleetDecisions(this.rootDir, filter);
  }

  /** Đọc file trong workspace (fail-closed khi nằm ngoài workspace). */
  readWorkspaceFile(workspaceId: string, relPath: string): string {
    try {
      return withFleetWorkspaceAccessLock(this.rootDir, workspaceId, () => {
        // Re-read the registry only after acquiring the same lease as removal.
        const ws = this.getWorkspace(workspaceId);
        return readWorkspaceFile(ws, relPath);
      });
    } catch (err) {
      appendFleetAuditEvent(this.rootDir, {
        actor: currentOsUser(),
        action: 'file.read-denied',
        target: `workspace:${workspaceId}`,
        detail: { relPath },
      });
      throw err;
    }
  }

  /** Ghi file trong workspace qua write-ahead audit trước mọi filesystem mutation. */
  writeWorkspaceFile(workspaceId: string, relPath: string, content: string, actor?: string): void {
    const who = (actor ?? currentOsUser()).trim() || 'system';
    try {
      withFleetAuditTransaction(
        this.rootDir,
        {
          actor: who,
          action: 'file.write',
          target: `workspace:${workspaceId}`,
          detail: { relPath, bytes: Buffer.byteLength(content, 'utf8') },
        },
        () => withFleetWorkspaceAccessLock(this.rootDir, workspaceId, () => {
          // Re-read the registry only after acquiring the same lease as removal;
          // never recreate a data root from a stale workspace snapshot.
          const ws = this.getWorkspace(workspaceId);
          writeWorkspaceFile(ws, relPath, content);
        }),
      );
    } catch (err) {
      // Preserve the established denial event for rejected workspace paths.
      // If the write-ahead lease itself is held/corrupt, keep the original
      // failure rather than masking it with a second audit append attempt.
      try {
        appendFleetAuditEvent(this.rootDir, {
          actor: who,
          action: 'file.write-denied',
          target: `workspace:${workspaceId}`,
          detail: { relPath },
        });
      } catch {
        // The durable write-ahead transaction error remains authoritative.
      }
      throw err;
    }
  }

  /** Đọc mẫu mức dùng thô của một workspace. */
  readUsageSamples(workspaceId: string, opts: { since?: number; limit?: number } = {}) {
    this.getWorkspace(workspaceId);
    return readUsageSamplesFor(this.rootDir, workspaceId, opts);
  }

  /** Dừng toàn bộ service (khi tắt app) — best-effort. */
  async dispose(): Promise<void> {
    await this.services.dispose();
  }
}

/** PID còn sống: EPERM nghĩa là còn tồn tại nhưng thiếu quyền; chỉ ESRCH mới là đã thoát. */
function isPidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    // EPERM means the process exists but this caller cannot signal it.
    // Only ESRCH proves the PID is absent; fail closed for unknown errors.
    if (code === 'EPERM') return true;
    if (code === 'ESRCH') return false;
    throw error;
  }
}
