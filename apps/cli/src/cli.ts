#!/usr/bin/env node
/**
 * Headless CLI cho open-bot (M8).
 *
 * Chạy bot / team từ terminal, không cần mở app desktop:
 *
 *   open-bot run --bot <id|name> --prompt "..." [--json] [--export out.json]
 *   open-bot run --provider mock --model mock --prompt "..." [--json]
 *   open-bot team apply team.json [--json]
 *
 * Tái dùng AgentCoordinator in-process (không viết agent loop mới).
 * Approval ở headless MẶC ĐỊNH TỪ CHỐI fail-closed (không có UI để
 * hiện thẻ duyệt): mọi tool call cần duyệt bị từ chối ngay, run trả
 * text `đã hủy` + exit code 3. Chỉ `--auto-approve` (cờ tường minh)
 * mới tự duyệt — không có auto-approve ngầm. Permission từ CLI engine
 * (broker M5) cũng từ chối vì CLI không gắn UI handler cho harness.
 *
 * Bot lấy từ `<dataDir>/bots.json` (mảng `{bot, provider}` — cùng
 * shape settings của desktop, provider có thể kèm `mockResponses`
 * để chạy thử không cần key). Provider API-key lấy key từ env
 * `OPENBOT_<PROVIDER>_API_KEY` (vd `OPENBOT_GEMINI_API_KEY`); không
 * có key thì lỗi rõ — CLI không bao giờ đọc Vault của desktop.
 * `dataDir` mặc định: env `OPENBOT_DATA_DIR`, nếu không thì
 * `~/.open-bot`.
 *
 * Exit code: 0 = xong; 1 = lỗi dùng/sai tham số/config; 2 = run lỗi
 * (provider lỗi, bot không chạy được); 3 = run dừng vì approval bị
 * từ chối ở headless (text `đã hủy`).
 */

import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import {
  AgentCoordinator,
  waitForCoordinatorShutdownCleanup,
  ALL_HOOK_EVENTS,
  BotComputerHealthProber,
  buildVerbatimWakeUp,
  ConversationBudgetHistory,
  DetectedEngineRegistry,
  DriverRegistry,
  EnginePicker,
  FleetManager,
  formatDoctorReport,
  buildEvalTrends,
  formatEvalReportText,
  formatEvalTrendsText,
  // v1.11 (Đội T2): Harbor eval + rollout JSONL + Agent Profiles.
  AgentProfileStore,
  HarborRunner,
  aggregateHarborResults,
  builtinHarborTasks,
  defaultHarborTasksDir,
  formatHarborRunSummary,
  formatHarborSuiteSummary,
  getBuiltinHarborTask,
  isAgentProfileKind,
  loadHarborTaskFromDir,
  loadHarborTasksFromDir,
  materializeBuiltinHarborTasks,
  noopHarborExecutor,
  readRolloutJsonl,
  renderHarborReportMarkdown,
  resolveProfileModel,
  rolloutToSftJsonl,
  saveHarborRunResult,
  saveHarborSuiteResult,
  scriptedHarborExecutor,
  summarizeRollouts,
  validateHarborTask,
  validateRolloutJsonl,
  writeRolloutJsonl,
  // v1.44 (Đội T2): Eval Harness v4 — Harbor-native: task set +
  // sandbox riêng từng task + lịch sử + hồi quy + dashboard + CLI.
  evalHarnessV4CliHelp,
  executeEvalHarnessV4Command,
  parseEvalHarnessV4CliArgs,
  // v1.34 (Đội T4): Eval Harness v2 — task container hoá 2 loại +
  // oracle + runner song song + scorer 4 chiều + regression gate.
  BUILTIN_EVAL_HARNESS_V2_SUITE,
  DEFAULT_EVAL_HARNESS_V2_GATE_THRESHOLDS,
  buildEvalHarnessV2Baseline,
  builtinEvalHarnessV2Tasks,
  checkEvalHarnessV2Regression,
  defaultEvalHarnessV2TasksDir,
  loadEvalHarnessV2Baseline,
  loadEvalHarnessV2TaskFromDir,
  loadEvalHarnessV2TasksFromDir,
  materializeBuiltinEvalHarnessV2Tasks,
  noopEvalHarnessV2Executor,
  renderEvalHarnessV2GateText,
  renderEvalHarnessV2SuiteText,
  renderOracleValidationText,
  runEvalHarnessV2Suite,
  runEvalHarnessV2Task,
  saveEvalHarnessV2Baseline,
  saveEvalHarnessV2Report,
  scriptedEvalHarnessV2Executor,
  validateEvalHarnessV2Task,
  validateOracleSolution,
  HeadlessJobRunner,
  HOOK_COMMANDS_FILE,
  JsonFileRoutineStore,
  listEngines,
  LocalHarness,
  loadEvalReportHistory,
  OllamaEmbeddings,
  openVerbatimStoreForWorkspace,
  probeDriver,
  RiskAnalyzer,
  RiskRuleStore,
  V6RecordStore,
  exportV6Markdown,
  exportV6Store,
  fusedRetrieveV6,
  getScopedMemory,
  importV6Store,
  parseV6ExportFile,
  recordTimeline,
  retireRecord,
  runConsolidationV6,
  statsMarkdown,
  runDoctor,
  applyTeamYamlV106,
  exportTeamYamlV106,
  TeamYamlError,
  runEval,
  decideConfirmation,
  getTeamConfigPath,
  loadHeadlessJobFile,
  parseConfirmationPolicy,
  runVerbatimMemoryMcpHttp,
  runVerbatimMemoryMcpStdio,
  createMockProvider,
  createProvider,
  query,
  readHookLogFile,
  readTestGateConfig,
  saveTeamConfig,
  summarizeHookLogRecords,
  testGateCommands,
  testRunHookCommand,
  validateHookSettingsFiles,
  validateTeamConfig,
  validateHookCommandEntry,
  validateVisionAttachments,
  // v1.05 (Đội T3): doctor + team YAML + headless + model refresh.
  DOCTOR_HEADLESS_PORT,
  HEADLESS_LOG_FILE,
  ModelRefreshService,
  PROVIDERS,
  applyTeamFile,
  createAnthropicModelFetcher,
  createGeminiModelFetcher,
  createOllamaModelFetcher,
  createOpenAiCompatibleModelFetcher,
  diffTeamYaml,
  diffTeamConfig,
  doctorExitCode,
  exportTeamYaml,
  headlessPidStatus,
  probeHeadlessHealth,
  removePidFile,
  renderDoctorReport,
  runDoctorChecks,
  startHeadlessServer,
  writePidFile,
} from '@open-bot/core';
// v1.09 (Đội T6): fleet v6 — scheduler + quota nhóm + health (CLI `fleet v6`).
import {
  buildFleetV6Overview,
  checkFleetV6BotHealth,
  cpuRateFromSamples,
  evaluateFleetV6Quotas,
  formatFleetV6IncidentLine,
  formatFleetV6OverviewLine,
  listFleetV6Incidents,
  loadBotQuotas,
  loadFleetV6HealthStates,
  loadFleetV6Queue,
  loadFleetV6QuotaGroups,
  loadFleetV6Schedules,
  pickNextFleetV6Entry,
  planFleetV6Day,
  readUsageSamplesFor,
  saveFleetV6Queue,
  saveFleetV6Schedules,
  summarizeBotUsage,
  tickFleetV6Scheduler,
} from '@open-bot/core';
import { createHarnessV2Tools } from '@open-bot/tools';
import { cmdContext } from './contextCommand';
import { cmdCodingV7 } from './codingV7Command';
import type {
  AgentEvent,
  BotConfig,
  CoordinatorNotification,
  CreateBotProviderConfig,
  DoctorCheckId,
  HarborRunResult,
  EvalHarnessV2AgentResult,
  EvalHarnessV2Executor,
  EvalHarnessV2Suite,
  EvalHarnessV2SuiteResult,
  EvalHarnessV2Task,
  RiskRule,
  HookCommandSettingsEntry,
  HookEventKind,
  VisionAttachment,
} from '@open-bot/core';

function readCanonicalVersion(): string {
  // The CLI runs from apps/cli/dist in this monorepo. Read the root
  // manifest so its --help output cannot drift from the desktop release.
  try {
    const rootManifestPath = path.resolve(__dirname, '../../../package.json');
    const manifest = JSON.parse(fs.readFileSync(rootManifestPath, 'utf8')) as { version?: unknown };
    if (typeof manifest.version === 'string' && manifest.version.trim() !== '') {
      return manifest.version;
    }
  } catch {
    // A packaged/relocated CLI may not carry the monorepo root. The
    // synchronized workspace version supplied by npm is the safe fallback.
  }
  return process.env.npm_package_version?.trim() || 'unknown';
}

const VERSION = readCanonicalVersion();

/** Text loop trả về khi approval bị từ chối (xem agent/loop.ts). */
export const APPROVAL_DENIED_TEXT = 'đã hủy';

const HELP = `open-bot ${VERSION} — headless CLI (không cần mở app desktop)

DÙNG:
  open-bot run --bot <id|name> --prompt "..." [--json] [--export FILE] [--auto-approve] [--image FILE ...]
  open-bot run --provider <id> --model <model> --prompt "..." [--json] [--export FILE] [--image FILE ...]
  open-bot run --job <file.json> [--json] [--export FILE]
  open-bot query --prompt "..." [--provider <id>] [--model <model>] [--system-prompt "..."] [--max-turns N] [--auto-approve] [--mock-response "..."] [--json]
  open-bot team apply <file.json> [--json]
  open-bot team apply <file.yaml> [--dry-run] [--json]
  open-bot team export [--out file.yaml] [--json]
  open-bot team diff <file.yaml|json> [--json]
  open-bot doctor [--json] [--port N] [--only a,b]
  open-bot driver list [--json]
  open-bot driver register --id <id> --name <name> --provider <id> --binary <path> --format <json|json-rpc|acp|ndjson> [--argv A ...] [--version-args A ...] [--probe-args A ...] [--json]
  open-bot driver test <id> [--json]
  open-bot driver enable|disable|remove <id> [--json]
  open-bot engine list [--json]
  open-bot engine pick --bot <id> --engine <cli:..|api:..|driver:..> --model <model> [--json]
  open-bot engine current --bot <id> [--json]
  open-bot engine unpick --bot <id> [--json]
  open-bot headless start|stop|status|logs [--port N] [--tail N] [--json]
  open-bot models refresh [--provider <id>|--all] [--json]
  open-bot harness routines list [--json]
  open-bot harness health [--bot <id>] [--json]
  open-bot harness webhook-status [--json]
  open-bot fleet list [--json]
  open-bot fleet create --name <name> --os-user <user> [--cpu N] [--ram-gb N] [--disk-gb N] [--json]
  open-bot fleet status <id> [--json]
  open-bot fleet start|stop|restart|suspend|activate <id> [--json]
  open-bot fleet remove <id> [--delete-data] [--json]
  open-bot fleet capacity [--cpu N] [--ram-gb N] [--json]
  open-bot fleet audit [--json]
  open-bot fleet usage <id> [--json]
  open-bot fleet add-member <id> --user <userId> --role <admin|member|chat-only> [--json]
  open-bot fleet remove-member <id> --user <userId> [--json]
  open-bot fleet set-role <id> --user <userId> --role <admin|member|chat-only> [--json]
  open-bot fleet v6 overview [--json]
  open-bot fleet v6 schedules [--bot <id>] [--json]
  open-bot fleet v6 queue [--json]
  open-bot fleet v6 tick [--max-concurrent N] [--json]
  open-bot fleet v6 quota-check [--group <id>] [--bot <id>] [--json]
  open-bot fleet v6 health <botId> [--json]
  open-bot fleet v6 incidents [--bot <id>] [--kind <kind>] [--limit N] [--json]
  open-bot risk check --tool <name> --args '<json>' [--workspace DIR] [--policy <policy>] [--json]
  open-bot risk rules list [--json]
  open-bot risk rules add --id <id> --level <low|medium|high> --score <0-100> --description <text> [--tool <name>] [--tool-pattern <re>] [--args-pattern <re>] [--args-key <key>]
  open-bot risk rules remove --id <id>
  open-bot risk allow add|remove <entry> [--json]
  open-bot risk deny add|remove <entry> [--json]
  open-bot risk budget list [--bot <id>] [--json]
  open-bot risk budget totals [--bot <id>] [--json]
  open-bot memory-mcp [--workspace DIR] [--backend sqlite|jsonl] [--read-only] [--embed]
  open-bot memory-mcp --http [--port N] [--workspace DIR] [--backend sqlite|jsonl]
  open-bot memory search <query> [--workspace DIR] [--limit N] [--wing W] [--room R] [--embed] [--json]
  open-bot memory list [--workspace DIR] [--limit N] [--wing W] [--room R] [--json]
  open-bot memory stats [--workspace DIR] [--json]
  open-bot memory backfill [--workspace DIR]
  open-bot memory wakeup [--workspace DIR] [--wing W] [--query Q] [--json]
  open-bot memory prune --older-than-days N [--workspace DIR] [--keep-tag TAG] [--json]
  open-bot memory-v6 append <text> [--kind K] [--key KEY] [--scope run|agent|user|app] [--user U] [--agent A] [--run R] [--app APP] [--json]
  open-bot memory-v6 search <query> [--limit N] [--user U] [--agent A] [--run R] [--app APP] [--embed] [--json]
  open-bot memory-v6 recall <key> [--user U] [--agent A] [--run R] [--app APP] [--json]
  open-bot memory-v6 forget <id> --reason "..." [--json]
  open-bot memory-v6 stats [--workspace DIR] [--json]
  open-bot memory-v6 sleep [--max-records N] [--json]
  open-bot memory-v6 export [--out FILE] [--md] [--workspace DIR]
  open-bot memory-v6 import <file.json> [--workspace DIR] [--json]
  open-bot memory-v6 history <id> [--workspace DIR] [--json]
  open-bot hooks list [--json]
  open-bot hooks test <name> [--event <Event>] [--json]
  open-bot hooks log [--limit N] [--summary] [--json]
  open-bot hooks gate [--json]
  open-bot hooks validate [--json]  open-bot --help
  open-bot context status [--bot <id>] [--workspace DIR] [--json]
  open-bot context policy [--bot <id>] [--workspace DIR] [--preset NAME] [--set key=value ...] [--json]
  open-bot context inspect|export|assemble|schedule|restore [--bot <id>] [--workspace DIR] [--json]
  open-bot eval memory|mcp|all [--json] [--out FILE]
                (v1.06) Chạy eval benchmark: memory (recall sau N lượt,
                tier promotion, block edit) và/hoặc mcp (stateless format,
                discover, elicitation, Tasks, fallback server cũ). Báo cáo
                lưu vào <dataDir>/eval-reports/<id>.json. Exit 1 khi có
                case fail.
  open-bot eval trends [--json]
                (v1.06) Xu hướng eval từ các báo cáo đã lưu: pass rate
                từng suite, case flaky (lúc pass lúc fail), case fail
                liên tục. Chỉ đọc, không chạy lại eval.
  open-bot eval harbor list [--json]
                (v1.11) Liệt kê task Harbor mẫu + task trên đĩa
                <dataDir>/harbor-tasks (instruction + environment +
                tests/test.sh, điểm test = reward).
  open-bot eval harbor validate <taskId|dir> [--json]
                (v1.11) Validate một task Harbor (thiếu file, trọng số
                sai, đường dẫn không an toàn, test.sh phá hoại).
  open-bot eval harbor run <taskId> [--profile ID] [--agent-files FILE.json] [--json]
                (v1.11) Chạy một task trong sandbox local, chấm bằng
                test.sh, ghi rollout ra eval-harbor/rollouts.jsonl.
                --agent-files là JSON {đường dẫn: nội dung} mà agent
                (scripted) sẽ tạo; không truyền thì chạy no-op
                (baseline: đo môi trường ban đầu, reward 0 nếu task
                thiết kế đúng). Exit 0 khi reward = 1, exit 1 khi
                reward < 1.
  open-bot eval harbor suite [--tasks a,b] [--profile ID] [--agent-files-by-task FILE.json] [--json]
                (v1.11) Chạy tuần tự toàn bộ task (hoặc danh sách
                --tasks), gom báo cáo tổng hợp + lưu report + JSONL.
  open-bot eval harbor export [--format rollout|sft] [--json]
                (v1.11) Validate + thống kê rollout JSONL; format sft
                xuất thêm eval-harbor/rollouts-sft.jsonl để fine-tune
                model local. Secret được lược bỏ trước khi ghi.
  open-bot eval harbor profiles [--json]
                (v1.11) Liệt kê Agent Profiles (builtin + custom).
  open-bot coding-v7 security <bash|python|edit|read> <text> [--json]
                (v1.15) Quét code/command bằng security analyzer v7
                (allow/warn/block). Exit 2 khi block.
  open-bot coding-v7 skills list|match <text>|init [--json]
                (v1.15) Liệt kê/khớp/ghi skill mẫu của coding agent v7.
  open-bot coding-v7 eval [--task <id>] [--json]
                (v1.15) Chạy eval coding mẫu (3 task, repo mẫu /tmp,
                scripted model). Exit 2 khi có task fail.
  open-bot coding-v7 replay <sessionId> [--at N] [--from N] [--json]
                (v1.15) Verify hash chain + state/event của log v7.
  open-bot eval harbor profile <kind> [--json]
                (v1.11) Chọn profile cho một loại task (coding,
                research, writing, review, general, data) + resolve
                model mặc định qua ModelRegistry.
  open-bot eval harbor report [--json]
                (v1.11) Báo cáo tổng hợp từ các lần chạy Harbor đã
                lưu (pass rate, reward, thời gian, token).
  open-bot eval v4 run [--config FILE] [--tasks a,b] [--tags a,b] [--repeats N]
                [--task-timeout MS] [--test-timeout MS] [--profile ID]
                [--agent-files FILE.json] [--agent-files-by-task FILE.json]
                [--baseline RUNID] [--no-fail-on-regression] [--json]
                (v1.44) Chạy suite Harbor theo config (eval.config.json),
                ghi lịch sử, so hồi quy với baseline, render dashboard.
                Exit 0 khi gate pass/warn, exit 1 khi gate block.
  open-bot eval v4 list|history|regressions|dashboard|flakes|config|pin|unpin [--json]
                (v1.44) Liệt kê task / lịch sử chạy / báo cáo hồi quy /
                dashboard / phân tích flake / config / pin baseline
                của Eval Harness v4.
  open-bot eval-harness list [--json]
                (v1.34) Liệt kê task Eval Harness v2 mẫu + task trên
                đĩa <dataDir>/eval-harness-v2-tasks (2 loại:
                issue-patch kiểu SWE-bench và state-check kiểu
                terminal-bench, mỗi task có oracle solution).
  open-bot eval-harness validate <taskId|dir> [--oracle] [--json]
                (v1.34) Validate một task v2 (format, oracle bắt buộc,
                đường dẫn an toàn, lệnh test không phá hoại). --oracle
                chạy thêm oracle để chứng minh task giải được.
  open-bot eval-harness run <taskId> [--trials N] [--concurrency N] [--agent-files FILE.json] [--json]
                (v1.34) Chạy một task N trial trong sandbox, chấm bằng
                test xác định (không LLM judge). --agent-files là JSON
                {đường dẫn: nội dung} mà agent (scripted) sẽ tạo;
                không truyền thì chạy no-op. Exit 0 khi pass rate = 1,
                exit 1 khi có trial fail.
  open-bot eval-harness suite [--tasks a,b] [--trials N] [--concurrency N] [--agent-files-by-task FILE.json] [--json]
                (v1.34) Chạy bộ task mẫu (hoặc danh sách --tasks), gom
                báo cáo 4 chiều (đúng/sai, thời gian, bước, chi phí) +
                Wilson CI 95%, lưu report JSON.
  open-bot eval-harness baseline [--trials N] [--concurrency N] [--agent-files-by-task FILE.json] [--json]
                (v1.34) Chạy suite rồi lưu điểm làm baseline local
                (<dataDir>/eval-harness-v2/baseline.json) cho gate.
  open-bot eval-harness gate [--trials N] [--concurrency N] [--agent-files-by-task FILE.json] [--json]
                (v1.34) Regression gate cho CI: chạy suite rồi so với
                baseline đã lưu — tụt quá ngưỡng thì FAIL, kèm task
                nào tụt. Chưa có baseline thì PASS và lưu baseline mới.

LỆNH:
  run           Chạy 1 prompt qua 1 bot, in kết quả ra stdout.
                --bot: bot trong <dataDir>/bots.json (khớp id hoặc tên).
                --provider/--model: tạo bot tạm (không lưu) với provider đó;
                provider mock chạy không cần key (trả lời scripted).
                --job: chạy job kiểu CI từ file JSON (v0.97 harness v2):
                {version: 1, bot|provider+model, prompt, timeoutMs?,
                autoApprove?, ndjson?, ndjsonFile?}. Kết quả in JSON
                (hoặc text), exit code 0 xong / 1 lỗi config / 2 run
                lỗi / 3 approval bị từ chối. Với ndjson: true, event
                cli.job.started/completed ghi ra stdout dạng NDJSON.
  query         Chạy 1 prompt qua Agent SDK query() (v1.01, Team T6):
                agent loop trong process, stream event text ra stdout
                (hoặc JSON với --json). --provider mặc định mock (trả
                lời --mock-response, không cần key); provider thật lấy
                key từ env OPENBOT_<PROVIDER>_API_KEY. Không có tool
                mặc định; tool cần duyệt bị từ chối trừ --auto-approve.
  harness       Harness v2 (v0.97): routines list (đọc
                <dataDir>/routines-v2.json), health (probe CPU/RAM/
                đĩa/process/heartbeat của computer bot), webhook-status
                (tóm tắt log delivery webhook đã ký).
  team apply    Áp dụng cấu hình team từ file JSON hoặc YAML (v1.05):
                validate rồi ghi <dataDir>/team.json (ghi đè file cũ).
                YAML version 1 còn ghi quota máy-tính-bot vào
                team-computers.json; --dry-run chỉ validate, không ghi.
                File YAML dạng team-bots (dòng đầu team:) thì áp dụng
                Team YAML v1.06: tạo/cập nhật bots trong bots.json.
  team export   Xuất team hiện có ra YAML (kèm quota computer nếu có),
                in ra stdout hoặc ghi file với --out. Nếu đã áp dụng
                Team YAML v1.06 (có bots.json) thì xuất dạng team-bots.
  team diff     So sánh file team (YAML/JSON) với team hiện có: liệt kê
                thành viên/bot/quota thêm, bớt, đổi (chỉ đọc, không ghi).
  doctor        Kiểm tra sức khoẻ môi trường — gộp hai bộ check (v1.05:
                Node, provider đã cấu hình, Ollama local, MCP servers,
                RAM, ổ đĩa, port headless; v1.06: Node/npm, OS, CPU,
                CLI agent đã đăng nhập, harness, vault, thư mục dữ
                liệu). Exit 0 khi không có lỗi (cảnh báo vẫn 0), 2 khi
                có check lỗi. --json xuất JSON; --only a,b lọc check;
                --port N đổi cổng harness cần kiểm tra.
  driver        (v1.06) Quản lý driver CLI tuỳ chỉnh: đăng ký binary
                CLI riêng (kèm định dạng stream json/json-rpc/acp/
                ndjson), test kết nối, bật/tắt/xoá. Lưu ở
                <dataDir>/cli-drivers.json.
  engine        (v1.06) Chọn engine cho bot: list (CLI đã detect +
                driver + provider API), pick (lưu lựa chọn), current
                (engine bot đang dùng), unpick (về mặc định của bot).
                Lưu ở <dataDir>/engine-picks.json.
  headless      (v1.05) Chạy core không cần UI desktop: start (spawn
                daemon loopback 127.0.0.1:8799, log ra
                <dataDir>/headless.log), stop, status, logs (in N dòng
                cuối của log, mặc định 50). Endpoint /health và /status;
                dừng bằng SIGTERM qua pid file.
  models refresh (v1.05) Làm mới danh sách model từ provider: Ollama
                local qua /api/tags; provider OpenAI-compatible qua
                /v1/models khi có key trong env. Không có key thì bỏ
                qua provider đó, không fail cả lệnh.
  fleet         Quản lý tầng fleet đa người dùng (đội D): mỗi workspace
                1 OS user + 1 service + 1 port loopback + thư mục riêng,
                dữ liệu ở <dataDir>/fleet. Service chỉ bind 127.0.0.1.
                list/status/capacity/audit/usage chỉ đọc; create/start/
                stop/restart/remove/suspend/activate thay đổi trạng thái.
                Lưu ý: 'fleet health' không có ở CLI — token health chỉ
                giữ trong bộ nhớ của process đã start service, nên CLI
                dùng 'fleet status' (kiểm tra pid còn sống) thay thế.
  risk          Risk budget (v1.01, đội T3): chấm risk cho 1 tool call
                (check — dùng đúng rule của <dataDir>/risk-rules.json),
                quản lý rule custom + allowlist/denylist, xem lịch sử
                budget theo conversation (<dataDir>/budget-history.json).
                check chỉ CHẤM, không chạy tool — an toàn để thử rule.
                rules add/remove và allow/deny ghi vào risk-rules.json.
  memory-mcp    (v1.01) MCP server cho verbatim memory — để Claude Code,
                Codex CLI, Cursor, Gemini CLI… dùng chung kho memory
                nguyên văn với open-bot. Mặc định chạy stdio (NDJSON qua
                stdin/stdout): thêm vào MCP client bằng
                claude mcp add open-bot-verbatim -- open-bot memory-mcp.
                5 tool: memory.save / memory.search / memory.list /
                memory.delete / memory.stats. Store ở
                <workspace>/.open-bot/verbatim (SQLite mặc định, JSONL
                khi --backend jsonl). --workspace mặc định là thư mục
                hiện tại. --read-only tắt save/delete. --embed bật
                recall ngữ nghĩa qua Ollama local (nomic-embed-text).
                --http chạy Streamable HTTP trên loopback thay vì stdio
                (mặc định chỉ đọc; muốn ghi qua HTTP thì thêm
                --allow-writes). Log ra stderr, KHÔNG bao giờ ra
                stdout (stdout là kênh MCP).
  memory        (v1.01) Đọc/ghi verbatim memory từ terminal (cùng store
                với memory-mcp và desktop: <workspace>/.open-bot/verbatim).
                search: recall hybrid (BM25; --embed bật ngữ nghĩa qua
                Ollama local). list: liệt kê mới nhất trước. stats: tổng
                record / đã embed / backend. backfill: embed toàn bộ
                record chưa có vector qua Ollama (cần Ollama chạy).
                wakeup: in khối context đầu session (mới nhất + liên
                quan tới --query). prune: xoá record cũ hơn N ngày
                (trừ record có tag --keep-tag, lặp lại được).
                --workspace mặc định là thư mục hiện tại; --json xuất JSON.
  hooks         Lifecycle hooks (v1.01): đọc <dataDir>/hooks-commands.json
                (cùng file coordinator đọc khi stateDir là dataDir này —
                desktop dùng userData riêng, nên hook của desktop và của
                CLI là 2 file khác nhau). list: liệt kê hook lệnh shell;
                test <name>: chạy thử hook 1 lần với event mẫu (không
                chạm tool thật); log: các lần hook chạy gần đây từ
                <dataDir>/hook-executions.jsonl (--summary: thống kê
                theo từng hook); gate: cấu hình test gate (lệnh kiểm
                tra chạy khi subagent dừng); validate: kiểm tra cả 2
                file cấu hình hook và báo mọi lỗi (exit 1 khi có lỗi).
  context       Context engineering v2 (v1.05): xem/sửa chính sách nén
                theo bot, xem cây window 1M token, xuất snapshot, ráp
                prompt từ window, xem lịch nén. State ở
                <workspace>/context-v2/ (cùng chỗ desktop dùng).
                status: stats window + policy + lịch nén + báo cáo nén
                gần nhất. policy: xem policy; --preset chat/coding/
                long-run/minimal hoặc --set key=value (triggerRatio,
                maxTier, keepRecentTurns, frequency, keepAnchorKinds).
                inspect: cây window theo kind. export: snapshot JSON
                (stdout hoặc --out FILE). assemble: prompt đã ráp
                (--budget N). schedule: trạng thái scheduler. restore:
                nạp tiers đã lưu vào window. Không gọi model.
CỜ CHUNG:
  --data-dir DIR   Thư mục dữ liệu (mặc định env OPENBOT_DATA_DIR, nếu không
                   thì ~/.open-bot). bots.json / team.json / group-chats.json
                   đều nằm đây.
  --json           Xuất kết quả dạng JSON máy đọc được (run: {botId, text,
                   stopped, runId, approvalDenied}; team apply: {ok, id,
                   name, members, sharedBots, path}).
  --export FILE    (run) Ghi kết quả JSON vào FILE, thêm vào stdout thường.
  --image FILE     (run) Đính kèm 1 ảnh cho lượt này (lặp lại được, tối
                   đa 5 ảnh; chỉ PNG/JPEG/GIF/WebP). Ảnh đi tới model
                   qua đúng kênh vision của desktop (validate + gate
                   model hỗ trợ vision, fail-closed). --prompt được
                   bỏ trống khi chỉ gửi ảnh.
  --auto-approve   (run) TỰ DUYỆT mọi tool call cần duyệt trong run này.
                   Mặc định (không có cờ): approval ở headless BỊ TỪ CHỐI
                   fail-closed vì không có UI để hiện thẻ duyệt — run trả
                   text "đã hủy", exit code 3. Không có auto-approve ngầm.

KEY:
  Provider API-key lấy từ env OPENBOT_<PROVIDER>_API_KEY
  (vd OPENBOT_GEMINI_API_KEY, OPENBOT_OPENAI_API_KEY). CLI không đọc
  Vault của desktop và không dùng key nào khác.

EXIT CODE: 0 xong · 1 lỗi dùng/config · 2 run lỗi · 3 approval bị từ chối.
`;

function fail(message: string, code = 1): never {
  process.stderr.write(`open-bot: ${message}\n`);
  process.exit(code);
}

/** Flags đã parse: một key lặp lại (vd --image) thành mảng string. */
export type CliFlags = Record<string, string | boolean | string[]>;

function resolveDataDir(args: CliFlags): string {
  const flag = args['data-dir'];
  if (typeof flag === 'string' && flag.trim() !== '') return path.resolve(flag.trim());
  const env = process.env['OPENBOT_DATA_DIR'];
  if (env && env.trim() !== '') return path.resolve(env.trim());
  return path.join(os.homedir(), '.open-bot');
}

/** Parse argv dạng `--key value` / `--flag` / positional. Một key lặp
 *  lại (vd `--image a.png --image b.png`) gom thành mảng, giữ thứ tự. */
function parseArgs(argv: string[]): { positional: string[]; flags: CliFlags } {
  const positional: string[] = [];
  const flags: CliFlags = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i] ?? '';
    if (arg.startsWith('--')) {
      const key = arg.slice(2);
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith('--')) {
        const prev = flags[key];
        if (Array.isArray(prev)) prev.push(next);
        else if (typeof prev === 'string') flags[key] = [prev, next];
        else flags[key] = next;
        i += 1;
      } else {
        flags[key] = true;
      }
    } else {
      positional.push(arg);
    }
  }
  return { positional, flags };
}

interface BotsFileEntry {
  bot: BotConfig;
  provider: CreateBotProviderConfig;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function loadBotsFile(dataDir: string): BotsFileEntry[] {
  const file = path.join(dataDir, 'bots.json');
  let text: string;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch {
    return [];
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    fail(`bots.json hỏng (${file}): ${err instanceof Error ? err.message : String(err)}`);
  }
  if (!Array.isArray(parsed)) fail(`bots.json sai định dạng: cần mảng [{bot, provider}].`);
  const out: BotsFileEntry[] = [];
  for (const entry of parsed as unknown[]) {
    if (!isRecord(entry) || !isRecord(entry['bot']) || !isRecord(entry['provider'])) {
      fail('bots.json sai định dạng: mỗi entry cần {bot, provider} là object.');
    }
    out.push(entry as unknown as BotsFileEntry);
  }
  return out;
}

/** Key provider từ env OPENBOT_<ID>_API_KEY (mock thì không cần key). */
function apiKeyFromEnv(providerId: string): string | undefined {
  if (providerId === 'mock') return undefined;
  const envName = `OPENBOT_${providerId.toUpperCase().replace(/[^A-Z0-9]/g, '_')}_API_KEY`;
  const value = process.env[envName];
  return value && value.trim() !== '' ? value : undefined;
}

/** MIME theo đuôi file cho --image (khớp VISION_ALLOWED_MIME_TYPES). */
const IMAGE_EXT_TO_MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
};

/**
 * v0.89a (vision qua headless CLI): đọc các file `--image` thành
 * `VisionAttachment[]` (base64). File không đọc được / đuôi không hỗ
 * trợ / quá giới hạn → fail (exit 1) với lỗi rõ ràng, chưa chạy bot.
 * Validate cuối bằng `validateVisionAttachments` của core (cùng luật
 * với desktop: tối đa 5 ảnh, 10 MB/ảnh, 20 MB tổng).
 */
function loadImageAttachments(flags: CliFlags): VisionAttachment[] {
  const raw = flags['image'];
  if (raw === undefined) return [];
  const paths = Array.isArray(raw) ? raw : [raw];
  const attachments: VisionAttachment[] = [];
  for (const p of paths) {
    if (typeof p !== 'string' || p.trim() === '') {
      fail('--image cần đường dẫn file ảnh: --image <file>.');
    }
    const file = path.resolve(p.trim());
    const ext = path.extname(file).toLowerCase();
    const mimeType = IMAGE_EXT_TO_MIME[ext];
    if (!mimeType) {
      fail(
        `ảnh "${p}" có đuôi "${ext || '(không có đuôi)'}" không hỗ trợ — chỉ PNG, JPEG, GIF và WebP.`,
      );
    }
    let data: string;
    try {
      data = fs.readFileSync(file).toString('base64');
    } catch (err) {
      fail(`không đọc được ảnh "${p}": ${err instanceof Error ? err.message : String(err)}`);
    }
    attachments.push({ mimeType, data, name: path.basename(file) });
  }
  const vision = validateVisionAttachments(attachments);
  if (!vision.ok) fail(vision.error);
  return vision.attachments;
}

async function cmdRun(flags: CliFlags): Promise<number> {
  // v0.97 (harness v2): --job chạy job kiểu CI từ file JSON.
  if (typeof flags['job'] === 'string' && flags['job'].trim() !== '') {
    return cmdRunJob(flags);
  }
  // v0.89a: --prompt được bỏ trống khi có --image (tin chỉ-ảnh, như
  // desktop chat:send). Không prompt lẫn không ảnh thì vẫn lỗi như cũ.
  const prompt = typeof flags['prompt'] === 'string' ? flags['prompt'].trim() : '';
  const attachments = loadImageAttachments(flags);
  if (prompt === '' && attachments.length === 0) {
    fail('run cần --prompt "..." không rỗng (hoặc --image <file> để gửi ảnh).');
  }
  const dataDir = resolveDataDir(flags);
  const asJson = flags['json'] === true;
  const exportFile = typeof flags['export'] === 'string' ? flags['export'] : undefined;
  const autoApprove = flags['auto-approve'] === true;
  if (autoApprove) {
    process.stderr.write(
      'open-bot: cảnh báo: --auto-approve bật — mọi tool call cần duyệt trong run này sẽ được tự duyệt.\n',
    );
  }

  let bot: BotConfig;
  let provider: CreateBotProviderConfig;
  const botRef = flags['bot'];
  const providerId = flags['provider'];
  if (typeof botRef === 'string' && botRef.trim() !== '') {
    const entries = loadBotsFile(dataDir);
    const found = entries.find(
      (e) => e.bot.id === botRef || e.bot.name.toLowerCase() === botRef.toLowerCase(),
    );
    if (!found) {
      fail(
        `Không thấy bot "${botRef}" trong ${path.join(dataDir, 'bots.json')} — kiểm tra id/tên bot, hoặc dùng --provider/--model để tạo bot tạm.`,
      );
    }
    bot = found.bot;
    provider = found.provider;
  } else if (typeof providerId === 'string' && providerId.trim() !== '') {
    const model = flags['model'];
    if (typeof model !== 'string' || model.trim() === '') {
      fail('run với --provider cần thêm --model <model>.');
    }
    const id = providerId.trim();
    bot = {
      id: `cli-${Date.now()}`,
      name: `CLI ${id}`,
      providerId: id,
      model: model.trim(),
      systemPrompt: 'Bạn là trợ lý chạy từ terminal. Trả lời ngắn gọn.',
      workspaceDir: path.join(dataDir, 'workspaces', 'cli'),
      autoApprove: false,
    };
    provider = {
      id,
      label: id,
      defaultModel: model.trim(),
      ...(id === 'mock'
        ? { mockResponses: [{ text: 'mock reply' }] }
        : {}),
    };
  } else {
    fail('run cần --bot <id|name> hoặc --provider <id> --model <model>.');
  }

  // Provider API-key: lấy từ env; mock không cần. Không có key → lỗi
  // rõ trước khi tạo bot (không gọi provider rồi mới lỗi khó hiểu).
  const apiKey = apiKeyFromEnv(provider.id);
  if (provider.id !== 'mock' && !provider.apiKey && !apiKey) {
    fail(
      `Provider "${provider.id}" cần key: đặt env OPENBOT_${provider.id.toUpperCase().replace(/[^A-Z0-9]/g, '_')}_API_KEY, hoặc thêm "apiKey" vào entry provider trong bots.json.`,
    );
  }
  if (apiKey) provider = { ...provider, apiKey };

  // Provider API-key đã kiểm tra ở trên; chạy bot qua hàm dùng chung
  // với --job (v0.97) để cả hai đường cùng xử lý approval fail-closed.
  let outcome: { botId: string; botName: string; text: string; stopped: boolean; runId: string };
  try {
    outcome = await executeBotRun({ bot, provider, prompt, attachments, autoApprove, dataDir });
  } catch (err) {
    process.stderr.write(`open-bot: run lỗi: ${err instanceof Error ? err.message : String(err)}\n`);
    return 2;
  }
  const approvalDenied = outcome.text === APPROVAL_DENIED_TEXT;
  const output = { ...outcome, approvalDenied };
  if (exportFile) {
    const outPath = path.resolve(exportFile);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, JSON.stringify(output, null, 2), 'utf8');
    process.stderr.write(`open-bot: đã ghi kết quả JSON vào ${outPath}\n`);
  }
  if (asJson) {
    process.stdout.write(`${JSON.stringify(output)}\n`);
  } else {
    process.stdout.write(`${outcome.text}\n`);
  }
  return approvalDenied ? 3 : 0;
}

/**
 * Chạy 1 bot turn headless qua coordinator in-process (dùng chung cho
 * `run` thường và `run --job`).
 *
 * v0.50 (M8): coordinator + harness KHÔNG gắn UI handler → permission
 * từ CLI engine bị broker từ chối fail-closed. Approval của loop (tool
 * call) đi qua event 'approval-needed': CLI trả lời NGAY (deny mặc
 * định, allow chỉ khi autoApprove) thay vì chờ hết timeout 10 phút
 * của coordinator. `abortSignal` (job timeout) đua với run: khi hết
 * giờ, run bị dừng qua coordinator.stopBot và hàm này throw lỗi
 * timeout để HeadlessJobRunner trả exit code 2.
 */
async function executeBotRun(opts: {
  bot: BotConfig;
  provider: CreateBotProviderConfig;
  prompt: string;
  attachments: VisionAttachment[];
  autoApprove: boolean;
  dataDir: string;
  abortSignal?: AbortSignal;
}): Promise<{ botId: string; botName: string; text: string; stopped: boolean; runId: string }> {
  const { bot, provider, prompt, attachments, autoApprove, dataDir, abortSignal } = opts;
  let coordinator: AgentCoordinator | null = null;
  const harness = new LocalHarness({ dataDir });
  coordinator = new AgentCoordinator({
    dataDir,
    harness,
    emit: (notification: CoordinatorNotification) => {
      if (notification.event !== 'agent.event') return;
      const event = notification.data as AgentEvent;
      if (event.kind !== 'approval-needed' || !coordinator) return;
      const payload = event.payload as { callId?: unknown; call?: { name?: unknown } };
      const callId = typeof payload.callId === 'string' ? payload.callId : undefined;
      if (!callId) return;
      const toolName = typeof payload.call?.name === 'string' ? payload.call.name : '?';
      if (autoApprove) {
        process.stderr.write(`open-bot: tự duyệt (theo --auto-approve): ${toolName}\n`);
        coordinator.respondApproval({ callId, approved: true });
      } else {
        process.stderr.write(
          `open-bot: từ chối approval headless (không có UI): ${toolName} — dùng --auto-approve để tự duyệt tường minh.\n`,
        );
        coordinator.respondApproval({ callId, approved: false });
      }
    },
  });
  try {
    await coordinator.createBot({ bot, provider });
    const runPromise = coordinator.run({
      botId: bot.id,
      text: prompt,
      ...(attachments.length > 0 ? { attachments } : {}),
    });
    let result: Awaited<typeof runPromise>;
    if (abortSignal) {
      result = await Promise.race([
        runPromise,
        new Promise<never>((_resolve, reject) => {
          if (abortSignal.aborted) {
            reject(new Error('Job timed out.'));
            return;
          }
          abortSignal.addEventListener(
            'abort',
            () => {
              try {
                void coordinator?.stopBot?.({ botId: bot.id });
              } catch {
                // Stop là best-effort; lỗi timeout vẫn được báo dưới đây.
              }
              reject(new Error('Job timed out.'));
            },
            { once: true },
          );
        }),
      ]);
    } else {
      result = await runPromise;
    }
    return {
      botId: bot.id,
      botName: bot.name,
      text: result.text ?? '',
      stopped: result.stopped,
      runId: result.runId ?? '',
    };
  } finally {
    await waitForCoordinatorShutdownCleanup(() => coordinator.shutdownAndWait(), 10_000);
  }
}

/**
 * v0.97 (harness v2): `open-bot run --job <file.json>` — chạy job kiểu
 * CI từ file: đọc + validate job (HeadlessJobRunner), giải quyết
 * bot/provider như `run` thường, chạy qua executeBotRun, in kết quả
 * JSON (hoặc text) + NDJSON khi job yêu cầu, exit code theo
 * HeadlessJobResult (0 / 1 / 2 / 3). Provider mock và CLI-kind không
 * đi qua router (shouldBypassRouter trong core).
 */
async function cmdRunJob(flags: CliFlags): Promise<number> {
  const jobFile = (flags['job'] as string).trim();
  const dataDir = resolveDataDir(flags);
  const asJson = flags['json'] === true;
  const exportFile = typeof flags['export'] === 'string' ? flags['export'] : undefined;
  let job;
  try {
    job = loadHeadlessJobFile(jobFile);
  } catch (err) {
    fail(`Job file không hợp lệ: ${err instanceof Error ? err.message : String(err)}`);
  }
  const autoApprove = job.autoApprove === true;
  if (autoApprove) {
    process.stderr.write(
      'open-bot: cảnh báo: job bật autoApprove — mọi tool call cần duyệt trong run này sẽ được tự duyệt.\n',
    );
  }
  let bot: BotConfig;
  let provider: CreateBotProviderConfig;
  if (typeof job.bot === 'string' && job.bot.trim() !== '') {
    const entries = loadBotsFile(dataDir);
    const found = entries.find(
      (e) => e.bot.id === job.bot || e.bot.name.toLowerCase() === job.bot!.toLowerCase(),
    );
    if (!found) {
      fail(
        `Không thấy bot "${job.bot}" trong ${path.join(dataDir, 'bots.json')} — kiểm tra id/tên bot, hoặc dùng provider/model trong job.`,
      );
    }
    bot = found.bot;
    provider = found.provider;
  } else {
    const id = (job.provider as string).trim();
    bot = {
      id: `cli-${Date.now()}`,
      name: `CLI ${id}`,
      providerId: id,
      model: (job.model as string).trim(),
      systemPrompt: 'Bạn là trợ lý chạy từ terminal. Trả lời ngắn gọn.',
      workspaceDir: path.join(dataDir, 'workspaces', 'cli'),
      autoApprove: false,
    };
    provider = {
      id,
      label: id,
      defaultModel: (job.model as string).trim(),
      ...(id === 'mock' ? { mockResponses: [{ text: 'mock reply' }] } : {}),
    };
  }
  const apiKey = apiKeyFromEnv(provider.id);
  if (provider.id !== 'mock' && !provider.apiKey && !apiKey) {
    fail(
      `Provider "${provider.id}" cần key: đặt env OPENBOT_${provider.id.toUpperCase().replace(/[^A-Z0-9]/g, '_')}_API_KEY, hoặc thêm "apiKey" vào entry provider trong bots.json.`,
    );
  }
  if (apiKey) provider = { ...provider, apiKey };
  const attachments: VisionAttachment[] = [];
  if (job.imageFiles) {
    const imageFlags: CliFlags = { image: job.imageFiles.length === 1 ? job.imageFiles[0] as string : job.imageFiles };
    attachments.push(...loadImageAttachments(imageFlags));
  }
  const prompt = typeof job.prompt === 'string' ? job.prompt : '';
  const runner = new HeadlessJobRunner(
    async (jobArg, runOpts) => {
      const outcome = await executeBotRun({
        bot,
        provider,
        prompt,
        attachments,
        autoApprove,
        dataDir,
        abortSignal: runOpts.signal,
      });
      return outcome;
    },
    { ndjsonStream: process.stdout },
  );
  const result = await runner.runJob(job);
  const output = {
    jobName: result.jobName,
    botId: result.botId,
    botName: result.botName,
    text: result.text,
    stopped: result.stopped,
    runId: result.runId,
    approvalDenied: result.approvalDenied,
    durationMs: result.durationMs,
    exitCode: result.exitCode,
    eventsEmitted: result.eventsEmitted,
  };
  if (exportFile) {
    const outPath = path.resolve(exportFile);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, JSON.stringify(output, null, 2), 'utf8');
    process.stderr.write(`open-bot: đã ghi kết quả JSON vào ${outPath}\n`);
  }
  if (asJson || !job.ndjson) {
    process.stdout.write(asJson ? `${JSON.stringify(output)}\n` : `${result.text}\n`);
  }
  return result.exitCode;
}

/**
 * v0.97 (harness v2): `open-bot harness <routines|health|webhook-status>`.
 * Chỉ đọc trạng thái local (routines file, probe máy, log delivery) —
 * không chạy bot, không chạm provider, không đọc Vault.
 */
async function cmdHarness(sub: string | undefined, positional: string[], flags: CliFlags): Promise<number> {
  const dataDir = resolveDataDir(flags);
  const asJson = flags['json'] === true;
  switch (sub) {
    case 'routines': {
      if (positional[0] !== 'list') {
        fail('harness routines chỉ hỗ trợ "list": open-bot harness routines list [--json].');
      }
      const store = new JsonFileRoutineStore(dataDir);
      const routines = store.list();
      const rows = routines.map((r) => {
        const runs = store.listRuns(r.id);
        const latest = runs.length > 0 ? runs[runs.length - 1] : undefined;
        return {
          id: r.id,
          name: r.name,
          botId: r.botId,
          trigger: r.trigger,
          enabled: r.enabled,
          nextRunAt: r.nextRunAt ?? null,
          lastRunAt: r.lastRunAt ?? null,
          latestRun: latest ? { id: latest.id, status: latest.status, attempt: latest.attempt } : null,
        };
      });
      if (asJson) {
        process.stdout.write(`${JSON.stringify(rows)}\n`);
      } else if (rows.length === 0) {
        process.stdout.write('Chưa có routine v2 nào.\n');
      } else {
        process.stdout.write(
          `${rows.map((r) => `${r.id}  ${r.name}  [${r.enabled ? 'enabled' : 'disabled'}]  trigger=${r.trigger.kind}  next=${r.nextRunAt ?? '—'}  latest=${r.latestRun ? r.latestRun.status : '—'}`).join('\n')}\n`,
        );
      }
      return 0;
    }
    case 'health': {
      const botId = typeof flags['bot'] === 'string' && flags['bot'].trim() !== '' ? flags['bot'].trim() : 'local';
      // Probe nền: không chặn turn, không gọi provider — chỉ đo máy local.
      const prober = new BotComputerHealthProber({});
      prober.register({ botId });
      const health = await prober.probeOne(botId);
      if (!health) fail(`Không probe được bot "${botId}".`);
      if (asJson) {
        process.stdout.write(`${JSON.stringify(health)}\n`);
      } else {
        const lines = [
          `Bot "${health.botId}": ${health.status.toUpperCase()} (probe ${health.probeDurationMs}ms, ${health.probedAt})`,
        ];
        if (health.cpuLoad !== undefined) lines.push(`  CPU load: ${Math.round(health.cpuLoad * 100)}%`);
        if (health.memoryUsedRatio !== undefined) lines.push(`  memory used: ${Math.round(health.memoryUsedRatio * 100)}%`);
        if (health.diskUsedRatio !== undefined) lines.push(`  disk used: ${Math.round(health.diskUsedRatio * 100)}%`);
        if (health.reasons.length > 0) lines.push(`  reasons: ${health.reasons.join(' ')}`);
        process.stdout.write(`${lines.join('\n')}\n`);
      }
      return health.status === 'unhealthy' ? 2 : 0;
    }
    case 'webhook-status': {
      const tools = createHarnessV2Tools({ stateDir: dataDir });
      const tool = tools.find((t) => t.definition.name === 'harness_webhook_status');
      if (!tool) fail('Không tìm thấy tool harness_webhook_status.');
      const text = await tool.execute({}, { workspaceDir: dataDir, botId: 'cli' });
      if (asJson) {
        process.stdout.write(`${JSON.stringify({ status: text })}\n`);
      } else {
        process.stdout.write(`${text}\n`);
      }
      return 0;
    }
    case undefined:
      fail('harness cần subcommand: routines list | health [--bot <id>] | webhook-status.');
      break;
    default:
      fail(`Không rõ lệnh harness "${sub}".`);
      break;
  }
  return 0;
}

/**
/**
 * `open-bot doctor` — gộp hai bộ kiểm tra (v1.05 + v1.06 Đội T3).
 *
 * Bộ v1.05: Node, provider đã cấu hình, Ollama local, MCP servers,
 * RAM, ổ đĩa, port headless. Bộ v1.06 (T3): 11 check Node/npm, OS,
 * CPU/RAM/đĩa, CLI agent đã đăng nhập, harness loopback/cổng, vault,
 * thư mục dữ liệu. Hai bộ có thể trùng id (memory/disk/vault) nhưng
 * là hai cách đo khác nhau nên giữ cả hai trong báo cáo gộp.
 *
 * Exit 0 khi không có check fail (warn vẫn 0), 2 khi có check fail.
 * `--only a,b` lọc check ở cả hai bộ; `--port N` đổi cổng harness
 * cần kiểm tra (sai cổng → exit 1).
 */
async function cmdDoctor(flags: CliFlags): Promise<number> {
  const dataDir = resolveDataDir(flags);
  const asJson = flags['json'] === true;
  const portRaw = flags['port'];
  let harnessPort: number | undefined;
  if (typeof portRaw === 'string' && portRaw.trim() !== '') {
    const n = Number.parseInt(portRaw, 10);
    if (!Number.isInteger(n) || n <= 0 || n > 65535) fail('--port phải là số cổng 1–65535.');
    harnessPort = n;
  }
  let only: string[] | undefined;
  const onlyRaw = flags['only'];
  if (typeof onlyRaw === 'string' && onlyRaw.trim() !== '') {
    only = onlyRaw.split(',').map((s) => s.trim()).filter((s) => s !== '');
    const valid = [
      'node-version', 'npm-version', 'os', 'cpu', 'memory', 'disk', 'cli-engines',
      'harness-loopback', 'harness-port', 'vault', 'data-dir',
      'node', 'datadir', 'providers', 'ollama', 'mcp', 'headless-port',
    ];
    for (const id of only) {
      if (!valid.includes(id)) fail(`--only có check không rõ "${id}" — hợp lệ: ${valid.join(', ')}.`);
    }
  }
  // Bộ v1.06 (T3): 11 check môi trường/CLI/harness/vault.
  const t3Ids = [
    'node-version', 'npm-version', 'os', 'cpu', 'memory', 'disk', 'cli-engines',
    'harness-loopback', 'harness-port', 'vault', 'data-dir',
  ];
  const t3Only = only === undefined ? undefined : only.filter((id) => t3Ids.includes(id));
  const t3Report = await runDoctor(
    { dataDir, ...(harnessPort ? { harnessPort } : {}) },
    { ...(t3Only === undefined ? {} : { only: t3Only as DoctorCheckId[] }) },
  );
  // Bộ v1.05: Node/provider/Ollama/MCP/RAM/đĩa/port headless.
  const v105Report = await runDoctorChecks({ dataDir });
  const v105Checks = only === undefined ? v105Report.checks : v105Report.checks.filter((c) => only.includes(c.id));
  const checks = [...t3Report.checks, ...v105Checks];
  const pass = checks.filter((c) => c.status === 'pass' || c.status === 'ok').length;
  const warn = checks.filter((c) => c.status === 'warn').length;
  const failCount = checks.filter((c) => c.status === 'fail').length;
  const v105Pass = v105Checks.filter((c) => c.status === 'ok').length;
  const v105Warn = v105Checks.filter((c) => c.status === 'warn').length;
  const v105Fail = v105Checks.filter((c) => c.status === 'fail').length;
  if (asJson) {
    const report = {
      ok: failCount === 0,
      summary: { ok: pass, warn, fail: failCount, total: checks.length, pass },
      checks,
      checkedAt: v105Report.checkedAt,
      durationMs: v105Report.durationMs,
      ranAt: t3Report.ranAt,
    };
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  } else {
    const useColor = process.stdout.isTTY === true;
    process.stdout.write(`${formatDoctorReport(t3Report)}\n`);
    const v105Filtered = {
      ...v105Report,
      ok: v105Fail === 0,
      summary: { ok: v105Pass, warn: v105Warn, fail: v105Fail },
      checks: v105Checks,
    };
    process.stdout.write(`${renderDoctorReport(v105Filtered, useColor)}\n`);
  }
  return failCount > 0 ? 2 : 0;
}

async function cmdDriver(
  sub: string | undefined,
  positional: string[],
  flags: CliFlags,
): Promise<number> {
  const dataDir = resolveDataDir(flags);
  const asJson = flags['json'] === true;
  const registry = new DriverRegistry({ dataDir });
  const out = (obj: unknown, text: string): void => {
    process.stdout.write(asJson ? `${JSON.stringify(obj)}\n` : text);
  };
  const needId = (): string => {
    const id = positional[0];
    if (!id) fail(`driver ${sub ?? ''} cần id: open-bot driver ${sub ?? '<lệnh>'} <id>.`);
    return id;
  };
  const strFlag = (key: string): string | undefined => {
    const raw = flags[key];
    return typeof raw === 'string' && raw.trim() !== '' ? raw.trim() : undefined;
  };
  const arrFlag = (key: string): string[] | undefined => {
    const raw = flags[key];
    if (typeof raw === 'string') return [raw];
    if (Array.isArray(raw)) return raw.filter((v): v is string => typeof v === 'string');
    return undefined;
  };
  switch (sub) {
    case 'list': {
      const drivers = registry.list();
      out(
        { drivers },
        drivers.length === 0
          ? 'Chưa có driver nào — đăng ký bằng `open-bot driver register …`.\n'
          : `${drivers.map((d) => `${d.id}  ${d.name}  provider=${d.providerId}  binary=${d.binaryPath}  format=${d.streamFormat}  ${d.enabled ? 'enabled' : 'disabled'}`).join('\n')}\n`,
      );
      return 0;
    }
    case 'register': {
      const id = strFlag('id');
      const name = strFlag('name');
      const provider = strFlag('provider');
      const binary = strFlag('binary');
      const format = strFlag('format');
      if (!id || !name || !provider || !binary || !format) {
        fail('driver register cần: --id <id> --name <name> --provider <id> --binary <path> --format <json|json-rpc|acp|ndjson>.');
      }
      try {
        const cfg = registry.register({
          id,
          name,
          providerId: provider,
          binaryPath: binary,
          streamFormat: format as 'json' | 'json-rpc' | 'acp' | 'ndjson',
          ...(arrFlag('argv') ? { argv: arrFlag('argv') as string[] } : {}),
          ...(arrFlag('version-args') ? { versionArgs: arrFlag('version-args') as string[] } : {}),
          ...(arrFlag('probe-args') ? { probeArgs: arrFlag('probe-args') as string[] } : {}),
        });
        out({ ok: true, driver: cfg }, `Đã đăng ký driver "${cfg.id}" (${cfg.name}, ${cfg.streamFormat}) → ${registry.filePath}\n`);
        return 0;
      } catch (err) {
        fail(`Không đăng ký được driver: ${err instanceof Error ? err.message : String(err)}`);
      }
      return 0;
    }
    case 'test': {
      const id = needId();
      const driver = registry.get(id);
      if (!driver) fail(`Driver "${id}" không tồn tại.`);
      const result = await probeDriver(driver);
      out(
        result,
        result.ok
          ? `Driver "${id}": OK — version ${result.version ?? '(không rõ)'}${result.signedIn === true ? ', đã đăng nhập' : result.signedIn === false ? ', chưa đăng nhập' : ''} (${result.latencyMs}ms)\n`
          : `Driver "${id}": LỖI — ${result.error ?? 'không rõ nguyên nhân'}\n`,
      );
      return result.ok ? 0 : 2;
    }
    case 'enable':
    case 'disable': {
      const id = needId();
      try {
        const cfg = sub === 'enable' ? registry.enable(id) : registry.disable(id);
        out({ ok: true, driver: cfg }, `Driver "${id}" đã ${sub === 'enable' ? 'bật' : 'tắt'}.\n`);
        return 0;
      } catch (err) {
        fail(err instanceof Error ? err.message : String(err));
      }
      return 0;
    }
    case 'remove': {
      const id = needId();
      try {
        const removed = registry.remove(id);
        out({ ok: true, removed }, `Đã xoá driver "${id}".\n`);
        return 0;
      } catch (err) {
        fail(err instanceof Error ? err.message : String(err));
      }
      return 0;
    }
    case undefined:
      fail('driver cần subcommand: list | register | test <id> | enable <id> | disable <id> | remove <id>.');
      break;
    default:
      fail(`Không rõ lệnh driver "${sub}".`);
      break;
  }
  return 0;
}

/**
 * v1.06 (Đội T3): `open-bot engine ...` — chọn engine cho bot.
 */
async function cmdEngine(
  sub: string | undefined,
  positional: string[],
  flags: CliFlags,
): Promise<number> {
  const dataDir = resolveDataDir(flags);
  const asJson = flags['json'] === true;
  const out = (obj: unknown, text: string): void => {
    process.stdout.write(asJson ? `${JSON.stringify(obj)}\n` : text);
  };
  const strFlag = (key: string): string | undefined => {
    const raw = flags[key];
    return typeof raw === 'string' && raw.trim() !== '' ? raw.trim() : undefined;
  };
  const picker = new EnginePicker({ dataDir });

  /** Catalog engine hiện tại (CLI detect + driver + API). */
  const buildCatalog = async (): Promise<ReturnType<typeof listEngines>> => {
    let detected = null;
    try {
      const registry = new DetectedEngineRegistry({ stateFilePath: path.join(dataDir, 'detected-engines.json') });
      detected = await registry.detect();
    } catch {
      detected = null;
    }
    const drivers = new DriverRegistry({ dataDir }).list();
    return listEngines({ detected, drivers });
  };
  const botDefault = (botId: string): { botId: string; providerId: string; model: string } | null => {
    const entries = loadBotsFile(dataDir);
    const entry = entries.find((e) => e.bot.id === botId || e.bot.name === botId);
    if (!entry) return null;
    return { botId: entry.bot.id, providerId: entry.bot.providerId, model: entry.bot.model };
  };

  switch (sub) {
    case 'list': {
      const engines = await buildCatalog();
      out(
        { engines },
        engines.length === 0
          ? 'Không có engine nào.\n'
          : `${engines
              .map(
                (e) =>
                  `${e.id}  ${e.label}  provider=${e.providerId}${e.models.length > 0 ? `  models=${e.models.join(',')}` : ''}${e.accountLabel ? `  (${e.accountLabel})` : ''}  ${e.installed && e.enabled && e.signedIn !== false ? 'chọn được' : `không chọn được (${e.unavailableReason ?? 'chưa rõ'})`}`,
              )
              .join('\n')}\n`,
      );
      return 0;
    }
    case 'pick': {
      const botId = strFlag('bot');
      const engineId = strFlag('engine');
      const model = strFlag('model');
      if (!botId || !engineId || !model) fail('engine pick cần: --bot <id> --engine <cli:..|api:..|driver:..> --model <model>.');
      const def = botDefault(botId);
      if (!def) fail(`Không thấy bot "${botId}" trong bots.json.`);
      try {
        const engines = await buildCatalog();
        const pick = picker.pick(def.botId, engineId, model, engines);
        out({ ok: true, pick }, `Bot "${def.botId}" sẽ chạy bằng engine ${pick.engineId} (model ${pick.model}).\n`);
        return 0;
      } catch (err) {
        fail(err instanceof Error ? err.message : String(err));
      }
      return 0;
    }
    case 'current': {
      const botId = strFlag('bot');
      if (!botId) fail('engine current cần --bot <id>.');
      const def = botDefault(botId);
      if (!def) fail(`Không thấy bot "${botId}" trong bots.json.`);
      const engines = await buildCatalog();
      const current = picker.currentEngine(def, engines);
      out(
        current,
        `Bot "${current.botId}": engine ${current.engineId} (${current.label ?? current.providerId}), model ${current.model}${current.fromPick ? ' [đã chọn]' : ' [mặc định của bot]'}\n`,
      );
      return 0;
    }
    case 'unpick': {
      const botId = strFlag('bot');
      if (!botId) fail('engine unpick cần --bot <id>.');
      const removed = picker.unpick(botId);
      if (!removed) fail(`Bot "${botId}" chưa có lựa chọn engine nào để xoá.`);
      out({ ok: true, removed }, `Đã xoá lựa chọn engine của bot "${botId}" (bot về mặc định của nó).\n`);
      return 0;
    }
    case undefined:
      fail('engine cần subcommand: list | pick --bot <id> --engine <id> --model <model> | current --bot <id> | unpick --bot <id>.');
      break;
    default:
      fail(`Không rõ lệnh engine "${sub}".`);
      break;
  }
  return 0;
}

/**
 * v1.05 (Đội T3): `open-bot team apply <file.json|yaml> [--dry-run]`.
 * JSON giữ hành vi cũ; YAML (version 1) apply qua applyTeamFile —
 * ghi team.json + quota máy-tính-bot (team-computers.json). File YAML
 * dạng team-bots (dòng đầu `team:`) thì áp dụng Team YAML v1.06
 * (tạo/cập nhật bots.json) — nhánh đó nằm trong thân hàm phía dưới.
 */
function cmdTeamApply(positional: string[], flags: CliFlags): number {
  const file = positional[0];
  if (!file) fail('team apply cần đường dẫn file: open-bot team apply <file.json|yaml>.');
  const dataDir = resolveDataDir(flags);
  const asJson = flags['json'] === true;
  const dryRun = flags['dry-run'] === true;
  // v1.06 (Đội T3): file YAML dạng team-bots (dòng đầu `team:`) thì áp
  // dụng Team YAML v1.06 (tạo/cập nhật bots.json) rồi return sớm; các
  // dạng khác (YAML version 1 / JSON) đi đường applyTeamFile phía dưới.
  // (Nhánh này PHẢI chạy trước applyTeamFile: file team-bots không có
  // `version: 1` nên applyTeamFile sẽ throw trước khi tới đây.)
  if (/\.ya?ml$/i.test(file)) {
    let text: string;
    try {
      text = fs.readFileSync(path.resolve(file), 'utf8');
    } catch (err) {
      fail(`Không đọc được file team "${file}": ${err instanceof Error ? err.message : String(err)}`);
    }
    const firstLine = text.split('\n').map((s) => s.trim()).find((s) => s !== '') ?? '';
    if (firstLine.startsWith('team:')) {
      let teamResult;
      try {
        teamResult = applyTeamYamlV106(dataDir, text);
      } catch (err) {
        if (err instanceof TeamYamlError) fail(`Team YAML không hợp lệ: ${err.message}`);
        fail(`Không áp dụng được team YAML: ${err instanceof Error ? err.message : String(err)}`);
      }
      if (asJson) {
        process.stdout.write(`${JSON.stringify({ ok: true, ...teamResult })}\n`);
      } else {
        process.stdout.write(
          `Đã áp dụng team "${teamResult.teamName}": ${teamResult.created} bot mới, ${teamResult.updated} bot cập nhật (${teamResult.botIds.join(', ') || 'không có bot nào'}) → ${teamResult.botsPath}\n`,
        );
      }
      return 0;
    }
  }
  let result;
  try {
    result = applyTeamFile(path.resolve(file), dataDir, { dryRun });
  } catch (err) {
    fail(`Không áp dụng được team từ "${file}": cấu hình team không hợp lệ: ${err instanceof Error ? err.message : String(err)}`);
  }
  const output = {
    ok: true,
    dryRun,
    id: result.team.id,
    name: result.team.name,
    members: result.team.members.length,
    sharedBots: result.team.sharedBots.length,
    computerQuotas: result.computerQuotas,
    path: result.teamPath,
  };
  if (asJson) {
    process.stdout.write(`${JSON.stringify(output)}\n`);
  } else {
    process.stdout.write(
      dryRun
        ? `Dry-run OK: team "${result.team.name}" (id ${result.team.id}) hợp lệ — ${result.team.members.length} thành viên, ${result.team.sharedBots.length} bot, ${result.computerQuotas} quota computer (chưa ghi gì).\n`
        : `Đã áp dụng team "${result.team.name}" (id ${result.team.id}): ${result.team.members.length} thành viên, ${result.team.sharedBots.length} bot chia sẻ, ${result.computerQuotas} quota computer → ${output.path}\n`,
    );
  }
  return 0;
}

/**
 * v1.05 (Đội T3): `open-bot team diff <file.yaml|json> [--json]`.
 * So sánh file team với team hiện có (chỉ đọc, không ghi).
 */
function cmdTeamDiff(positional: string[], flags: CliFlags): number {
  const file = positional[0];
  if (!file) fail('team diff cần đường dẫn file: open-bot team diff <file.yaml|json>.');
  const dataDir = resolveDataDir(flags);
  const asJson = flags['json'] === true;
  const resolved = path.resolve(file);
  let text: string;
  try {
    text = fs.readFileSync(resolved, 'utf8');
  } catch (err) {
    fail(`Không đọc được file team "${file}": ${err instanceof Error ? err.message : String(err)}`);
  }
  let diff;
  try {
    const lower = resolved.toLowerCase();
    if (lower.endsWith('.yaml') || lower.endsWith('.yml')) {
      diff = diffTeamYaml(text, dataDir);
    } else {
      const team = validateTeamConfig(JSON.parse(text) as unknown);
      diff = diffTeamConfig(team, [], dataDir);
    }
  } catch (err) {
    fail(`Không so sánh được team từ "${file}": ${err instanceof Error ? err.message : String(err)}`);
  }
  if (asJson) {
    process.stdout.write(`${JSON.stringify(diff, null, 2)}\n`);
    return 0;
  }
  if (!diff.changed) {
    process.stdout.write('Team giống hệt team hiện có — không có thay đổi.\n');
    return 0;
  }
  const lines: string[] = ['Thay đổi so với team hiện có:'];
  for (const m of diff.membersAdded) lines.push(`  + thành viên ${m.userId} (${m.name}, ${m.role})`);
  for (const m of diff.membersRemoved) lines.push(`  - thành viên ${m.userId} (${m.name}, ${m.role})`);
  for (const c of diff.membersChanged) {
    lines.push(`  ~ thành viên ${c.userId}: ${c.before.name}/${c.before.role} → ${c.after.name}/${c.after.role}`);
  }
  for (const b of diff.botsAdded) lines.push(`  + bot ${b.botId} (sharedBy ${b.sharedBy ?? ''})`);
  for (const b of diff.botsRemoved) lines.push(`  - bot ${b.botId}`);
  for (const c of diff.botsChanged) lines.push(`  ~ bot ${c.botId}: ${c.changes.join('; ')}`);
  for (const q of diff.quotasAdded) lines.push(`  + quota computer ${q.botId} (${JSON.stringify(q)})`);
  for (const q of diff.quotasRemoved) lines.push(`  - quota computer ${q.botId}`);
  for (const c of diff.quotasChanged) lines.push(`  ~ quota computer ${c.botId}: ${c.changes.join('; ')}`);
  process.stdout.write(`${lines.join('\n')}\n`);
  return 0;
}

/**
 * v1.05 (Đội T3): `open-bot team export [--out file.yaml] [--json]`.
 * Xuất team hiện có ra YAML (kèm quota computer nếu có).
 */
function cmdTeamExport(positional: string[], flags: CliFlags): number {
  const dataDir = resolveDataDir(flags);
  const asJson = flags['json'] === true;
  let yaml: string;
  // v1.06 (Đội T3): nếu có bots.json với >= 1 bot (đã áp Team YAML
  // v1.06) thì xuất dạng team-bots; ngược lại xuất dạng v1.05.
  let botsYaml: string | null = null;
  try {
    const botsRaw = fs.readFileSync(path.join(dataDir, 'bots.json'), 'utf8');
    const bots = JSON.parse(botsRaw) as unknown;
    if (Array.isArray(bots) && bots.length > 0) {
      botsYaml = exportTeamYamlV106(dataDir);
    }
  } catch {
    botsYaml = null;
  }
  try {
    yaml = botsYaml ?? exportTeamYaml(dataDir);
  } catch (err) {
    fail(`Không xuất được team: ${err instanceof Error ? err.message : String(err)}`);
  }
  const outFile = positional[0] ?? (typeof flags['out'] === 'string' ? flags['out'] : undefined);
  if (outFile) {
    const target = path.resolve(outFile);
    try {
      fs.writeFileSync(target, yaml, 'utf8');
    } catch (err) {
      fail(`Không ghi được file "${target}": ${err instanceof Error ? err.message : String(err)}`);
    }
    if (asJson) {
      process.stdout.write(`${JSON.stringify({ ok: true, path: target })}\n`);
    } else {
      process.stdout.write(`Đã xuất team ra ${target}\n`);
    }
    return 0;
  }
  if (asJson) {
    process.stdout.write(`${JSON.stringify({ ok: true, yaml })}\n`);
  } else {
    process.stdout.write(yaml);
  }
  return 0;
}

/**
 * v1.05 (Đội T3): `open-bot headless start|stop|status|serve`.
 * - start: spawn daemon detached (chạy `headless serve`), ghi pid file,
 *   chờ /health tối đa 5s rồi báo URL.
 * - serve: (nội bộ, daemon tự chạy) start server loopback + log file.
 * - stop: SIGTERM theo pid file, chờ tối đa 5s, xoá pid file.
 * - status: pid còn sống không + /health có trả không.
 */
function headlessPort(flags: CliFlags): number {
  const raw = flags['port'];
  if (typeof raw !== 'string') return DOCTOR_HEADLESS_PORT;
  const n = Number.parseInt(raw, 10);
  return Number.isInteger(n) && n > 0 && n < 65536 ? n : DOCTOR_HEADLESS_PORT;
}

function headlessLogFile(dataDir: string, flags: CliFlags): string {
  const raw = flags['log'];
  if (typeof raw === 'string' && raw.trim() !== '') return path.resolve(raw.trim());
  return path.join(dataDir, HEADLESS_LOG_FILE);
}

async function waitForHealth(port: number, timeoutMs: number, expectedPid?: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const health = await probeHeadlessHealth('127.0.0.1', port, 1000);
    // Chỉ chấp nhận đúng server vừa spawn (so pid): một server khác
    // (sóng khác / lần chạy trước) đang giữ cổng thì /health vẫn trả ok
    // — nhận nhầm sẽ báo start thành công giả, rồi `logs` không thấy
    // file log của server mình (v1.44 fix round 6, suite r5).
    if (health && (expectedPid === undefined || health.pid === expectedPid)) return true;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return false;
}

async function cmdHeadlessServe(flags: CliFlags): Promise<number> {
  const dataDir = resolveDataDir(flags);
  const port = headlessPort(flags);
  const logFile = headlessLogFile(dataDir, flags);
  let handle;
  try {
    handle = await startHeadlessServer({ port, logFile });
  } catch (err) {
    fail(`Không start được headless server: ${err instanceof Error ? err.message : String(err)}`);
  }
  writePidFile(dataDir, process.pid);
  const shutdown = async (): Promise<void> => {
    await handle.close();
    removePidFile(dataDir);
    process.exit(0);
  };
  process.on('SIGTERM', () => void shutdown());
  process.on('SIGINT', () => void shutdown());
  // Giữ process sống: server http giữ event loop; thêm interval unref
  // để process không thoát khi không còn connection nào.
  setInterval(() => undefined, 60_000).unref();
  return new Promise<number>(() => {
    // Không resolve — daemon chạy tới khi nhận signal.
  });
}

async function cmdHeadless(sub: string | undefined, positional: string[], flags: CliFlags): Promise<number> {
  const dataDir = resolveDataDir(flags);
  const asJson = flags['json'] === true;
  const out = (obj: unknown, text: string): void => {
    process.stdout.write(asJson ? `${JSON.stringify(obj)}\n` : text);
  };
  switch (sub) {
    case 'serve': {
      return cmdHeadlessServe(flags);
    }
    case 'logs': {
      const logFile = headlessLogFile(dataDir, flags);
      const rawTail = flags['tail'];
      const tailN =
        typeof rawTail === 'string' && Number.isInteger(Number(rawTail)) && Number(rawTail) > 0
          ? Number(rawTail)
          : 50;
      let text: string;
      try {
        text = fs.readFileSync(logFile, 'utf8');
      } catch {
        fail(`Chưa có log headless (${logFile}) — server chưa từng chạy.`);
      }
      const lines = text.split('\n').filter((l) => l !== '');
      const tail = lines.slice(-tailN);
      if (asJson) {
        process.stdout.write(`${JSON.stringify({ ok: true, path: logFile, lines: tail })}\n`);
      } else {
        process.stdout.write(tail.length === 0 ? '(log trống)\n' : `${tail.join('\n')}\n`);
      }
      return 0;
    }
    case 'start': {
      const status = headlessPidStatus(dataDir);
      if (status.status === 'running') {
        out(
          { ok: true, alreadyRunning: true, pid: status.pid },
          `Headless server đã chạy (pid ${status.pid}).\n`,
        );
        return 0;
      }
      if (status.status === 'stale') removePidFile(dataDir);
      const port = headlessPort(flags);
      const logFile = headlessLogFile(dataDir, flags);
      const script = process.argv[1] ?? path.join(process.cwd(), 'dist', 'cli.js');
      const { spawn } = await import('node:child_process');
      const child = spawn(process.execPath, [script, 'headless', 'serve', '--port', String(port), '--log', logFile, '--data-dir', dataDir], {
        detached: true,
        stdio: 'ignore',
      });
      child.unref();
      if (!child.pid) fail('Không spawn được headless server.');
      writePidFile(dataDir, child.pid);
      // Daemon import cả core (nặng) nên boot đo được 20–60s khi máy rỗi
      // và > 60s dưới tải suite (máy 1,5 CPU + sóng song song — r6 fail
      // vì serve chưa boot xong trong 60s) — chờ tối đa 180s, và chỉ
      // nhận /health của đúng pid vừa spawn (xem waitForHealth).
      const up = await waitForHealth(port, 180_000, child.pid);
      if (!up) {
        fail(`Headless server đã spawn (pid ${child.pid}) nhưng không trả /health sau 180s — xem log ${logFile}.`);
      }
      out(
        { ok: true, pid: child.pid, url: `http://127.0.0.1:${port}`, logFile },
        `Headless server đang chạy: http://127.0.0.1:${port} (pid ${child.pid}, log ${logFile})\n`,
      );
      return 0;
    }
    case 'stop': {
      const status = headlessPidStatus(dataDir);
      if (status.status === 'stopped') {
        out({ ok: true, stopped: false }, 'Headless server không chạy.\n');
        return 0;
      }
      if (status.status === 'stale') {
        removePidFile(dataDir);
        out({ ok: true, stopped: false, stale: true }, `PID file cũ (pid ${status.pid} đã chết) — đã dọn.\n`);
        return 0;
      }
      const pid = status.pid as number;
      try {
        process.kill(pid, 'SIGTERM');
      } catch (err) {
        fail(`Không dừng được headless server (pid ${pid}): ${err instanceof Error ? err.message : String(err)}`);
      }
      const deadline = Date.now() + 5000;
      let alive = true;
      while (Date.now() < deadline) {
        try {
          process.kill(pid, 0);
        } catch {
          alive = false;
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, 200));
      }
      removePidFile(dataDir);
      if (alive) fail(`Headless server (pid ${pid}) không dừng sau 5s — thử kill tay: kill ${pid}.`);
      out({ ok: true, stopped: true, pid }, `Đã dừng headless server (pid ${pid}).\n`);
      return 0;
    }
    case 'status': {
      const port = headlessPort(flags);
      const status = headlessPidStatus(dataDir);
      const health = await probeHeadlessHealth('127.0.0.1', port);
      const result = {
        ok: true,
        pidStatus: status.status,
        pid: status.pid,
        port,
        running: health !== null,
        health,
      };
      out(
        result,
        health
          ? `Headless server đang chạy: http://127.0.0.1:${port} (pid ${health.pid}, uptime ${health.uptimeSeconds}s, version ${health.version})\n`
          : status.status === 'running'
            ? `Headless server có pid ${status.pid} nhưng không trả /health trên port ${port} (có thể chạy port khác — thử --port).\n`
            : 'Headless server không chạy.\n',
      );
      return 0;
    }
    case undefined:
      fail('headless cần subcommand: start | stop | status | logs.');
      break;
    default:
      fail(`Không rõ lệnh headless "${sub}".`);
      break;
  }
  return 0;
}

/**
 * v1.05 (Đội T3): `open-bot models refresh [--provider <id>|--all] [--json]`.
 * Làm mới danh sách model: Ollama local qua /api/tags; provider
 * OpenAI-compatible qua /v1/models khi có key trong env
 * (OPENBOT_<PROVIDER>_API_KEY). Provider không có key thì báo skip,
 * không fail cả lệnh. Không gọi API nào trong test (CLI test dùng
 * provider mock — xem models-refresh test).
 */
const MODELS_REFRESH_COMPATIBLE: readonly string[] = [
  'openai',
  'xai',
  'deepseek',
  'moonshot',
  'qwen',
  'mistral',
  'groq',
  'together',
  'cohere',
  // v1.05: Gemini + Anthropic có endpoint riêng (không phải /v1/models
  // OpenAI-compatible) — xử lý riêng dưới đây khi có key.
  'gemini',
  'anthropic',
];

async function cmdModelsRefresh(flags: CliFlags): Promise<number> {
  const asJson = flags['json'] === true;
  const requested = typeof flags['provider'] === 'string' ? flags['provider'].trim() : '';
  const refreshAll = flags['all'] === true || requested === '';
  const providers = refreshAll ? ['ollama', ...MODELS_REFRESH_COMPATIBLE] : [requested];
  const fetchers: Record<string, ReturnType<typeof createOllamaModelFetcher>> = {
    ollama: createOllamaModelFetcher(),
  };
  const skipped: string[] = [];
  for (const providerId of providers) {
    if (providerId === 'ollama') continue;
    const meta = PROVIDERS.find((p) => p.id === providerId);
    if (!meta) {
      if (!refreshAll) fail(`Provider không rõ "${providerId}".`);
      skipped.push(providerId);
      continue;
    }
    const apiKey = apiKeyFromEnv(providerId);
    if (!apiKey) {
      skipped.push(providerId);
      continue;
    }
    if (providerId === 'gemini') {
      fetchers[providerId] = createGeminiModelFetcher(meta.defaultBaseUrl, apiKey);
    } else if (providerId === 'anthropic') {
      fetchers[providerId] = createAnthropicModelFetcher(apiKey);
    } else {
      fetchers[providerId] = createOpenAiCompatibleModelFetcher(meta.defaultBaseUrl, apiKey);
    }
  }
  const service = new ModelRefreshService({ fetchers, source: 'provider-api' });
  const results = await service.refreshAll(providers.filter((p) => !skipped.includes(p)));
  const output = {
    ok: results.every((r) => r.ok),
    refreshed: results,
    skipped,
  };
  if (asJson) {
    process.stdout.write(`${JSON.stringify(output, null, 2)}\n`);
  } else {
    for (const r of results) {
      if (r.ok) {
        process.stdout.write(`✓ ${r.providerId}: ${r.models?.length ?? 0} model (đã cập nhật lúc ${new Date().toISOString()})\n`);
      } else {
        process.stdout.write(`✗ ${r.providerId}: ${r.error}\n`);
      }
    }
    for (const s of skipped) {
      process.stdout.write(`- ${s}: bỏ qua (chưa có key OPENBOT_${s.toUpperCase().replace(/[^A-Z0-9]/g, '_')}_API_KEY)\n`);
    }
  }
  return output.ok ? 0 : 1;
}

/**
 * v1.01 (Đội T4): `open-bot memory-mcp` — MCP server cho verbatim memory.
 *
 * Mặc định stdio (để MCP client spawn trực tiếp); `--http` chạy
 * Streamable HTTP loopback. Store mở theo workspace (`--workspace`,
 * mặc định cwd) tại `<workspace>/.open-bot/verbatim`. Không cần API
 * key; `--embed` gắn Ollama local cho recall ngữ nghĩa. Mọi log ra
 * stderr — stdout là kênh JSON-RPC của MCP khi chạy stdio.
 */
async function cmdMemoryMcp(flags: CliFlags): Promise<number> {
  const workspaceRaw = flags['workspace'];
  const workspaceDir =
    typeof workspaceRaw === 'string' && workspaceRaw.trim() !== ''
      ? path.resolve(workspaceRaw.trim())
      : process.cwd();
  const backendRaw = flags['backend'];
  const backend =
    backendRaw === 'jsonl' ? 'jsonl' : backendRaw === 'sqlite' ? 'sqlite' : undefined;
  if (backendRaw !== undefined && backend === undefined) {
    fail('--backend chỉ nhận "sqlite" hoặc "jsonl".');
  }
  const readOnly = flags['read-only'] === true;
  const useEmbed = flags['embed'] === true;
  const useHttp = flags['http'] === true;
  const allowWritesHttp = flags['allow-writes'] === true;
  const portRaw = flags['port'];
  let port = 0;
  if (typeof portRaw === 'string') {
    const parsed = Number.parseInt(portRaw, 10);
    if (!Number.isInteger(parsed) || parsed < 0 || parsed > 65535) {
      fail('--port phải là số cổng 0..65535.');
    }
    port = parsed;
  }

  let embedder: OllamaEmbeddings | undefined;
  if (useEmbed) {
    embedder = new OllamaEmbeddings();
    const available = await embedder.isAvailable();
    if (!available) {
      process.stderr.write(
        'open-bot: cảnh báo: Ollama chưa chạy — recall chạy bằng từ khoá (BM25), không có ngữ nghĩa.\n',
      );
      embedder = undefined;
    }
  }

  const opened = openVerbatimStoreForWorkspace(workspaceDir, {
    ...(backend !== undefined ? { backend } : {}),
    ...(embedder !== undefined ? { embedder } : {}),
  });
  const log = (message: string): void => {
    process.stderr.write(`open-bot: ${message}\n`);
  };
  log(
    `verbatim memory MCP: backend=${opened.backendKind} dir=${opened.dir}` +
      (opened.fallbackReason !== undefined ? ` (fallback: ${opened.fallbackReason})` : '') +
      (readOnly ? ' read-only' : '') +
      (useEmbed && embedder !== undefined ? ' embed=ollama' : ''),
  );

  try {
    if (useHttp) {
      const httpServer = await runVerbatimMemoryMcpHttp(opened.store, {
        allowWrites: allowWritesHttp,
        port,
        onLog: log,
      });
      log(`verbatim memory MCP HTTP: ${httpServer.url} (loopback only)`);
      // Giữ process sống tới khi nhận SIGINT/SIGTERM.
      await new Promise<void>((resolve) => {
        const shutdown = (): void => {
          void httpServer.close().then(() => resolve(), () => resolve());
        };
        process.once('SIGINT', shutdown);
        process.once('SIGTERM', shutdown);
      });
    } else {
      await runVerbatimMemoryMcpStdio(opened.store, {
        allowWrites: !readOnly,
        onLog: log,
      });
    }
    return 0;
  } finally {
    await opened.store.close();
  }
}

/**
 * v1.01 (Đội T4): `open-bot memory <search|list|stats|backfill>` — đọc/
 * ghi verbatim memory từ terminal. Chỉ đọc/ghi local, không cần key.
 * `--json` xuất JSON máy đọc được; mặc định in text ngắn gọn.
 */
async function cmdMemory(sub: string | undefined, positional: string[], flags: CliFlags): Promise<number> {
  const workspaceRaw = flags['workspace'];
  const workspaceDir =
    typeof workspaceRaw === 'string' && workspaceRaw.trim() !== ''
      ? path.resolve(workspaceRaw.trim())
      : process.cwd();
  const asJson = flags['json'] === true;
  const limitRaw = flags['limit'];
  let limit = 10;
  if (typeof limitRaw === 'string') {
    const parsed = Number.parseInt(limitRaw, 10);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 1000) {
      fail('--limit phải là số nguyên 1..1000.');
    }
    limit = parsed;
  }
  const wingRaw = flags['wing'];
  const roomRaw = flags['room'];
  const wing = typeof wingRaw === 'string' && wingRaw.trim() !== '' ? wingRaw.trim() : undefined;
  const room = typeof roomRaw === 'string' && roomRaw.trim() !== '' ? roomRaw.trim() : undefined;

  const opened = openVerbatimStoreForWorkspace(workspaceDir);
  try {
    switch (sub) {
      case 'search': {
        const query = positional[0];
        if (query === undefined || query.trim() === '') {
          fail('memory search cần query: open-bot memory search <query>.');
        }
        let embedder: OllamaEmbeddings | undefined;
        if (flags['embed'] === true) {
          embedder = new OllamaEmbeddings();
          if (!(await embedder.isAvailable())) {
            process.stderr.write('open-bot: cảnh báo: Ollama chưa chạy — tìm bằng từ khoá (BM25).\n');
            embedder = undefined;
          }
        }
        const result = await opened.store.search(query.trim(), {
          limit,
          filter: {
            ...(wing !== undefined ? { wing } : {}),
            ...(room !== undefined ? { room } : {}),
          },
          ...(embedder !== undefined ? { embedder } : {}),
        });
        if (asJson) {
          process.stdout.write(
            `${JSON.stringify(
              {
                hits: result.hits.map((h) => ({
                  id: h.record.id,
                  text: h.record.text,
                  wing: h.record.wing,
                  room: h.record.room,
                  tags: h.record.tags,
                  createdAt: h.record.createdAt,
                  score: h.score,
                  keywordScore: h.keywordScore,
                  ...(h.semanticScore !== undefined ? { semanticScore: h.semanticScore } : {}),
                })),
                usedFallback: result.usedFallback,
                ...(result.fallbackReason !== undefined ? { fallbackReason: result.fallbackReason } : {}),
                candidates: result.candidates,
              },
              null,
              2,
            )}\n`,
          );
        } else {
          if (result.hits.length === 0) {
            process.stdout.write('Không tìm thấy memory nào.\n');
          } else {
            for (const hit of result.hits) {
              process.stdout.write(
                `• [${hit.score.toFixed(3)}] ${hit.record.wing}/${hit.record.room} — ${hit.record.text}\n`,
              );
            }
            if (result.usedFallback) {
              process.stdout.write(`(tìm theo từ khoá${result.fallbackReason !== undefined ? `: ${result.fallbackReason}` : ''})\n`);
            }
          }
        }
        return 0;
      }
      case 'list': {
        const { records, total } = await opened.store.list({
          limit,
          filter: {
            ...(wing !== undefined ? { wing } : {}),
            ...(room !== undefined ? { room } : {}),
          },
        });
        if (asJson) {
          process.stdout.write(`${JSON.stringify({ records, total }, null, 2)}\n`);
        } else if (records.length === 0) {
          process.stdout.write('Chưa có memory nguyên văn nào.\n');
        } else {
          for (const record of records) {
            process.stdout.write(`• ${record.wing}/${record.room} [${record.createdAt.slice(0, 10)}] ${record.text}\n`);
          }
          process.stdout.write(`(${records.length}/${total})\n`);
        }
        return 0;
      }
      case 'stats': {
        const stats = await opened.store.stats();
        if (asJson) {
          process.stdout.write(`${JSON.stringify(stats, null, 2)}\n`);
        } else {
          process.stdout.write(
            `verbatim memory (${opened.backendKind}): ${stats.total} record, ${stats.embedded} đã embed, ` +
              `${stats.wings} wing, ${stats.rooms} room\n`,
          );
        }
        return 0;
      }
      case 'backfill': {
        const embedder = new OllamaEmbeddings();
        if (!(await embedder.isAvailable())) {
          fail('backfill cần Ollama đang chạy (model nomic-embed-text).');
        }
        const result = await opened.store.backfillEmbeddings(embedder);
        if (asJson) {
          process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
        } else {
          process.stdout.write(
            `backfill: đã embed ${result.embedded} record, bỏ qua ${result.skipped} (đã có vector), lỗi ${result.failed} (model ${result.model}).\n`,
          );
        }
        return 0;
      }
      case 'wakeup': {
        const queryRaw = flags['query'];
        const query = typeof queryRaw === 'string' && queryRaw.trim() !== '' ? queryRaw.trim() : undefined;
        const wake = await buildVerbatimWakeUp(opened.store, {
          ...(wing !== undefined ? { wing } : {}),
          ...(query !== undefined ? { query } : {}),
        });
        if (asJson) {
          process.stdout.write(`${JSON.stringify(wake, null, 2)}\n`);
        } else if (wake.text === '') {
          process.stdout.write('Chưa có memory nguyên văn nào để wake-up.\n');
        } else {
          process.stdout.write(`${wake.text}\n`);
        }
        return 0;
      }
      case 'prune': {
        const daysRaw = flags['older-than-days'];
        const days = typeof daysRaw === 'string' ? Number.parseInt(daysRaw, 10) : NaN;
        if (!Number.isInteger(days) || days < 1) {
          fail('memory prune cần --older-than-days N (số ngày, ≥ 1).');
        }
        const keepRaw = flags['keep-tag'];
        const keepTags: string[] =
          keepRaw === undefined
            ? []
            : Array.isArray(keepRaw)
              ? keepRaw.filter((v): v is string => typeof v === 'string')
              : typeof keepRaw === 'string'
                ? [keepRaw]
                : [];
        const deleted = await opened.store.prune({ olderThanDays: days, keepTags });
        if (asJson) {
          process.stdout.write(`${JSON.stringify({ deleted, olderThanDays: days, keepTags }, null, 2)}\n`);
        } else {
          process.stdout.write(`prune: đã xoá ${deleted} record cũ hơn ${days} ngày.\n`);
        }
        return 0;
      }
      case undefined:
        fail('memory cần subcommand: search | list | stats | backfill.');
        break;
      default:
        fail(`Không rõ lệnh memory "${sub}".`);
        break;
    }
    return 0;
  } finally {
    await opened.store.close();
  }
}

/**
 * Lệnh `memory-v6` (v1.05, Đội T1) — quản lý kho memory v6 từ terminal.
 * Chỉ đọc/ghi local, không cần key. Semantic search mặc định dùng
 * TF-IDF local; `--embed` thì dùng Ollama khi chạy (không chạy thì
 * cảnh báo và fallback về TF-IDF, không fail).
 *
 *   open-bot memory-v6 append <text> [--kind K] [--key KEY]
 *     [--scope run|agent|user|app] [--user U] [--agent A] [--run R]
 *     [--app APP] [--json]
 *   open-bot memory-v6 search <query> [--limit N] [--user U]
 *     [--agent A] [--run R] [--app APP] [--embed] [--json]
 *   open-bot memory-v6 recall <key> [--user U] [--agent A] [--run R]
 *     [--app APP] [--json]
 *   open-bot memory-v6 forget <id> --reason "..." [--json]
 *   open-bot memory-v6 stats [--json]
 *   open-bot memory-v6 sleep [--max-records N] [--json]
 *   open-bot memory-v6 export [--out FILE] [--md]
 *   open-bot memory-v6 import <file.json> [--json]
 *   open-bot memory-v6 history <id> [--json]
 *
 * `--json` xuất JSON máy đọc được; mặc định in text ngắn gọn.
 * Ghi (append/forget/sleep/import) hỏi xác nhận? KHÔNG — CLI là
 * công cụ của user trên máy mình, user gõ lệnh là đã quyết; forget
 * vẫn cần --reason để audit (add-only: bản ghi không mất, chỉ retire).
 */
async function cmdMemoryV6(sub: string | undefined, positional: string[], flags: CliFlags): Promise<number> {
  const workspaceRaw = flags['workspace'];
  const workspaceDir =
    typeof workspaceRaw === 'string' && workspaceRaw.trim() !== ''
      ? path.resolve(workspaceRaw.trim())
      : process.cwd();
  const asJson = flags['json'] === true;
  const store = V6RecordStore.fromWorkspace(workspaceDir);
  const flagStr = (name: string): string | undefined => {
    const value = flags[name];
    return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined;
  };
  const flagInt = (name: string, def: number, min: number, max: number): number => {
    const raw = flags[name];
    if (typeof raw !== 'string') return def;
    const parsed = Number.parseInt(raw, 10);
    if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
      fail(`--${name} phải là số nguyên ${min}..${max}.`);
    }
    return parsed;
  };
  const scopeQuery = () => ({
    ...(flagStr('user') ? { userId: flagStr('user') as string } : {}),
    ...(flagStr('agent') ? { agentId: flagStr('agent') as string } : {}),
    ...(flagStr('run') ? { runId: flagStr('run') as string } : {}),
    ...(flagStr('app') ? { appId: flagStr('app') as string } : {}),
  });
  const scopeLevels = ['run', 'agent', 'user', 'app'] as const;
  const recordKinds = ['fact', 'preference', 'summary', 'episode', 'note'] as const;

  switch (sub) {
    case 'append': {
      const text = positional[0];
      if (text === undefined || text.trim() === '') {
        fail('memory-v6 append cần text: open-bot memory-v6 append <text>.');
      }
      const kindRaw = flagStr('kind') ?? 'fact';
      if (!(recordKinds as readonly string[]).includes(kindRaw)) {
        fail(`--kind phải là một trong ${recordKinds.join(', ')}, got "${kindRaw}".`);
      }
      const levelRaw = flagStr('scope') ?? 'agent';
      if (!(scopeLevels as readonly string[]).includes(levelRaw)) {
        fail(`--scope phải là một trong ${scopeLevels.join(', ')}, got "${levelRaw}".`);
      }
      const userId = flagStr('user') ?? '';
      const agentId = flagStr('agent') ?? '';
      const runId = flagStr('run') ?? '';
      const appId = flagStr('app') ?? '';
      const scope =
        levelRaw === 'run'
          ? { userId, agentId, runId, appId }
          : levelRaw === 'agent'
            ? { userId, agentId, runId: '', appId }
            : levelRaw === 'user'
              ? { userId, agentId: '', runId: '', appId }
              : { userId: '', agentId: '', runId: '', appId };
      const view = store.append({
        kind: kindRaw as (typeof recordKinds)[number],
        ...(flagStr('key') ? { key: flagStr('key') as string } : {}),
        text: text.trim(),
        scope,
        source: { type: 'tool', ref: 'cli:memory-v6-append', sourceText: text.trim() },
      });
      if (asJson) {
        process.stdout.write(`${JSON.stringify(view, null, 2)}\n`);
      } else {
        process.stdout.write(
          `Đã ghi memory v6: ${view.id} (v${view.version}, scope ${levelRaw}, ${view.status}).\n`,
        );
      }
      return 0;
    }
    case 'search': {
      const query = positional[0];
      if (query === undefined || query.trim() === '') {
        fail('memory-v6 search cần query: open-bot memory-v6 search <query>.');
      }
      const limit = flagInt('limit', 10, 1, 50);
      let embedder: OllamaEmbeddings | undefined;
      if (flags['embed'] === true) {
        embedder = new OllamaEmbeddings();
        if (!(await embedder.isAvailable())) {
          process.stderr.write('open-bot: cảnh báo: Ollama chưa chạy — tìm bằng TF-IDF local.\n');
          embedder = undefined;
        }
      }
      const hits = await fusedRetrieveV6(store, query.trim(), {
        scope: scopeQuery(),
        topK: limit,
        ...(embedder !== undefined ? { embedder } : {}),
      });
      if (asJson) {
        process.stdout.write(
          `${JSON.stringify(
            hits.map((h) => ({
              id: h.record.id,
              text: h.record.text,
              kind: h.record.kind,
              scopeLevel: h.scopeLevel,
              bucket: h.temporal.bucket,
              score: h.breakdown.final,
              breakdown: h.breakdown,
            })),
            null,
            2,
          )}\n`,
        );
      } else if (hits.length === 0) {
        process.stdout.write('Không tìm thấy memory v6 nào.\n');
      } else {
        for (const hit of hits) {
          process.stdout.write(
            `• [${hit.breakdown.final.toFixed(3)}] ${hit.scopeLevel}/${hit.temporal.bucket} — ${hit.record.text}\n`,
          );
        }
      }
      return 0;
    }
    case 'recall': {
      const key = positional[0];
      if (key === undefined || key.trim() === '') {
        fail('memory-v6 recall cần key: open-bot memory-v6 recall <key>.');
      }
      const winner = getScopedMemory(store, scopeQuery(), key.trim());
      if (!winner) {
        if (asJson) {
          process.stdout.write(`${JSON.stringify({ key: key.trim(), found: false }, null, 2)}\n`);
        } else {
          process.stdout.write(`Không có memory v6 nào cho key "${key.trim()}".\n`);
        }
        return 0;
      }
      if (asJson) {
        process.stdout.write(`${JSON.stringify(winner, null, 2)}\n`);
      } else {
        process.stdout.write(`${winner.text}\n(scope ${winner.scope.agentId !== '' ? 'agent' : winner.scope.userId !== '' ? 'user' : 'app'}, v${winner.version})\n`);
      }
      return 0;
    }
    case 'forget': {
      const id = positional[0];
      if (id === undefined || id.trim() === '') {
        fail('memory-v6 forget cần id: open-bot memory-v6 forget <id> --reason "...".');
      }
      const reason = flagStr('reason');
      if (!reason) {
        fail('memory-v6 forget cần --reason "..." (để audit — bản ghi không mất, chỉ retire).');
      }
      const event = retireRecord(store, id.trim(), 'cli:memory-v6-forget', reason);
      if (asJson) {
        process.stdout.write(
          `${JSON.stringify({ id: id.trim(), status: 'retired', eventSeq: event.seq }, null, 2)}\n`,
        );
      } else {
        process.stdout.write(`Đã retire memory v6 ${id.trim()} (lịch sử vẫn còn).\n`);
      }
      return 0;
    }
    case 'stats': {
      const stats = store.stats();
      if (asJson) {
        process.stdout.write(`${JSON.stringify(stats, null, 2)}\n`);
      } else {
        process.stdout.write(statsMarkdown(store, stats));
        process.stdout.write('\n');
      }
      return 0;
    }
    case 'sleep': {
      const maxRecords = flagInt('max-records', 500, 1, 100000);
      const report = runConsolidationV6(store, {
        config: { maxRecordsPerRun: maxRecords },
        actor: 'cli:memory-v6-sleep',
      });
      if (asJson) {
        process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
      } else {
        process.stdout.write(
          `Sleep v6: xem ${report.examined} bản, dedupe chính xác ${report.dedupedExact}, ` +
            `near-dup ${report.dedupedNear}, tóm tắt ${report.summarizedClusters} cụm, ` +
            `quarantine ${report.quarantined} (${report.durationMs}ms${report.stoppedByBudget ? ', dừng sớm vì hết ngân sách' : ''}).\n`,
        );
      }
      return 0;
    }
    case 'export': {
      const outRaw = flagStr('out');
      if (flags['md'] === true) {
        const md = exportV6Markdown(store);
        if (outRaw) {
          fs.writeFileSync(path.resolve(outRaw), md, 'utf8');
          process.stdout.write(`Đã export Markdown memory v6 ra ${path.resolve(outRaw)}.\n`);
        } else {
          process.stdout.write(`${md}\n`);
        }
        return 0;
      }
      const data = exportV6Store(store);
      if (outRaw) {
        fs.writeFileSync(path.resolve(outRaw), JSON.stringify(data, null, 2), 'utf8');
        process.stdout.write(`Đã export memory v6 ra ${path.resolve(outRaw)} (${data.recordCount} bản ghi, ${data.eventCount} event).\n`);
      } else {
        process.stdout.write(`${JSON.stringify(data, null, 2)}\n`);
      }
      return 0;
    }
    case 'import': {
      const fileRaw = positional[0];
      if (fileRaw === undefined || fileRaw.trim() === '') {
        fail('memory-v6 import cần file: open-bot memory-v6 import <file.json>.');
      }
      const raw = fs.readFileSync(path.resolve(fileRaw.trim()), 'utf8');
      const data = parseV6ExportFile(raw);
      const report = importV6Store(store, data);
      if (asJson) {
        process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
      } else {
        process.stdout.write(
          `Import memory v6: đọc ${report.readRecords} bản ghi, import ${report.importedRecords}, ` +
            `trùng ${report.skippedDuplicateRecords}, không hợp lệ ${report.skippedInvalidRecords}; ` +
            `event import ${report.importedEvents}, bỏ qua ${report.skippedOrphanEvents}.\n`,
        );
        if (report.errors.length > 0) {
          process.stdout.write(`Lỗi: ${report.errors.slice(0, 5).join('; ')}\n`);
        }
      }
      return 0;
    }
    case 'history': {
      const id = positional[0];
      if (id === undefined || id.trim() === '') {
        fail('memory-v6 history cần id: open-bot memory-v6 history <id>.');
      }
      const steps = recordTimeline(store, id.trim());
      if (steps.length === 0) {
        fail(`Không tìm thấy bản ghi memory v6: ${id.trim()}.`);
      }
      if (asJson) {
        process.stdout.write(`${JSON.stringify({ id: id.trim(), steps }, null, 2)}\n`);
      } else {
        for (const step of steps) {
          process.stdout.write(`• [${step.at.slice(0, 19)}] ${step.kind} — ${step.label}\n`);
        }
      }
      return 0;
    }
    case undefined:
      fail('memory-v6 cần subcommand: append | search | recall | forget | stats | sleep | export | import | history.');
      break;
    default:
      fail(`Không rõ lệnh memory-v6 "${sub}".`);
      break;
  }
  return 0;
}

/**
 * Lệnh `eval harbor ...` (v1.11, Đội T2) — Harbor eval từ terminal.
 *
 * Các lệnh con (xem HELP): list / validate / run / suite / export /
 * profiles / profile / report. Mọi lần chạy đều trong BotBoxManager
 * (loopback-only, bwrap/unshare khi có); agent chạy bằng executor
 * scripted theo file JSON (--agent-files) hoặc no-op khi không
 * truyền — CLI không gọi model trực tiếp, nên `eval harbor run`
 * không cần API key. Exit 0 khi reward = 1 (run/suite), exit 1 khi
 * reward < 1 để CI/script dùng được.
 */
async function cmdEvalHarbor(
  action: string | undefined,
  rest: string[],
  flags: CliFlags,
  dataDir: string,
): Promise<number> {
  const asJson = flags['json'] === true;
  const out = (obj: unknown, text: string): void => {
    process.stdout.write(asJson ? `${JSON.stringify(obj, null, 2)}\n` : text);
  };
  const tasksDir = defaultHarborTasksDir(dataDir);
  const rolloutsPath = path.join(dataDir, 'eval-harbor', 'rollouts.jsonl');
  const loadAvailableTasks = (): ReturnType<typeof loadHarborTasksFromDir> & { tasks: ReturnType<typeof builtinHarborTasks> } => {
    materializeBuiltinHarborTasks(tasksDir);
    const loaded = loadHarborTasksFromDir(tasksDir);
    const byId = new Map(builtinHarborTasks().map((t) => [t.meta.id, t]));
    for (const task of loaded.tasks) byId.set(task.meta.id, task);
    return { tasks: [...byId.values()].sort((a, b) => a.meta.id.localeCompare(b.meta.id)), skipped: loaded.skipped };
  };
  const readJsonFile = (filePath: string, what: string): Record<string, unknown> => {
    try {
      return JSON.parse(fs.readFileSync(filePath, 'utf-8')) as Record<string, unknown>;
    } catch (err) {
      fail(`Không đọc được ${what} "${filePath}": ${(err as Error).message}`);
    }
  };
  const readAgentFiles = (filePath: string): Record<string, string> => {
    const parsed = readJsonFile(filePath, 'agent files');
    const files: Record<string, string> = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (typeof value !== 'string') fail(`agent-files "${filePath}": giá trị của "${key}" phải là chuỗi.`);
      files[key] = value;
    }
    return files;
  };
  const resolveProfile = (profileId: string): ReturnType<AgentProfileStore['get']> => {
    if (profileId === '') return undefined;
    const store = new AgentProfileStore(dataDir);
    const profile = store.get(profileId);
    if (!profile) fail(`Không có Agent Profile "${profileId}". Xem bằng: open-bot eval harbor profiles.`);
    return profile;
  };

  switch (action) {
    case 'list': {
      const { tasks, skipped } = loadAvailableTasks();
      out(
        { tasks: tasks.map((t) => ({ id: t.meta.id, name: t.meta.name, kind: t.meta.kind, description: t.meta.description, tests: Object.keys(t.meta.testWeights).sort(), totalWeight: Object.values(t.meta.testWeights).reduce((a, b) => a + b, 0), timeoutMs: t.meta.timeoutMs })), skippedDirs: skipped.length },
        tasks.length === 0
          ? 'Chưa có task Harbor nào.\n'
          : `${tasks.map((t) => `${t.meta.id}  [${t.meta.kind}] ${t.meta.name} — ${t.meta.description} (tests: ${Object.keys(t.meta.testWeights).sort().join(', ')})`).join('\n')}\n`,
      );
      return 0;
    }
    case 'validate': {
      const target = rest[0] ?? '';
      if (target === '') fail('eval harbor validate cần <taskId|dir>: open-bot eval harbor validate sum-csv.');
      if (fs.existsSync(target) && fs.statSync(target).isDirectory()) {
        try {
          const task = loadHarborTaskFromDir(target);
          out({ taskId: task.meta.id, valid: true, issues: [] }, `Task "${task.meta.id}" hợp lệ.\n`);
          return 0;
        } catch (err) {
          const issues = (err as { issues?: { field: string; message: string }[] }).issues ?? [{ field: 'task', message: (err as Error).message }];
          out({ valid: false, issues }, `Task không hợp lệ:\n${issues.map((i) => `  - ${i.field}: ${i.message}`).join('\n')}\n`);
          return 1;
        }
      }
      const { tasks } = loadAvailableTasks();
      const found = tasks.find((t) => t.meta.id === target);
      if (!found) fail(`Không có task Harbor "${target}". Xem bằng: open-bot eval harbor list.`);
      const result = validateHarborTask(found);
      out(
        { taskId: found.meta.id, valid: result.valid, issues: result.issues },
        result.valid
          ? `Task "${found.meta.id}" hợp lệ.\n`
          : `Task "${found.meta.id}" không hợp lệ:\n${result.issues.map((i) => `  - ${i.field}: ${i.message}`).join('\n')}\n`,
      );
      return result.valid ? 0 : 1;
    }
    case 'run': {
      const taskId = rest[0] ?? '';
      if (taskId === '') fail('eval harbor run cần <taskId>: open-bot eval harbor run sum-csv.');
      const { tasks } = loadAvailableTasks();
      const task = tasks.find((t) => t.meta.id === taskId);
      if (!task) fail(`Không có task Harbor "${taskId}". Xem bằng: open-bot eval harbor list.`);
      const profileId = typeof flags['profile'] === 'string' ? flags['profile'] : '';
      const profile = resolveProfile(profileId);
      const agentFilesFlag = typeof flags['agent-files'] === 'string' ? flags['agent-files'] : '';
      const executor = agentFilesFlag !== '' ? scriptedHarborExecutor(readAgentFiles(agentFilesFlag)) : noopHarborExecutor;
      const runner = new HarborRunner({ baseDir: path.join(dataDir, 'eval-harbor'), executor });
      const result = await runner.runTask(task, {
        ...(profileId !== '' ? { profileId } : {}),
        ...(profile ? { systemPrompt: profile.systemPrompt } : {}),
        ...(profile ? { model: resolveProfileModel(profile) } : {}),
      });
      const reportPath = saveHarborRunResult(dataDir, result);
      writeRolloutJsonl(rolloutsPath, [result.rollout], 'append');
      out(
        { executor: agentFilesFlag !== '' ? 'scripted' : 'noop', reportPath, rolloutsPath, taskId: result.taskId, passed: result.passed, reward: result.reward, tests: result.testRun.perTest, durationMs: result.durationMs, usage: result.usage, isolation: result.isolation, error: result.error },
        `${formatHarborRunSummary(result)}\nReport saved to: ${reportPath}\nRollout appended to: ${rolloutsPath}\n`,
      );
      return result.passed ? 0 : 1;
    }
    case 'suite': {
      const tasksFlag = typeof flags['tasks'] === 'string' ? flags['tasks'] : '';
      const requested = tasksFlag === '' ? [] : tasksFlag.split(',').map((s) => s.trim()).filter((s) => s !== '');
      const { tasks } = loadAvailableTasks();
      const selected = requested.length === 0 ? tasks : tasks.filter((t) => requested.includes(t.meta.id));
      if (selected.length === 0) fail('Không có task nào được chọn. Xem bằng: open-bot eval harbor list.');
      const missing = requested.filter((id) => !tasks.some((t) => t.meta.id === id));
      if (missing.length > 0) fail(`Không có task Harbor: ${missing.join(', ')}.`);
      const profileId = typeof flags['profile'] === 'string' ? flags['profile'] : '';
      const profile = resolveProfile(profileId);
      const byTaskFlag = typeof flags['agent-files-by-task'] === 'string' ? flags['agent-files-by-task'] : '';
      const byTaskFiles: Record<string, Record<string, string>> = {};
      if (byTaskFlag !== '') {
        const parsed = readJsonFile(byTaskFlag, 'agent files by task');
        for (const [taskId, files] of Object.entries(parsed)) {
          if (!files || typeof files !== 'object' || Array.isArray(files)) {
            fail(`agent-files-by-task "${byTaskFlag}": giá trị của "${taskId}" phải là object {đường dẫn: nội dung}.`);
          }
          const mapped: Record<string, string> = {};
          for (const [key, value] of Object.entries(files as Record<string, unknown>)) {
            if (typeof value !== 'string') fail(`agent-files-by-task "${byTaskFlag}": giá trị của "${taskId}.${key}" phải là chuỗi.`);
            mapped[key] = value;
          }
          byTaskFiles[taskId] = mapped;
        }
      }
      const runner = new HarborRunner({
        baseDir: path.join(dataDir, 'eval-harbor'),
        executor: async (ctx) => {
          const files = byTaskFiles[ctx.task.meta.id];
          if (files) return scriptedHarborExecutor(files)(ctx);
          return noopHarborExecutor();
        },
      });
      const suite = await runner.runSuite(selected, {
        ...(profileId !== '' ? { profileId } : {}),
        ...(profile ? { systemPrompt: profile.systemPrompt } : {}),
        ...(profile ? { model: resolveProfileModel(profile) } : {}),
      });
      const suitePath = saveHarborSuiteResult(dataDir, suite);
      writeRolloutJsonl(rolloutsPath, suite.results.map((r) => r.rollout), 'append');
      const aggregate = aggregateHarborResults(suite.results);
      out(
        { suitePath, rolloutsPath, passed: suite.passed, failed: suite.failed, passRate: suite.passRate, meanReward: suite.meanReward, durationMs: suite.durationMs, totalTokens: suite.totalPromptTokens + suite.totalCompletionTokens, results: suite.results.map((r) => ({ taskId: r.taskId, passed: r.passed, reward: r.reward })) },
        `${formatHarborSuiteSummary(suite)}\n${renderHarborReportMarkdown(aggregate)}Suite report saved to: ${suitePath}\n`,
      );
      return suite.passed === suite.results.length ? 0 : 1;
    }
    case 'export': {
      const format = typeof flags['format'] === 'string' ? flags['format'] : 'rollout';
      if (format !== 'rollout' && format !== 'sft') fail('eval harbor export cần --format rollout|sft.');
      if (!fs.existsSync(rolloutsPath)) {
        out({ rolloutsPath, rollouts: 0 }, 'Chưa có rollout nào — chạy task hoặc suite trước.\n');
        return 0;
      }
      const content = fs.readFileSync(rolloutsPath, 'utf-8');
      const validation = validateRolloutJsonl(content);
      const records = readRolloutJsonl(rolloutsPath);
      const stats = summarizeRollouts(records);
      let sftPath: string | null = null;
      let sftLines = 0;
      if (format === 'sft') {
        const lines: string[] = [];
        for (const record of records) lines.push(...rolloutToSftJsonl(record));
        sftPath = path.join(dataDir, 'eval-harbor', 'rollouts-sft.jsonl');
        fs.mkdirSync(path.dirname(sftPath), { recursive: true });
        fs.writeFileSync(sftPath, lines.length > 0 ? `${lines.join('\n')}\n` : '', 'utf-8');
        sftLines = lines.length;
      }
      out(
        { rolloutsPath, valid: validation.valid, issues: validation.issues.slice(0, 20), stats, ...(sftPath ? { sftPath, sftLines } : {}) },
        validation.valid
          ? `Rollouts: ${stats.rollouts} (pass rate ${(stats.passRate * 100).toFixed(1)}%, mean reward ${stats.meanReward.toFixed(3)}, ${stats.totalTokens} tokens).${sftPath ? `\nSFT export: ${sftLines} lines -> ${sftPath}` : ''}\n`
          : `Rollout JSONL có ${validation.issues.length} lỗi (dòng đầu: ${validation.issues[0]?.line ?? '?'} — ${validation.issues[0]?.message ?? ''}).\n`,
      );
      return validation.valid ? 0 : 1;
    }
    case 'profiles': {
      const store = new AgentProfileStore(dataDir);
      const profiles = store.list();
      out(
        { profiles: profiles.map((p) => ({ id: p.id, label: p.label, kind: p.kind, provider: p.provider, model: p.model, tools: p.tools, denyTools: p.denyTools, turnBudget: p.turnBudget, enabled: p.enabled, builtin: p.builtin })) },
        profiles.length === 0
          ? 'Chưa có Agent Profile nào.\n'
          : `${profiles.map((p) => `${p.id}  [${p.kind}] ${p.label} — ${p.provider}/${p.model === '' ? '(registry default)' : p.model} ${p.enabled ? '(enabled)' : '(disabled)'}`).join('\n')}\n`,
      );
      return 0;
    }
    case 'profile': {
      const kind = rest[0] ?? '';
      if (kind === '' || !isAgentProfileKind(kind)) {
        fail('eval harbor profile cần <kind>: coding | research | writing | review | general | data.');
      }
      const store = new AgentProfileStore(dataDir);
      const profile = store.profileForKind(kind);
      if (!profile) fail('Không còn Agent Profile nào đang bật (tất cả đều bị tắt).');
      const resolved = resolveProfileModel(profile);
      out(
        { profileId: profile.id, label: profile.label, kind: profile.kind, provider: resolved.provider, model: resolved.model, modelResolved: resolved.model !== '', turnBudget: profile.turnBudget, tools: profile.tools, denyTools: profile.denyTools, systemPrompt: profile.systemPrompt },
        `Profile cho "${kind}": ${profile.label} (${profile.id}) — ${resolved.provider}/${resolved.model === '' ? '(registry default)' : resolved.model}\n`,
      );
      return 0;
    }
    case 'report': {
      const reportsDir = path.join(dataDir, 'eval-harbor-reports');
      const files = fs.existsSync(reportsDir)
        ? fs.readdirSync(reportsDir).filter((f) => f.endsWith('.json')).map((f) => path.join(reportsDir, f)).sort().reverse()
        : [];
      const runs: HarborRunResult[] = [];
      for (const file of files) {
        try {
          const parsed = JSON.parse(fs.readFileSync(file, 'utf-8')) as HarborRunResult & { results?: HarborRunResult[] };
          if (parsed && typeof parsed === 'object' && parsed.rolloutId) runs.push(parsed);
          else if (parsed && Array.isArray(parsed.results)) {
            for (const item of parsed.results) if (item && typeof item === 'object' && item.rolloutId) runs.push(item);
          }
        } catch {
          // File báo cáo hỏng — bỏ qua.
        }
      }
      if (runs.length === 0) {
        out({ reportsDir, runs: 0 }, 'Chưa có lần chạy Harbor nào được lưu — chạy task hoặc suite trước.\n');
        return 0;
      }
      const aggregate = aggregateHarborResults(runs);
      out(
        { reportsDir, ...aggregate, runs: runs.length },
        `${renderHarborReportMarkdown(aggregate)}\n`,
      );
      return 0;
    }
    default:
      fail('eval harbor cần lệnh con: list | validate | run | suite | export | profiles | profile | report (vd: open-bot eval harbor list).');
  }
}

/**
 * Lệnh `eval v4 ...` (v1.44, Đội T2) — Eval Harness v4 từ terminal.
 *
 * Chuyển CliFlags thành argv cho core parser (bỏ cờ global
 * --data-dir), rồi gọi `executeEvalHarnessV4Command` trong core:
 * run / list / history / regressions / dashboard / config / pin /
 * unpin. CLI không gọi model trực tiếp — agent chạy bằng executor
 * scripted (--agent-files / --agent-files-by-task) hoặc no-op,
 * nên `eval v4` không cần API key. Exit code theo gate của core
 * (0 pass/warn, 1 block, 2 lỗi tham số/config).
 */
async function cmdEvalV4(
  positional: string[],
  flags: CliFlags,
  dataDir: string,
): Promise<number> {
  const argv: string[] = [...positional];
  for (const [key, value] of Object.entries(flags)) {
    if (key === 'data-dir') continue;
    if (value === true) argv.push(`--${key}`);
    else if (typeof value === 'string') argv.push(`--${key}`, value);
    else if (Array.isArray(value)) {
      for (const v of value) argv.push(`--${key}`, v);
    }
  }
  const parsed = parseEvalHarnessV4CliArgs(argv);
  let result: Awaited<ReturnType<typeof executeEvalHarnessV4Command>>;
  try {
    result = await executeEvalHarnessV4Command(parsed, {
      baseDir: dataDir,
      cwd: process.cwd(),
    });
  } catch (err) {
    fail(`eval v4 lỗi: ${(err as Error).message}`);
  }
  if (flags['json'] === true && result.json !== undefined) {
    process.stdout.write(`${JSON.stringify(result.json, null, 2)}\n`);
  } else {
    process.stdout.write(result.stdout);
  }
  return result.exitCode;
}

/**
 * Lệnh `eval-harness ...` (v1.34, Đội T4) — Eval Harness v2 từ terminal.
 *
 * Các lệnh con (xem HELP): list / validate / run / suite / baseline /
 * gate. Mọi lần chạy đều trong sandbox (bwrap khi có, fallback local
 * có cảnh báo); agent chạy bằng executor scripted theo file JSON
 * (--agent-files / --agent-files-by-task) hoặc no-op khi không truyền
 * — CLI không gọi model trực tiếp, nên `eval-harness` không cần API
 * key. Exit 0 khi trial pass rate = 1 (run/suite) hoặc gate PASS,
 * exit 1 khi có trial fail / gate FAIL (để CI/script dùng được).
 */
async function cmdEvalHarnessV2(
  action: string | undefined,
  rest: string[],
  flags: CliFlags,
  dataDir: string,
): Promise<number> {
  const asJson = flags['json'] === true;
  const out = (obj: unknown, text: string): void => {
    process.stdout.write(asJson ? `${JSON.stringify(obj, null, 2)}\n` : text);
  };
  const tasksDir = defaultEvalHarnessV2TasksDir(dataDir);
  const loadAvailableTasks = (): {
    tasks: EvalHarnessV2Task[];
    skipped: Array<{ dir: string; reason: string }>;
  } => {
    materializeBuiltinEvalHarnessV2Tasks(tasksDir);
    const loaded = loadEvalHarnessV2TasksFromDir(tasksDir);
    const byId = new Map(builtinEvalHarnessV2Tasks().map((t) => [t.id, t]));
    for (const task of loaded.tasks) byId.set(task.id, task);
    return {
      tasks: [...byId.values()].sort((a, b) => a.id.localeCompare(b.id)),
      skipped: loaded.skipped,
    };
  };
  const readJsonFile = (filePath: string, what: string): Record<string, unknown> => {
    try {
      return JSON.parse(fs.readFileSync(filePath, 'utf-8')) as Record<string, unknown>;
    } catch (err) {
      fail(`Không đọc được ${what} "${filePath}": ${(err as Error).message}`);
    }
  };
  /** Đọc plan scripted: {taskId: {files, commands?, steps?, inputTokens?, outputTokens?}}. */
  const readAgentPlan = (filePath: string): Record<string, EvalHarnessV2AgentResult> => {
    const parsed = readJsonFile(filePath, 'agent plan');
    const plan: Record<string, EvalHarnessV2AgentResult> = {};
    for (const [taskId, entry] of Object.entries(parsed)) {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
        fail(`agent plan "${filePath}": giá trị của "${taskId}" phải là object {files, commands?, steps?, ...}.`);
      }
      const rec = entry as Record<string, unknown>;
      const files = rec['files'];
      if (!files || typeof files !== 'object' || Array.isArray(files)) {
        fail(`agent plan "${filePath}": "${taskId}.files" phải là object {đường dẫn: nội dung}.`);
      }
      const mapped: Record<string, string> = {};
      for (const [key, value] of Object.entries(files as Record<string, unknown>)) {
        if (typeof value !== 'string') {
          fail(`agent plan "${filePath}": giá trị của "${taskId}.files.${key}" phải là chuỗi.`);
        }
        mapped[key] = value;
      }
      const commands = rec['commands'];
      if (commands !== undefined && (!Array.isArray(commands) || commands.some((c) => typeof c !== 'string'))) {
        fail(`agent plan "${filePath}": "${taskId}.commands" phải là mảng chuỗi.`);
      }
      plan[taskId] = {
        files: mapped,
        commands: (commands as string[] | undefined) ?? [],
        steps: typeof rec['steps'] === 'number' ? rec['steps'] : 0,
        inputTokens: typeof rec['inputTokens'] === 'number' ? rec['inputTokens'] : 0,
        outputTokens: typeof rec['outputTokens'] === 'number' ? rec['outputTokens'] : 0,
      };
    }
    return plan;
  };
  const flagNumber = (name: string, defaultValue: number): number => {
    const raw = flags[name];
    if (raw === undefined || raw === true) return defaultValue;
    const n = Number(raw);
    if (!Number.isFinite(n) || n <= 0) {
      fail(`--${name} phải là số > 0 (nhận "${String(raw)}").`);
    }
    return Math.floor(n);
  };
  const resolveExecutor = (): {
    executor: EvalHarnessV2Executor;
    agentLabel: string;
    plan: Record<string, EvalHarnessV2AgentResult>;
  } => {
    const byTaskFlag = typeof flags['agent-files-by-task'] === 'string' ? flags['agent-files-by-task'] : '';
    const filesFlag = typeof flags['agent-files'] === 'string' ? flags['agent-files'] : '';
    const plan: Record<string, EvalHarnessV2AgentResult> = {};
    if (byTaskFlag !== '') Object.assign(plan, readAgentPlan(byTaskFlag));
    if (filesFlag !== '') {
      // --agent-files: {đường dẫn: nội dung} cho task đang chạy (run 1 task).
      const parsed = readJsonFile(filesFlag, 'agent files');
      const files: Record<string, string> = {};
      for (const [key, value] of Object.entries(parsed)) {
        if (typeof value !== 'string') {
          fail(`agent-files "${filesFlag}": giá trị của "${key}" phải là chuỗi.`);
        }
        files[key] = value;
      }
      const target = rest[0] ?? '';
      if (target !== '') {
        plan[target] = { files, commands: [], steps: 0, inputTokens: 0, outputTokens: 0 };
      }
    }
    if (Object.keys(plan).length > 0) {
      return { executor: scriptedEvalHarnessV2Executor(plan), agentLabel: 'scripted', plan };
    }
    return { executor: noopEvalHarnessV2Executor, agentLabel: 'noop', plan };
  };
  const runSuiteAndReport = async (
    selected: EvalHarnessV2Task[],
    suiteId: string,
  ): Promise<EvalHarnessV2SuiteResult> => {
    const { executor, agentLabel } = resolveExecutor();
    const trials = flagNumber('trials', 0);
    const suite: EvalHarnessV2Suite = {
      id: suiteId,
      name: 'Eval Harness v2 suite',
      description: '',
      tasks: selected,
    };
    return runEvalHarnessV2Suite(suite, executor, {
      ...(trials === 0 ? {} : { trials }),
      concurrency: flagNumber('concurrency', 4),
      agentLabel,
      // Không lưu report ở đây — lệnh con tự lưu khi cần (suite lưu
      // report, baseline lưu baseline) để tránh ghi trùng file.
      saveReport: false,
    });
  };

  switch (action) {
    case 'list': {
      const { tasks, skipped } = loadAvailableTasks();
      out(
        {
          tasks: tasks.map((t) => ({
            id: t.id,
            name: t.name,
            kind: t.kind,
            difficulty: t.difficulty,
            description: t.description,
            tests: t.tests.map((x) => x.id),
            hasOracle:
              Object.keys(t.oracle.files ?? {}).length > 0 ||
              (t.oracle.commands ?? []).length > 0,
            timeoutMs: t.timeoutMs,
          })),
          skippedDirs: skipped.length,
        },
        tasks.length === 0
          ? 'Chưa có task Eval Harness v2 nào.\n'
          : `${tasks
              .map(
                (t) =>
                  `${t.id}  [${t.kind}/${t.difficulty}] ${t.name} — ${t.description} (tests: ${t.tests
                    .map((x) => x.id)
                    .join(', ')})`,
              )
              .join('\n')}\n`,
      );
      return 0;
    }
    case 'validate': {
      const target = rest[0] ?? '';
      if (target === '') {
        fail('eval-harness validate cần <taskId|dir>: open-bot eval-harness validate v2-sample-add.');
      }
      const checkOracle = flags['oracle'] === true;
      if (fs.existsSync(target) && fs.statSync(target).isDirectory()) {
        let task: EvalHarnessV2Task;
        try {
          task = loadEvalHarnessV2TaskFromDir(target);
        } catch (err) {
          out(
            { valid: false, issues: [{ field: 'task', message: (err as Error).message }] },
            `Task không hợp lệ:\n  - task: ${(err as Error).message}\n`,
          );
          return 1;
        }
        let oracleText = '';
        let oracleValid: boolean | null = null;
        if (checkOracle) {
          const oracleResult = await validateOracleSolution(task);
          oracleValid = oracleResult.valid;
          oracleText = renderOracleValidationText(oracleResult);
        }
        const valid = oracleValid ?? true;
        out(
          { taskId: task.id, valid, oracleValid },
          `Task "${task.id}" hợp lệ.\n${oracleText}`,
        );
        return valid ? 0 : 1;
      }
      const { tasks } = loadAvailableTasks();
      const found = tasks.find((t) => t.id === target);
      if (!found) {
        fail(`Không có task Eval Harness v2 "${target}". Xem bằng: open-bot eval-harness list.`);
      }
      const validation = validateEvalHarnessV2Task(found);
      let oracleText = '';
      let oracleValid: boolean | null = null;
      if (checkOracle && validation.valid) {
        const oracleResult = await validateOracleSolution(found);
        oracleValid = oracleResult.valid;
        oracleText = renderOracleValidationText(oracleResult);
      }
      const valid = validation.valid && (oracleValid ?? true);
      out(
        { taskId: found.id, valid, issues: validation.issues, warnings: validation.warnings, oracleValid },
        valid
          ? `Task "${found.id}" hợp lệ.\n${oracleText}`
          : `Task "${found.id}" không hợp lệ:\n${validation.issues
              .map((i) => `  - ${i.field}: ${i.message}`)
              .join('\n')}\n${oracleText}`,
      );
      return valid ? 0 : 1;
    }
    case 'run': {
      const taskId = rest[0] ?? '';
      if (taskId === '') {
        fail('eval-harness run cần <taskId>: open-bot eval-harness run v2-sample-add.');
      }
      const { tasks } = loadAvailableTasks();
      const task = tasks.find((t) => t.id === taskId);
      if (!task) {
        fail(`Không có task Eval Harness v2 "${taskId}". Xem bằng: open-bot eval-harness list.`);
      }
      const { executor, agentLabel } = resolveExecutor();
      const trials = flagNumber('trials', 0);
      const result = await runEvalHarnessV2Task(task, executor, {
        ...(trials === 0 ? {} : { trials }),
        concurrency: flagNumber('concurrency', 4),
      });
      const text = [
        `Task ${task.id} [${task.kind}/${task.difficulty}] — agent ${agentLabel}, pass rate ${(result.passRate * 100).toFixed(1)}%, mean score ${result.meanScore.toFixed(3)}`,
        ...result.trials.map(
          (t) =>
            `  ${t.status === 'pass' ? 'PASS' : t.status.toUpperCase()}  ${t.trialId} score ${t.score.toFixed(2)}, ${t.durationMs}ms, ${t.steps} steps, $${t.estimatedCostUsd.toFixed(4)} — ${t.reason}`,
        ),
      ].join('\n');
      out({ agentLabel, ...result }, `${text}\n`);
      return result.passRate === 1 ? 0 : 1;
    }
    case 'suite': {
      const tasksFlag = typeof flags['tasks'] === 'string' ? flags['tasks'] : '';
      const requested = tasksFlag === '' ? [] : tasksFlag.split(',').map((s) => s.trim()).filter((s) => s !== '');
      const { tasks } = loadAvailableTasks();
      const selected = requested.length === 0 ? tasks : tasks.filter((t) => requested.includes(t.id));
      if (selected.length === 0) {
        fail('Không có task nào được chọn. Xem bằng: open-bot eval-harness list.');
      }
      const missing = requested.filter((id) => !tasks.some((t) => t.id === id));
      if (missing.length > 0) fail(`Không có task Eval Harness v2: ${missing.join(', ')}.`);
      const result = await runSuiteAndReport(
        selected,
        requested.length === 0 ? BUILTIN_EVAL_HARNESS_V2_SUITE.id : 'v2-custom',
      );
      const reportPath = saveEvalHarnessV2Report(dataDir, result);
      out(
        { reportPath, ...result },
        `${renderEvalHarnessV2SuiteText(result)}Report saved to: ${reportPath}\n`,
      );
      return result.trialPassRate === 1 ? 0 : 1;
    }
    case 'baseline': {
      const { tasks } = loadAvailableTasks();
      const result = await runSuiteAndReport(tasks, BUILTIN_EVAL_HARNESS_V2_SUITE.id);
      const baseline = buildEvalHarnessV2Baseline(result);
      const baselinePath = saveEvalHarnessV2Baseline(dataDir, baseline);
      out(
        { baselinePath, ...baseline },
        `Baseline đã lưu: ${baselinePath}\n` +
          `Suite ${baseline.suiteId} — trial pass rate ${(baseline.trialPassRate * 100).toFixed(1)}%, ` +
          `task pass rate ${(baseline.taskPassRate * 100).toFixed(1)}%, mean score ${baseline.meanScore.toFixed(3)}.\n`,
      );
      return 0;
    }
    case 'gate': {
      const { tasks } = loadAvailableTasks();
      const result = await runSuiteAndReport(tasks, BUILTIN_EVAL_HARNESS_V2_SUITE.id);
      const baseline = loadEvalHarnessV2Baseline(dataDir);
      const gate = checkEvalHarnessV2Regression(
        baseline,
        result,
        DEFAULT_EVAL_HARNESS_V2_GATE_THRESHOLDS,
      );
      if (gate.noBaseline) {
        // Lần chạy đầu: lưu luôn làm baseline để lần sau có cái để so.
        saveEvalHarnessV2Baseline(dataDir, buildEvalHarnessV2Baseline(result));
      }
      out({ ...gate }, `${renderEvalHarnessV2GateText(gate)}`);
      return gate.passed ? 0 : 1;
    }
    case undefined:
      fail('eval-harness cần lệnh con: list | validate | run | suite | baseline | gate (vd: open-bot eval-harness list).');
      break;
    default:
      fail(`Không rõ lệnh eval-harness "${action}".`);
      break;
  }
  return 0;
}

/**
 * Lệnh `eval` (v1.06, Đội T6) — chạy eval benchmark từ terminal:
 *
 *   open-bot eval memory|mcp|all [--json] [--out FILE]
 *
 * `memory` chạy suite memory eval (recall sau N lượt, tier promotion,
 * block edit) trong workspace tạm; `mcp` chạy suite MCP conformance
 * eval (không cần server thật); `all` chạy cả hai. Báo cáo lưu vào
 * `<dataDir>/eval-reports/<id>.json`. Exit 0 khi mọi case pass,
 * exit 1 khi có case fail (để CI/script dùng được).
 */
async function cmdEval(
  sub: string | undefined,
  positional: string[],
  flags: CliFlags,
): Promise<number> {
  const suite = sub ?? 'all';
  if (suite === 'harbor') {
    return cmdEvalHarbor(positional[0], positional.slice(1), flags, resolveDataDir(flags));
  }
  if (suite === 'v4') {
    return cmdEvalV4(positional, flags, resolveDataDir(flags));
  }
  if (suite === 'trends') {
    const dataDir = resolveDataDir(flags);
    const trends = buildEvalTrends(loadEvalReportHistory(dataDir));
    if (flags['json'] === true) {
      process.stdout.write(`${JSON.stringify(trends)}\n`);
    } else {
      process.stdout.write(formatEvalTrendsText(trends));
    }
    return 0;
  }
  if (suite !== 'memory' && suite !== 'mcp' && suite !== 'all') {
    fail('eval cần suite: memory | mcp | all | trends | harbor | v4 (vd: open-bot eval all).');
  }
  const dataDir = resolveDataDir(flags);
  const asJson = flags['json'] === true;
  const outFile = typeof flags['out'] === 'string' ? flags['out'] : undefined;
  const suites = suite === 'all' ? (['memory', 'mcp-conformance'] as const) : suite === 'memory' ? (['memory'] as const) : (['mcp-conformance'] as const);
  const { report, reportPath } = await runEval(suites, { saveDir: dataDir });
  if (outFile !== undefined) {
    fs.writeFileSync(outFile, `${JSON.stringify(report, null, 2)}\n`, { mode: 0o600 });
  }
  if (asJson) {
    process.stdout.write(`${JSON.stringify({ ...report, reportPath })}\n`);
  } else {
    process.stdout.write(formatEvalReportText(report));
    process.stdout.write(`Report saved to: ${reportPath ?? '(not saved)'}\n`);
    if (outFile !== undefined) process.stdout.write(`Report also written to: ${outFile}\n`);
  }
  return report.failed === 0 ? 0 : 1;
}

/**
 * v1.01 (Team T6): `open-bot query --prompt "..." [...]` — chạy 1 prompt
 * qua Agent SDK `query()` (agent loop trong process, không cần bot lưu
 * trong bots.json, không cần mở desktop). Text stream ra stdout khi
 * chạy (trừ --json: chỉ in JSON cuối). Exit code: 0 = xong; 1 = lỗi
 * dùng/sai tham số/config; 2 = run lỗi hoặc bị abort.
 */
async function cmdQuery(flags: CliFlags): Promise<number> {
  const prompt = flags['prompt'];
  if (typeof prompt !== 'string' || prompt.trim() === '') {
    fail('query cần --prompt "...".');
  }
  const providerId =
    typeof flags['provider'] === 'string' && flags['provider'].trim() !== ''
      ? flags['provider'].trim()
      : 'mock';
  const model =
    typeof flags['model'] === 'string' && flags['model'].trim() !== ''
      ? flags['model'].trim()
      : 'mock';
  const asJson = flags['json'] === true;
  const autoApprove = flags['auto-approve'] === true;
  const maxTurnsRaw = flags['max-turns'];
  const maxTurns =
    typeof maxTurnsRaw === 'string' && Number.isFinite(Number(maxTurnsRaw)) && Number(maxTurnsRaw) > 0
      ? Math.floor(Number(maxTurnsRaw))
      : 25;
  const systemPrompt =
    typeof flags['system-prompt'] === 'string' && flags['system-prompt'].trim() !== ''
      ? flags['system-prompt']
      : undefined;
  const mockResponse =
    typeof flags['mock-response'] === 'string' && flags['mock-response'].trim() !== ''
      ? flags['mock-response']
      : 'mock reply';
  let provider;
  if (providerId === 'mock') {
    provider = createMockProvider([{ text: mockResponse }]);
  } else {
    const apiKey = apiKeyFromEnv(providerId);
    if (!apiKey) {
      fail(
        `Provider "${providerId}" cần key: đặt env OPENBOT_${providerId.toUpperCase().replace(/[^A-Z0-9]/g, '_')}_API_KEY.`,
      );
    }
    provider = createProvider({
      id: providerId,
      label: providerId,
      apiKey,
      defaultModel: model,
    });
  }
  try {
    const handle = query(prompt, {
      provider,
      model,
      ...(systemPrompt !== undefined ? { systemPrompt } : {}),
      maxTurns,
      autoApprove,
      workspaceDir: process.cwd(),
    });
    // Stream text ngay khi có (trừ --json: chỉ in JSON cuối để stdout
    // parse được).
    const stream = (async (): Promise<void> => {
      for await (const event of handle) {
        if (!asJson && event.type === 'text') process.stdout.write(event.text);
      }
    })();
    const result = await handle.result();
    await stream;
    if (asJson) {
      process.stdout.write(`${JSON.stringify(result)}\n`);
    } else {
      process.stdout.write('\n');
    }
    if (result.aborted) {
      process.stderr.write('open-bot: query bị abort.\n');
      return 2;
    }
    return 0;
  } catch (err) {
    process.stderr.write(`open-bot: query lỗi: ${err instanceof Error ? err.message : String(err)}\n`);
    return 2;
  }
}

/**
 * v1.01 (T2): `open-bot hooks <list|test|log|gate>`.
 *
 * Chỉ đọc/ghi file trạng thái hook trong <dataDir> (cùng tên file
 * coordinator dùng: hooks-commands.json, hooks-test-gate.json,
 * hook-executions.jsonl) — không chạy bot, không chạm provider, không
 * đọc Vault. `test` chạy thử 1 hook lệnh với event mẫu (xem
 * testRunHookCommand): lệnh thật được spawn, nhưng payload là mẫu
 * chỉ-đọc nên không có tool thật hay subagent thật nào chạy.
 */
async function cmdHooks(
  sub: string | undefined,
  positional: string[],
  flags: CliFlags,
): Promise<number> {
  const dataDir = resolveDataDir(flags);
  const asJson = flags['json'] === true;

  const loadCommands = (): HookCommandSettingsEntry[] => {
    let parsed: unknown;
    try {
      parsed = JSON.parse(
        fs.readFileSync(path.join(dataDir, HOOK_COMMANDS_FILE), 'utf8'),
      );
    } catch {
      return [];
    }
    const list = Array.isArray(parsed)
      ? parsed
      : ((parsed as { commands?: unknown } | null)?.commands ?? []);
    if (!Array.isArray(list)) return [];
    const out: HookCommandSettingsEntry[] = [];
    for (const raw of list) {
      const result = validateHookCommandEntry(raw);
      if (result.valid && result.entry) out.push(result.entry);
    }
    return out;
  };

  switch (sub) {
    case 'list': {
      const commands = loadCommands();
      const gate = readTestGateConfig(dataDir);
      const gateCommands = testGateCommands(gate);
      if (asJson) {
        process.stdout.write(
          `${JSON.stringify({ commands, testGate: gate ?? {} })}\n`,
        );
      } else if (commands.length === 0) {
        process.stdout.write(
          `Chưa có hook lệnh nào trong ${path.join(dataDir, HOOK_COMMANDS_FILE)}.\n`,
        );
        if (gateCommands.length > 0) {
          process.stdout.write(`Test gate: ${gateCommands.join(' → ')}\n`);
        }
      } else {
        const lines = commands.map(
          (c) =>
            `${c.name}  [${c.enabled === false ? 'disabled' : 'enabled'}]  ${c.events.join(',')}  timeout=${c.timeoutMs ?? 10000}ms\n  ${c.command}${c.description ? `\n  ${c.description}` : ''}`,
        );
        process.stdout.write(`${lines.join('\n')}\n`);
        if (gateCommands.length > 0) {
          process.stdout.write(`Test gate: ${gateCommands.join(' → ')}\n`);
        }
      }
      return 0;
    }
    case 'test': {
      const name = positional[0];
      if (!name) {
        fail('hooks test cần tên hook: open-bot hooks test <name> [--event <Event>].');
      }
      const commands = loadCommands();
      const entry = commands.find((c) => c.name === name);
      if (!entry) {
        fail(`Không tìm thấy hook lệnh "${name}" trong ${path.join(dataDir, HOOK_COMMANDS_FILE)}.`);
      }
      const eventFlag = flags['event'];
      let event: HookEventKind | undefined;
      if (typeof eventFlag === 'string' && eventFlag.trim() !== '') {
        const wanted = eventFlag.trim() as HookEventKind;
        if (!ALL_HOOK_EVENTS.includes(wanted)) {
          fail(
            `Event không hợp lệ: "${eventFlag}". Event hợp lệ: ${ALL_HOOK_EVENTS.join(', ')}.`,
          );
        }
        event = wanted;
      }
      let result;
      try {
        result = await testRunHookCommand(entry, {
          ...(event ? { event } : {}),
          workspaceDir: dataDir,
        });
      } catch (err) {
        fail(`Không chạy thử được hook "${name}": ${err instanceof Error ? err.message : String(err)}`);
      }
      if (asJson) {
        process.stdout.write(`${JSON.stringify(result)}\\n`);
      } else {
        const lines = [
          `Hook "${result.name}" (${result.event}, ${result.durationMs}ms, cwd ${result.cwd}):`,
          result.ok
            ? `  decision: ${result.decision?.action ?? 'allow'}${result.decision?.reason ? ` — ${result.decision.reason}` : ''}`
            : `  ERROR: ${result.error ?? 'hook failed'}`,
          `  exit: ${result.exitCode === null ? `signal ${result.signal ?? '?'}` : result.exitCode}${result.timedOut ? ' (timeout)' : ''}`,
        ];
        if (result.stdout.trim()) lines.push(`  stdout:\n${result.stdout.trim()}`);
        if (result.stderr.trim()) lines.push(`  stderr:\n${result.stderr.trim()}`);
        process.stdout.write(`${lines.join('\n')}\n`);
      }
      return result.ok ? 0 : 1;
    }
    case 'log': {
      const limitRaw = flags['limit'];
      const limit =
        typeof limitRaw === 'string' && Number.isFinite(Number(limitRaw))
          ? Math.max(1, Math.min(500, Math.floor(Number(limitRaw))))
          : 50;
      const records = readHookLogFile(
        path.join(dataDir, 'hook-executions.jsonl'),
        limit,
      );
      if (flags['summary'] === true) {
        const perHook = summarizeHookLogRecords(records);
        const totals = {
          total: records.length,
          blocks: records.filter((r) => r.action === 'block').length,
          errors: records.filter((r) => r.action === 'error').length,
          timeouts: records.filter((r) => r.timedOut).length,
        };
        if (asJson) {
          process.stdout.write(`${JSON.stringify({ totals, perHook })}\n`);
        } else if (records.length === 0) {
          process.stdout.write('Chưa có lần hook chạy nào được ghi.\n');
        } else {
          const lines = [
            `Tổng: ${totals.total} lần chạy · ${totals.blocks} block · ${totals.errors} lỗi · ${totals.timeouts} timeout`,
            ...perHook.map(
              (s) =>
                `${s.hookName}  ${s.total} lần · ${s.blocks} block · ${s.errors} lỗi · ${s.timeouts} timeout · trung bình ${s.avgDurationMs}ms${s.lastAt ? ` · mới nhất ${s.lastAt}` : ''}`,
            ),
          ];
          process.stdout.write(`${lines.join('\n')}\n`);
        }
        return 0;
      }
      if (asJson) {
        process.stdout.write(`${JSON.stringify(records)}\n`);
      } else if (records.length === 0) {
        process.stdout.write('Chưa có lần hook chạy nào được ghi.\n');
      } else {
        process.stdout.write(
          `${records
            .map(
              (r) =>
                `${r.at}  ${r.hookName}  ${r.event}  ${r.action}  ${r.durationMs}ms${r.timedOut ? '  timeout' : ''}${r.reason ? `  — ${r.reason}` : ''}${r.error ? `  — ${r.error}` : ''}`,
            )
            .join('\n')}\n`,
        );
      }
      return 0;
    }
    case 'gate': {
      const gate = readTestGateConfig(dataDir);
      const gateCommands = testGateCommands(gate);
      if (asJson) {
        process.stdout.write(`${JSON.stringify(gate ?? {})}\n`);
      } else if (gateCommands.length === 0) {
        process.stdout.write(
          'Test gate chưa cấu hình (file hooks-test-gate.json không có lệnh kiểm tra).\n',
        );
      } else {
        process.stdout.write(
          `Test gate (${gateCommands.length} lệnh, chạy tuần tự, dừng ở lệnh fail đầu tiên):\n${gateCommands.map((c, i) => `  ${i + 1}. ${c}`).join('\n')}${gate?.timeoutMs !== undefined ? `\nTimeout mỗi lệnh: ${gate.timeoutMs}ms` : ''}\n`,
        );
      }
      return 0;
    }
    case 'validate': {
      const issues = validateHookSettingsFiles(dataDir);
      if (asJson) {
        process.stdout.write(`${JSON.stringify({ valid: issues.length === 0, issues })}\n`);
      } else if (issues.length === 0) {
        process.stdout.write('Cấu hình hooks hợp lệ (không có lỗi).\n');
      } else {
        process.stdout.write(
          `Cấu hình hooks có ${issues.length} lỗi:\n${issues.map((i) => `  ${i.field}: ${i.message}`).join('\n')}\n`,
        );
      }
      return issues.length === 0 ? 0 : 1;
    }
    case undefined:
      fail('hooks cần subcommand: list | test <name> [--event <Event>] | log [--limit N] [--summary] | gate | validate.');
      break;
    default:
      fail(`Không rõ lệnh hooks "${sub}".`);
      break;
  }
  return 0;
}

async function main(argv: string[]): Promise<number> {
  const { positional, flags } = parseArgs(argv);
  if (flags['help'] === true || flags['h'] === true || positional.length === 0) {
    process.stdout.write(HELP);
    return 0;
  }
  const [cmd, sub] = positional;
  if (cmd === 'query') {
    return cmdQuery(flags);
  }
  if (cmd === 'run') {
    return cmdRun(flags);
  }
  if (cmd === 'harness') {
    return cmdHarness(sub, positional.slice(2), flags);
  }
  if (cmd === 'fleet') {
    return cmdFleet(sub, positional.slice(2), flags);
  }
  if (cmd === 'risk') {
    return cmdRisk(sub, positional.slice(2), flags);
  }
  if (cmd === 'hooks') {
    return cmdHooks(sub, positional.slice(2), flags);
  }
  if (cmd === 'doctor') {
    return cmdDoctor(flags);
  }
  if (cmd === 'driver') {
    return cmdDriver(sub, positional.slice(2), flags);
  }
  if (cmd === 'engine') {
    return cmdEngine(sub, positional.slice(2), flags);
  }
  if (cmd === 'team' && sub === 'apply') {
    return cmdTeamApply(positional.slice(2), flags);
  }
  if (cmd === 'team' && sub === 'export') {
    return cmdTeamExport(positional.slice(2), flags);
  }
  if (cmd === 'team' && sub === 'diff') {
    return cmdTeamDiff(positional.slice(2), flags);
  }
  if (cmd === 'team') {
    fail('team chỉ hỗ trợ "apply", "export" và "diff": open-bot team apply <file.json|yaml> | open-bot team export [--out file.yaml] | open-bot team diff <file.yaml|json>.');
  }
  if (cmd === 'doctor') {
    return cmdDoctor(flags);
  }
  if (cmd === 'headless') {
    return cmdHeadless(sub, positional.slice(2), flags);
  }
  if (cmd === 'models' && sub === 'refresh') {
    return cmdModelsRefresh(flags);
  }
  if (cmd === 'models') {
    fail('models chỉ hỗ trợ "refresh": open-bot models refresh [--provider <id>|--all] [--json].');
  }
  if (cmd === 'memory-mcp') {
    return cmdMemoryMcp(flags);
  }
  if (cmd === 'memory') {
    return cmdMemory(sub, positional.slice(2), flags);
  }
  if (cmd === 'memory-v6') {
    return cmdMemoryV6(sub, positional.slice(2), flags);
  }
  if (cmd === 'context') {
    return cmdContext(sub, flags);
  }
  if (cmd === 'eval') {
    return cmdEval(sub, positional.slice(2), flags);
  }
  if (cmd === 'eval-harness') {
    return cmdEvalHarnessV2(sub, positional.slice(2), flags, resolveDataDir(flags));
  }
  if (cmd === 'coding-v7') {
    return cmdCodingV7(sub, positional.slice(2), flags, resolveDataDir(flags));
  }
  process.stdout.write(HELP);
  return fail(`Không rõ lệnh "${cmd}".`, 1);
}

/**
 * Lệnh `fleet` (đội D) — quản lý tầng fleet đa người dùng từ terminal.
 * Fleet root = <dataDir>/fleet (cùng chỗ desktop dùng).
 *
 * Lưu ý vòng đời process: `start`/`restart` để service chạy tiếp sau
 * khi CLI thoát (service spawn detached trên POSIX) nên KHÔNG dispose
 * ở 2 lệnh đó; các lệnh còn lại dispose (no-op vì không start gì).
 * `stop` dùng pid đã lưu trong registry nên dừng được service do
 * desktop (process khác) start.
 */
async function cmdFleet(
  sub: string | undefined,
  positional: string[],
  flags: CliFlags,
): Promise<number> {
  const dataDir = resolveDataDir(flags);
  const manager = new FleetManager({ rootDir: path.join(dataDir, 'fleet') });
  const asJson = flags['json'] === true;
  const out = (obj: unknown, text: string): void => {
    process.stdout.write(asJson ? `${JSON.stringify(obj)}\n` : text);
  };
  const needId = (): string => {
    const id = positional[0];
    if (!id) fail(`fleet ${sub ?? ''} cần id workspace: open-bot fleet ${sub ?? '<lệnh>'} <id>.`);
    return id;
  };
  const numFlag = (key: string, fallback: number): number => {
    const raw = flags[key];
    if (typeof raw !== 'string') return fallback;
    const n = Number.parseFloat(raw);
    return Number.isFinite(n) && n > 0 ? n : fallback;
  };
  // start/restart để service chạy tiếp sau khi CLI thoát.
  const leavesRunningService = sub === 'start' || sub === 'restart';
  // v1.09 (Đội T6): `fleet v6` — scheduler + quota nhóm + health (chỉ
  // đọc/ghi file dưới fleet root, không đụng service).
  if (sub === 'v6') {
    return cmdFleetV6(positional, flags, path.join(dataDir, 'fleet'));
  }
  try {
    switch (sub) {
      case 'list': {
        const list = manager.listFleet();
        out(
          list,
          list.length === 0
            ? 'Chưa có workspace fleet nào.\n'
            : `${list
                .map(
                  (s) =>
                    `${s.workspace.id}  ${s.workspace.name}  os-user=${s.workspace.osUser}  port=${s.workspace.port}  ${s.workspace.status}  service=${s.service.state}${s.service.pid !== undefined ? ` (pid ${s.service.pid})` : ''}  iso=${s.workspace.isolationLevel}`,
                )
                .join('\n')}\n`,
        );
        return 0;
      }
      case 'create': {
        const name = flags['name'];
        const osUser = flags['os-user'];
        if (typeof name !== 'string' || name.trim() === '') {
          fail('fleet create cần --name <tên>: open-bot fleet create --name alice --os-user alice.');
        }
        if (typeof osUser !== 'string' || osUser.trim() === '') {
          fail('fleet create cần --os-user <user>: open-bot fleet create --name alice --os-user alice.');
        }
        const ws = await manager.createWorkspace({
          name: name.trim(),
          osUser: osUser.trim(),
          cpuCores: numFlag('cpu', 1),
          ramBytes: Math.round(numFlag('ram-gb', 1) * 1024 ** 3),
          diskBytes: Math.round(numFlag('disk-gb', 10) * 1024 ** 3),
        });
        out(ws, `Đã tạo workspace "${ws.name}" (id ${ws.id}, os-user ${ws.osUser}, port ${ws.port}, ${ws.isolationLevel}).\n`);
        return 0;
      }
      case 'remove': {
        const id = needId();
        manager.removeWorkspace(id, undefined, { deleteData: flags['delete-data'] === true });
        out({ removed: true, id }, `Đã xoá workspace ${id}${flags['delete-data'] === true ? ' (kèm thư mục dữ liệu)' : ''}.\n`);
        return 0;
      }
      case 'status': {
        const status = manager.getStatus(needId());
        out(
          status,
          `${status.workspace.id}  ${status.workspace.name}  ${status.workspace.status}  service=${status.service.state}${status.service.pid !== undefined ? ` (pid ${status.service.pid})` : ''}${status.service.uptimeMs !== null ? `  uptime ${Math.round(status.service.uptimeMs / 1000)}s` : ''}${status.service.lastError ? `  lỗi: ${status.service.lastError}` : ''}\n`,
        );
        return 0;
      }
      case 'start':
      case 'stop':
      case 'restart': {
        const id = needId();
        const status =
          sub === 'start'
            ? await manager.startService(id)
            : sub === 'stop'
              ? await manager.stopService(id)
              : await manager.restartService(id);
        out(status, `Workspace ${status.workspace.name}: service=${status.service.state}${status.service.pid !== undefined ? ` (pid ${status.service.pid})` : ''}.\n`);
        return 0;
      }
      case 'suspend':
      case 'activate': {
        const id = needId();
        const ws = sub === 'suspend' ? await manager.suspendWorkspace(id) : manager.activateWorkspace(id);
        out(ws, `Workspace "${ws.name}": ${ws.status}.\n`);
        return 0;
      }
      case 'capacity': {
        const check = await manager.checkCapacity({
          cpuCores: numFlag('cpu', 1),
          ramBytes: Math.round(numFlag('ram-gb', 1) * 1024 ** 3),
          diskBytes: Math.round(numFlag('disk-gb', 10) * 1024 ** 3),
        });
        out(
          check,
          check.ok
            ? `Máy đủ sức chứa (còn ${check.headroom.cpuCores} core, ${Math.round(check.headroom.ramBytes / 1024 ** 3)} GB RAM, ${Math.round(check.headroom.diskBytes / 1024 ** 3)} GB đĩa).${check.busy ? ` Lưu ý: máy đang bận (${check.busyReason ?? ''}).` : ''}\n`
            : `Máy KHÔNG đủ sức chứa: ${check.reasonDetail ?? check.reason ?? ''}\n`,
        );
        return check.ok ? 0 : 1;
      }
      case 'audit': {
        const verify = manager.verifyAudit();
        const events = manager.listAudit().slice(-20);
        out(
          { verify, events },
          verify.ok
            ? `Audit log OK (${verify.checked} sự kiện). 20 sự kiện gần nhất:\n${events.map((e) => `  #${e.seq} ${new Date(e.at).toISOString()} ${e.actor} ${e.action} ${e.target}`).join('\n') || '  (trống)'}\n`
            : `Audit log LỖI tại dòng ${verify.badLine}: ${verify.reason ?? ''}\n`,
        );
        return verify.ok ? 0 : 1;
      }
      case 'decisions': {
        const verify = manager.verifyDecisions();
        const decisions = manager.listDecisions().slice(-20);
        out(
          { verify, decisions },
          verify.ok
            ? `Decision log OK (${verify.checked} mục). 20 quyết định gần nhất:\n${decisions.map((d) => `  #${d.seq} ${new Date(d.at).toISOString()} ${d.actor} ${d.action} ${d.target} → ${d.decision}${d.reason ? ` (${d.reason})` : ''}`).join('\n') || '  (trống)'}\n`
            : `Decision log LỖI tại dòng ${verify.badLine}: ${verify.reason ?? ''}\n`,
        );
        return verify.ok ? 0 : 1;
      }
      case 'usage': {
        const id = needId();
        const summary = manager.recordUsage(id);
        out(
          summary,
          summary
            ? `Workspace ${id}: ${summary.samples} mẫu, CPU tối đa ${summary.cpuSecondsMax !== null ? `${summary.cpuSecondsMax}s` : '—'}, RAM mới nhất ${summary.rssBytesLatest !== null ? `${Math.round(summary.rssBytesLatest / 1024 ** 2)} MB` : '—'}, đĩa ${summary.diskBytesLatest !== null ? `${Math.round(summary.diskBytesLatest / 1024)} KB` : '—'}.\n`
            : `Workspace ${id}: chưa có mẫu mức dùng nào.\n`,
        );
        return 0;
      }
      case 'add-member':
      case 'remove-member':
      case 'set-role': {
        const id = needId();
        const userId = flags['user'];
        if (typeof userId !== 'string' || userId.trim() === '') {
          fail(`fleet ${sub} cần --user <userId>.`);
        }
        if (sub === 'remove-member') {
          const ws = manager.removeMember(id, userId.trim());
          out(ws, `Đã xoá thành viên "${userId.trim()}" khỏi workspace "${ws.name}".\n`);
          return 0;
        }
        const role = flags['role'];
        if (role !== 'admin' && role !== 'member' && role !== 'chat-only') {
          fail(`fleet ${sub} cần --role <admin|member|chat-only>.`);
        }
        const ws =
          sub === 'add-member'
            ? manager.addMember(id, { userId: userId.trim(), role })
            : manager.setMemberRole(id, userId.trim(), role);
        out(ws, `Workspace "${ws.name}": ${ws.members.map((m) => `${m.userId} (${m.role})`).join(', ') || 'không còn thành viên'}.\n`);
        return 0;
      }
      case undefined:
        fail('fleet cần subcommand: list | create | remove | status | start | stop | restart | suspend | activate | capacity | audit | decisions | usage | add-member | remove-member | set-role.');
        break;
      default:
        fail(`Không rõ lệnh fleet "${sub}".`);
        break;
    }
    return 0;
  } finally {
    // start/restart: service phải chạy tiếp sau khi CLI thoát.
    if (!leavesRunningService) await manager.dispose();
  }
}

/**
 * Lệnh `fleet v6` (v1.09, Đội T6) — scheduler + quota nhóm + health từ
 * terminal, không cần mở app. Chỉ đọc/ghi file dưới fleet root
 * (fleet-schedules-v109.json, fleet-queue-v109.json,
 * fleet-quota-groups-v109.json, fleet-health-v109.json,
 * fleet-incidents-v109.jsonl, usage.jsonl) — không spawn process,
 * không chạm mạng, không đụng service. `tick` là lệnh duy nhất đổi
 * trạng thái (enqueue lịch tới giờ + start entry theo maxConcurrent);
 * các lệnh còn lại chỉ đọc.
 *
 * Exit code: 0 = xong; 1 = lỗi dùng/sai tham số/file.
 */
async function cmdFleetV6(
  positional: string[],
  flags: CliFlags,
  fleetRoot: string,
): Promise<number> {
  const sub = positional[0];
  const asJson = flags['json'] === true;
  const out = (obj: unknown, text: string): void => {
    process.stdout.write(asJson ? `${JSON.stringify(obj)}\n` : text);
  };
  const flagStr = (key: string): string | undefined => {
    const raw = flags[key];
    return typeof raw === 'string' && raw.trim() !== '' ? raw.trim() : undefined;
  };
  const numFlag = (key: string, fallback: number): number => {
    const raw = flags[key];
    if (typeof raw !== 'string') return fallback;
    const n = Number.parseFloat(raw);
    return Number.isFinite(n) && n > 0 ? n : fallback;
  };
  const usageForBot = (botId: string): { cpuCoresUsed: number | null; ramBytesUsed: number | null; diskBytesUsed: number | null } => {
    let samples: ReturnType<typeof readUsageSamplesFor> = [];
    try {
      samples = readUsageSamplesFor(fleetRoot, botId);
    } catch {
      samples = [];
    }
    const summary = summarizeBotUsage(botId, samples);
    return {
      cpuCoresUsed: cpuRateFromSamples(samples),
      ramBytesUsed: summary?.latestRssBytes ?? null,
      diskBytesUsed: summary?.latestDiskBytes ?? null,
    };
  };

  switch (sub) {
    case 'overview': {
      const overview = buildFleetV6Overview(fleetRoot);
      out(overview, `${formatFleetV6OverviewLine(overview)}\n`);
      return 0;
    }
    case 'schedules': {
      const botId = flagStr('bot');
      const schedules = loadFleetV6Schedules(fleetRoot).filter((s) => !botId || s.botId === botId);
      const dayStart = new Date();
      dayStart.setHours(0, 0, 0, 0);
      const dayPlan = planFleetV6Day(schedules, dayStart.getTime());
      out(
        { schedules, dayPlan },
        schedules.length === 0
          ? 'Chưa có lịch fleet v6 nào.\n'
          : `${schedules
              .map(
                (s) =>
                  `${s.id}  ${s.botId}  ${s.kind}  ${s.priority}  ${s.enabled ? 'enabled' : 'disabled'}  next=${s.nextRunAt === null ? '—' : new Date(s.nextRunAt).toLocaleString()}  ${s.summary}`,
              )
              .join('\n')}\nTimeslot hôm nay: ${dayPlan.slots.length} slot, ${dayPlan.unscheduled.length} lịch không xếp được${
              dayPlan.unscheduled.length > 0
                ? ` (${dayPlan.unscheduled.map((u) => `${u.botId}: ${u.reason}`).join('; ')})`
                : ''
            }.\n`,
      );
      return 0;
    }
    case 'queue': {
      const queue = loadFleetV6Queue(fleetRoot);
      const waiting = queue.filter((e) => e.status === 'waiting');
      const running = queue.filter((e) => e.status === 'running');
      const next = pickNextFleetV6Entry(queue, Date.now());
      out(
        { waiting, running, next },
        queue.length === 0
          ? 'Hàng đợi v6 trống.\n'
          : `Chờ: ${waiting.length}, đang chạy: ${running.length}.\n${waiting
              .map((e) => `  ${e.id}  ${e.botId}  ${e.priority}  ${e.summary}${e.notBefore !== null && e.notBefore > Date.now() ? `  (backoff tới ${new Date(e.notBefore).toLocaleTimeString()})` : ''}`)
              .join('\n')}\n${next ? `Tiếp theo: ${next.botId} (${next.priority}) — ${next.summary}.\n` : ''}`,
      );
      return 0;
    }
    case 'tick': {
      const now = Date.now();
      const schedules = loadFleetV6Schedules(fleetRoot);
      const queue = loadFleetV6Queue(fleetRoot);
      const { schedules: nextSchedules, queue: nextQueue, result } = tickFleetV6Scheduler(schedules, queue, now, {
        maxConcurrent: numFlag('max-concurrent', 4),
      });
      saveFleetV6Schedules(fleetRoot, nextSchedules);
      saveFleetV6Queue(fleetRoot, nextQueue);
      out(
        result,
        `Tick: ${result.due.length} lịch tới giờ, ${result.started.length} entry bắt đầu, ${result.preempted.length} entry bị preempt.\n${result.started
          .map((e) => `  start ${e.botId} (${e.priority}) — ${e.summary}`)
          .join('\n')}${result.started.length > 0 ? '\n' : ''}`,
      );
      return 0;
    }
    case 'quota-check': {
      const groupId = flagStr('group');
      const botId = flagStr('bot');
      let groups = loadFleetV6QuotaGroups(fleetRoot);
      if (groupId) groups = groups.filter((g) => g.id === groupId);
      if (botId) groups = groups.filter((g) => g.botIds.includes(botId));
      const botQuotas = loadBotQuotas(fleetRoot).filter((q) => !botId || q.botId === botId);
      const botIds = new Set<string>();
      for (const g of groups) for (const id of g.botIds) botIds.add(id);
      for (const q of botQuotas) botIds.add(q.botId);
      const usageByBot: Record<string, { cpuCoresUsed: number | null; ramBytesUsed: number | null; diskBytesUsed: number | null }> = {};
      for (const id of botIds) usageByBot[id] = usageForBot(id);
      const evaluations = evaluateFleetV6Quotas(groups, usageByBot, botQuotas);
      const paused = [...new Set(evaluations.flatMap((e) => e.pausedBotIds))];
      out(
        { evaluations, pausedBotIds: paused },
        evaluations.length === 0
          ? 'Chưa có quota nhóm/bot nào.\n'
          : `${evaluations
              .map(
                (e) =>
                  `${e.scope === 'group' ? 'nhóm' : 'bot'} "${e.name}": ${e.overall} (action ${e.action})${
                    e.pausedBotIds.length > 0 ? ` — pause: ${e.pausedBotIds.join(', ')}` : ''
                  }${e.throttleMaxConcurrent !== null ? ` — throttle ≤ ${e.throttleMaxConcurrent}` : ''}`,
              )
              .join('\n')}\n`,
      );
      return 0;
    }
    case 'health': {
      const botId = positional[1] ?? flagStr('bot');
      if (!botId) fail('fleet v6 health cần <botId>: open-bot fleet v6 health <botId> [--json].');
      const states = loadFleetV6HealthStates(fleetRoot);
      const state = states.find((s) => s.botId === botId);
      const samples = readUsageSamplesFor(fleetRoot, botId);
      const lastSample = samples[samples.length - 1];
      const incidents = listFleetV6Incidents(fleetRoot, { botId, kind: 'crash', limit: 10 });
      const quota = loadBotQuotas(fleetRoot).find((q) => q.botId === botId);
      const summary = summarizeBotUsage(botId, samples);
      const result = checkFleetV6BotHealth(
        {
          botId,
          lastHeartbeatAt: lastSample ? lastSample.at : null,
          serviceState: lastSample?.servicePid ? 'running' : state?.lastStatus === 'down' ? 'error' : 'stopped',
          usage: summary
            ? { cpuCoresUsed: cpuRateFromSamples(samples), ramBytesUsed: summary.latestRssBytes, diskBytesUsed: summary.latestDiskBytes }
            : null,
          ...(quota ? { quota } : {}),
          recentErrors: incidents.map((i) => ({ at: i.at, message: i.message })),
          consecutiveFailures: state?.consecutiveFailures ?? 0,
        },
        Date.now(),
      );
      out(
        result,
        `Bot "${botId}": ${result.status} (lỗi liên tiếp ${state?.consecutiveFailures ?? 0}, restart gần đây ${state?.restartHistory.length ?? 0}).\n${result.checks
          .map((c) => `  ${c.ok ? '✓' : '✗'} ${c.name}: ${c.detail}`)
          .join('\n')}\n`,
      );
      return 0;
    }
    case 'incidents': {
      const botId = flagStr('bot');
      const kind = flagStr('kind');
      const kinds = ['crash', 'health-degraded', 'health-unhealthy', 'health-down', 'restart', 'restart-exhausted', 'quota-over', 'recovered'] as const;
      if (kind && !(kinds as readonly string[]).includes(kind)) {
        fail(`fleet v6 incidents: --kind phải là một trong: ${kinds.join(', ')}.`);
      }
      const incidents = listFleetV6Incidents(fleetRoot, {
        ...(botId ? { botId } : {}),
        ...(kind ? { kind: kind as (typeof kinds)[number] } : {}),
        limit: numFlag('limit', 20),
      });
      out(
        incidents,
        incidents.length === 0 ? 'Không có incident nào.\n' : `${incidents.map(formatFleetV6IncidentLine).join('\n')}\n`,
      );
      return 0;
    }
    case undefined:
      fail('fleet v6 cần subcommand: overview | schedules | queue | tick | quota-check | health <botId> | incidents.');
      break;
    default:
      fail(`Không rõ lệnh fleet v6 "${sub}".`);
      break;
  }
  return 0;
}

/**
 * Lệnh `risk` (v1.01, Đội T3) — risk budget từ terminal, không cần mở app.
 *
 *  - `risk check` chấm risk cho 1 tool call (dùng rule custom trong
 *    <dataDir>/risk-rules.json + rule built-in) rồi in đánh giá + quyết
 *    định của policy. CHỈ CHẤM, không chạy tool — an toàn để thử rule.
 *  - `risk rules list|add|remove` quản lý rule custom (file risk-rules.json).
 *  - `risk allow|deny add|remove <entry>` quản lý allowlist/denylist
 *    (entry: `tool` hoặc `tool:regex` — denylist thắng allowlist).
 *  - `risk budget list|totals` đọc <dataDir>/budget-history.json (lịch
 *    sử budget coordinator đã ghi sau mỗi run).
 *
 * Exit code: 0 = xong (kể cả khi assessment là high/denied — đó là kết
 * quả chấm, không phải lỗi); 1 = lỗi dùng/sai tham số/file.
 */
function cmdRisk(sub: string | undefined, positional: string[], flags: CliFlags): number {
  const dataDir = resolveDataDir(flags);
  const asJson = flags['json'] === true;
  const out = (obj: unknown, text: string): void => {
    process.stdout.write(asJson ? `${JSON.stringify(obj)}\n` : text);
  };
  const store = new RiskRuleStore(dataDir);
  const group = positional[0];

  if (sub === 'check') {
    const tool = typeof flags['tool'] === 'string' ? flags['tool'] : '';
    if (!tool) fail('risk check cần --tool <tên tool>.');
    let args: Record<string, unknown> = {};
    if (typeof flags['args'] === 'string' && flags['args'].trim() !== '') {
      try {
        const parsed: unknown = JSON.parse(flags['args']);
        if (!isRecord(parsed)) fail('--args phải là JSON object.');
        args = parsed;
      } catch (err) {
        fail(`--args không phải JSON hợp lệ: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    const workspaceDir = typeof flags['workspace'] === 'string' ? flags['workspace'] : undefined;
    const policy = parseConfirmationPolicy(flags['policy']);
    const analyzer = new RiskAnalyzer(store.toAnalyzerOptions());
    const assessment = analyzer.analyze(tool, args, workspaceDir ? { workspaceDir } : {});
    // Denylist → loop chặn cứng, không hỏi duyệt (policy không áp dụng).
    const decision = assessment.denied
      ? { needsConfirmation: false, reason: 'Denylist — loop chặn cứng, không hỏi duyệt.' }
      : decideConfirmation(policy, assessment);
    const result = {
      tool,
      args,
      risk: assessment,
      policy,
      needsConfirmation: decision.needsConfirmation,
      reason: decision.reason,
    };
    if (asJson) {
      out(result, '');
    } else {
      const lines = [
        `tool: ${tool}`,
        `risk: ${assessment.level} (${assessment.score}/100)`,
        ...assessment.reasons.map((r) => `  - ${r}`),
        ...(assessment.matchedRuleIds.length > 0 ? [`rules: ${assessment.matchedRuleIds.join(', ')}`] : []),
        ...(assessment.denied
          ? ['BỊ CHẶN (denylist — loop chặn cứng, tool sẽ không chạy)']
          : [
              `policy: ${policy} → ${decision.needsConfirmation ? 'CẦN DUYỆT' : 'chạy ngay không hỏi'}`,
              `  ${decision.reason}`,
            ]),
      ];
      out(result, `${lines.join('\n')}\n`);
    }
    return 0;
  }

  if (sub === 'rules') {
    if (group === 'list') {
      const rules = store.listRules();
      const payload = {
        file: store.path,
        rules,
        disabledBuiltinRuleIds: store.listDisabledBuiltinRuleIds(),
      };
      if (asJson) {
        out(payload, '');
      } else {
        const lines = [`risk rules (${store.path ?? 'chỉ trong bộ nhớ'}): ${rules.length} rule custom`];
        for (const r of rules) {
          lines.push(`  ${r.id} [${r.level} ${r.score}] ${r.description}`);
        }
        const disabled = store.listDisabledBuiltinRuleIds();
        if (disabled.length > 0) lines.push(`built-in đã tắt: ${disabled.join(', ')}`);
        out(payload, `${lines.join('\n')}\n`);
      }
      return 0;
    }
    if (group === 'add') {
      const id = typeof flags['id'] === 'string' ? flags['id'].trim() : '';
      const level = typeof flags['level'] === 'string' ? flags['level'].trim() : '';
      const scoreRaw = typeof flags['score'] === 'string' ? Number(flags['score']) : NaN;
      const description = typeof flags['description'] === 'string' ? flags['description'].trim() : '';
      if (!id || !description) fail('risk rules add cần --id <id> --description <text>.');
      if (level !== 'low' && level !== 'medium' && level !== 'high') {
        fail('risk rules add cần --level low|medium|high.');
      }
      if (!Number.isFinite(scoreRaw) || scoreRaw < 0 || scoreRaw > 100) {
        fail('risk rules add cần --score 0–100.');
      }
      const rule: RiskRule = {
        id,
        description,
        level,
        score: Math.floor(scoreRaw),
        ...(typeof flags['tool'] === 'string' && flags['tool'].trim() ? { tool: flags['tool'].trim() } : {}),
        ...(typeof flags['tool-pattern'] === 'string' && flags['tool-pattern'].trim()
          ? { toolPattern: flags['tool-pattern'].trim() }
          : {}),
        ...(typeof flags['args-pattern'] === 'string' && flags['args-pattern'].trim()
          ? { argsPattern: flags['args-pattern'].trim() }
          : {}),
        ...(typeof flags['args-key'] === 'string' && flags['args-key'].trim()
          ? { argsKey: flags['args-key'].trim() }
          : {}),
      };
      try {
        const saved = store.addRule(rule);
        out({ ok: true, rule: saved }, `Đã lưu rule "${saved.id}" [${saved.level} ${saved.score}].\n`);
      } catch (err) {
        fail(`Không lưu được rule: ${err instanceof Error ? err.message : String(err)}`);
      }
      return 0;
    }
    if (group === 'remove') {
      const id = typeof flags['id'] === 'string' ? flags['id'].trim() : '';
      if (!id) fail('risk rules remove cần --id <id>.');
      const removed = store.removeRule(id);
      out({ ok: removed, id }, removed ? `Đã xoá rule "${id}".\n` : `Không có rule "${id}".\n`);
      return 0;
    }
    fail('risk rules cần subcommand: list | add | remove.');
    return 1;
  }

  if (sub === 'allow' || sub === 'deny') {
    const action = group;
    const entry = positional[1];
    if (action !== 'add' && action !== 'remove') {
      fail(`risk ${sub} cần add|remove: open-bot risk ${sub} add <entry>.`);
    }
    if (!entry) fail(`risk ${sub} ${action} cần <entry> (tool hoặc tool:regex).`);
    try {
      const changed =
        sub === 'allow'
          ? action === 'add'
            ? store.addAllowlist(entry)
            : store.removeAllowlist(entry)
          : action === 'add'
            ? store.addDenylist(entry)
            : store.removeDenylist(entry);
      out(
        { ok: true, changed, list: sub, entry },
        changed
          ? `Đã ${action === 'add' ? 'thêm vào' : 'xoá khỏi'} ${sub}list: ${entry}\n`
          : `Không đổi (${entry} đã ${action === 'add' ? 'có trong' : 'không có trong'} ${sub}list).\n`,
      );
    } catch (err) {
      fail(`${sub}list: ${err instanceof Error ? err.message : String(err)}`);
    }
    return 0;
  }

  if (sub === 'budget') {
    const history = new ConversationBudgetHistory(dataDir);
    const botId = typeof flags['bot'] === 'string' ? flags['bot'] : undefined;
    if (group === 'list') {
      const entries = botId ? history.listForBot(botId) : history.listAll();
      if (asJson) {
        out({ file: history.path, entries }, '');
      } else {
        const lines = [`budget history (${history.path ?? 'chỉ trong bộ nhớ'}): ${entries.length} conversation`];
        for (const e of entries) {
          const cost = e.costUsd === null ? '?' : `$${e.costUsd.toFixed(4)}`;
          lines.push(
            `  ${e.conversationId} bot=${e.botId} model=${e.model ?? '?'} tokens=${e.totalTokens} cost=${cost} status=${e.status}`,
          );
        }
        out({ entries }, `${lines.join('\n')}\n`);
      }
      return 0;
    }
    if (group === 'totals') {
      if (!botId) {
        const totals = history.totalsAll();
        out(
          { ...totals },
          `tất cả bot: ${totals.conversations} conversation, ${totals.totalTokens} token, ` +
            `cost ${totals.totalCostUsd === null ? '?' : `$${totals.totalCostUsd.toFixed(4)}`}, ` +
            `warning ${totals.warningCount}, exceeded ${totals.exceededCount}\n`,
        );
        return 0;
      }
      const totals = history.totalsForBot(botId);
      out(
        { ...totals },
        `bot ${botId}: ${totals.conversations} conversation, ${totals.totalTokens} token, ` +
          `cost ${totals.totalCostUsd === null ? '?' : `$${totals.totalCostUsd.toFixed(4)}`}, ` +
          `warning ${totals.warningCount}, exceeded ${totals.exceededCount}\n`,
      );
      return 0;
    }
    fail('risk budget cần subcommand: list | totals.');
    return 1;
  }

  fail('risk cần subcommand: check | rules list|add|remove | allow|deny add|remove | budget list|totals.');
  return 1;
}


main(process.argv.slice(2))
  .then((code) => process.exit(code))
  .catch((err: unknown) => {
    process.stderr.write(`open-bot: lỗi: ${err instanceof Error ? err.message : String(err)}\n`);
    process.exit(1);
  });
