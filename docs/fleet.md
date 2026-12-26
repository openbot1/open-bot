# Tầng fleet đa người dùng (đội D)

> Core của open-bot là **single-user**. Đa người dùng thật nằm ở **tầng
> fleet riêng** đặt trên core — không mở rộng core thành multi-user.
> Kết luận này lấy từ nghiên cứu OpenMausBot (xem `docs/team-b-platform.md`):
> core single-user, đa người dùng thật ở tầng fleet riêng.

## Mô hình

Một **fleet workspace** = một người dùng trong fleet:

| Thành phần | Ý nghĩa |
| --- | --- |
| 1 OS user riêng (`osUser`) | Cô lập ở mức hệ điều hành khi chạy đặc quyền (xem § Cô lập) |
| 1 service riêng | Process node chạy `serviceWorker.js`, chỉ trả lời `GET /health` |
| 1 port loopback riêng | Cấp tự động trong dải 18000–18999, kiểm tra thật là trống trước khi dùng |
| 1 thư mục riêng | `<fleetRoot>/workspaces/<id>/`, tạo với mode 0700 |
| 1 vault namespace riêng | `fleet:<workspaceId>` — secret không lẫn giữa workspace |

Fleet root mặc định: `<userData>/fleet` (desktop) hoặc `<dataDir>/fleet`
(CLI, `--data-dir` / `OPENBOT_DATA_DIR` / `~/.open-bot`).

## File layout

```
<root>/
  fleet.json        # registry workspace (ghi atomic tmp+rename, mode 0600)
  fleet.jsonl       # audit log — chuỗi hash SHA-256 (xem § Audit)
  decisions.jsonl   # decision log — chuỗi hash SHA-256
  usage.jsonl       # usage ledger (tối đa 1000 mẫu/workspace)
  workspaces/
    <id>/           # thư mục dữ liệu riêng từng workspace
```

## Thành phần (`packages/core/src/fleet/`)

- **`types.ts`** — `FleetWorkspace`, `FleetMember`, `FleetRole`
  (`admin` / `member` / `chat-only`), `FleetStatusView`, `FleetUsageSummary`,
  `FleetCapacityCheck`, `FleetDecision`. Mọi chuỗi hiển thị với người dùng
  viết tiếng Việt trước, kèm key i18n.
- **`registry.ts`** — CRUD thuần trên `fleet.json`: validate (osUser regex,
  serviceName regex, port 1024–65535 duy nhất, rootDir tuyệt đối duy nhất,
  CPU ≥ 0.5, RAM ≥ 128 MB, đĩa ≥ 1 GB), `pickFreePort` (18000–18999).
- **`audit.ts`** — chuỗi hash SHA-256 tái dùng từ `team/audit`: mỗi event
  có `seq`, `prevHash`, `hash` trên canonical JSON. `decision`/`reason`
  nằm TRONG `detail` để chuỗi hash bao phủ chúng. Quota set/remove dùng cùng `withFleetAuditTransaction` như các mutation Fleet khác: ghi
  `.requested` (cùng transactionId, actor, target và snapshot quota liên quan) + fsync
  trước khi thay thế snapshot quota bằng atomic rename; ghi `.applied` sau khi save
  thành công hoặc thử ghi `.failed` nếu callback ném lỗi. Intent remove giữ snapshot
  các giới hạn vừa bị yêu cầu xóa để vẫn điều tra được sau khi row quota biến mất.
  Mỗi lần append đều xác minh chuỗi hiện tại; nếu log hỏng, set/remove bị chặn và
  không tự động sửa log. Lock `.lock` ghi owner metadata vào claim file cùng thư mục,
  fsync rồi hard-link nguyên tử sang lock path; contender chỉ thấy lock hoàn chỉnh hoặc
  chưa có lock. Reaper marker cũng dùng owner claim atomic và lưu PID/hostname/token;
  quota set/remove dùng thêm `.mutation.lock` bao trọn read → transaction → rename.
  Nếu không ghi được pha kết thúc sau khi snapshot đã lưu, caller nhận
  outcome-unconfirmed và phải đối soát transactionId trước khi retry. Registry/member và Fleet Console
  mutations dùng `withFleetAuditTransaction` (cả sync/async): ghi `.requested` trước,
  `.applied` sau khi callback hoàn tất, hoặc `.failed` nếu callback ném lỗi; cùng một
  transactionId nối cả ba pha. `.failed` chỉ xác nhận callback ném lỗi, không chứng minh
  external side-effect đã rollback; với service process/OS action phải kiểm tra trạng thái
  runtime trước khi retry. Nếu không ghi được pha kết thúc, caller nhận trạng thái
  outcome-unconfirmed và intent còn lại để điều tra. Workspace data deletion và registry
  removal là hai giao dịch riêng để ghi nhận partial completion. Lock/reaper còn sót không
  được tự xóa theo tuổi hoặc tự thu hồi khi metadata mơ hồ; chỉ được xử lý thủ công sau
  khi dừng mọi Desktop/CLI writer dùng cùng Fleet root và xác nhận owner process đã chết. Nếu ghi snapshot thất bại,
  audit giữ lại intent chưa hoàn tất, còn quota cũ vẫn nguyên vẹn. `verifyFleetAuditLog` / `verifyFleetDecisionLog` trả
  `{ ok, checked }` hoặc `{ ok: false, badLine, reason }`.
- **`capacity.ts`** — tái dùng `probeMachine` + `resolvePlannerPolicy` +
  `isHostBusy` của `compute`: cùng công thức reserve với `planComputers`
  (CPU chừa `min(max(total-1,0), max(2, ceil(total*0.25)))` core; RAM chừa
  `max(2 GB, 25% tổng)` nhưng không quá nửa RAM trống; đĩa chừa 5 GB).
  Từ chối kèm lý do (`not-enough-cpu` / `not-enough-ram` /
  `not-enough-disk` / `too-many-workspaces`, mặc định tối đa 8 workspace).
  Workspace `suspended` không tính vào ngân sách đã cấp.
- **`isolation.ts`** — `resolveFleetWorkspacePath` (chống `..` và symlink
  trỏ ra ngoài bằng `realpath`, fail-closed), `readWorkspaceFile` /
  `writeWorkspaceFile` (ghi atomic), `assertWorkspaceRootInsideFleet`,
  `fleetVaultNamespace` / `fleetVaultKey`, `probeOsUser` (`id -u`),
  `getOsUserUid`, `resolveIsolationLevel`.
- **`service.ts` + `serviceWorker.ts`** — vòng đời service: spawn
  `process.execPath` + worker (detached process group trên POSIX, env chỉ
  `PATH` + token, `uid` khi ở mức `os-user`); chờ ready bằng poll
  `/health` tối đa 10s; stop SIGTERM cả group, chờ 5s rồi SIGKILL
  (Windows: `taskkill /T /F`); restart = stop + start (token mới);
  tự restart khi service đang chạy chết bất ngờ (backoff 200ms/1s/3s,
  **tối đa 3 lần tính từ lần chạy đầu**, rồi state `error`).
- **`usage.ts`** — đo thật: CPU/RSS từ `/proc/<pid>/stat` và
  `/proc/<pid>/status` (chỉ Linux, còn không thì `null`); đĩa bằng cộng
  dồn file (không theo symlink, giới hạn 20.000 file, vượt thì `null`).
  Prune lười khi > 5000 dòng.
- **`manager.ts`** — `FleetManager` điều phối toàn bộ: create (kiểm tra
  sức chứa trước — không đủ thì ghi decision `deny` + throw, không tạo
  gì; cấp port tự động + kiểm tra port thật sự trống; tạo thư mục 0700),
  rename/remove (service phải dừng trước; `deleteData` chỉ xoá khi thư
  mục nằm trong fleet root), suspend/activate, members (add/remove/
  set-role), start/stop/restart/health (cập nhật registry pid/state),
  getStatus/listFleet (kiểm tra liveness của pid đã lưu — không báo
  chạy khi process đã chết), usage, verify/list audit + decisions,
  read/write file qua isolation (vi phạm bị chặn thì ghi audit
  `file.read-denied` / `file.write-denied`).

## Cô lập — mức nào là thật?

| Mức | Điều kiện | Ý nghĩa |
| --- | --- | --- |
| `os-user` | Không phải Windows + **đang chạy đặc quyền (root)** + OS user tồn tại | Service spawn với `uid` của OS user đó |
| `directory` | Còn lại | Thư mục riêng + port riêng + vault namespace riêng (không cách ly UID) |

**Không bao giờ báo cao hơn thực tế**: `resolveIsolationLevel` trả mức
thật kèm lý do (vd "chưa chạy đặc quyền"). Trên máy dev chạy không
phải root, mọi workspace đều ở mức `directory` — đó là trạng thái đúng,
không phải lỗi. Windows: chưa hỗ trợ kiểm tra/spawn với OS user khác.

Đọc chéo giữa workspace bị chặn ở tầng đường dẫn (test chứng minh:
`../`, đường dẫn tuyệt đối của workspace khác, symlink trỏ ra ngoài
đều throw). Vault tách theo namespace `fleet:<id>`.

## Bảo mật

- **Loopback-trust**: service chỉ bind `127.0.0.1`, không bao giờ
  expose port ra ngoài. Health check cần `Authorization: Bearer <token>`
  (token 32 byte ngẫu nhiên, tạo lúc start, chỉ giữ trong bộ nhớ);
  không token → 401, token sai → 401, route khác → 404.
- **Token không bao giờ ghi ra đĩa.** Hệ quả: process khác (vd CLI)
  không health-check được service do desktop start — dùng
  `fleet status` (kiểm tra pid còn sống) thay thế. Sau khi app khởi
  động lại, service được coi là `stopped` cho tới khi start lại
  (registry chỉ giữ trạng thái đã persist).
- **Audit hash chain không phải chữ ký chống quản trị viên máy chủ**: chuỗi phát hiện
  sửa file nếu hash không được tính lại; người có quyền ghi toàn bộ data directory
  vẫn có thể dựng lại chuỗi. Các desktop/CLI writer hợp tác dùng file lock để
  tuần tự hóa append và mutation; lock không ngăn một tiến trình độc hại bỏ qua API.
- **MCP server sau này KHÔNG expose** duyệt/xoá/credential/vòng đời
  computer (nguyên tắc từ nghiên cứu OpenMausBot).
- Secret không bao giờ copy toàn bộ `process.env` của host; env của
  service chỉ có `PATH` + token.

## Đối soát giao dịch audit

Một giao dịch bình thường có các event cùng `detail.transactionId`:
`.requested` trước mutation và một event kết thúc `.applied` hoặc
`.failed`. `.failed` chỉ có nghĩa callback đã ném lỗi; nó **không chứng minh**
mọi external side effect đã được rollback.

Khi caller trả `outcome-unconfirmed`, hoặc khi log có `.requested` nhưng
chưa có event kết thúc:

1. **Không retry tự động và không chạy lại mutation**. Ghi lại transaction ID,
   actor, action, target và thời điểm; tìm toàn bộ event có cùng transaction ID.
2. Xác minh hash chain còn hợp lệ trước khi kết luận về audit. Nếu chain hỏng,
   dừng mutation và giữ nguyên log để điều tra; không tự sửa hoặc viết lại hash.
3. Đối chiếu `detail` với trạng thái lưu thật: workspace/member trong
   `fleet.json`, người dùng trong `fleet-users.json`, quota trong
   `fleet-quotas.json`; với service, kiểm tra registry PID, process identity
   và health endpoint. Không chỉ dựa vào event `.failed` để suy ra process đã dừng.
4. Nếu trạng thái và audit không thể xác định nhất quán, giữ giao dịch ở trạng thái
   unresolved và chuyển maintainer xử lý. **Không tự ghi event `.applied`/`.failed`**
   để “đóng” giao dịch: chưa có lệnh auto-reconcile/replay được hỗ trợ.
5. Với file `.lock` còn sót, đọc PID/metadata nhưng không kết luận stale chỉ từ
   PID hoặc timestamp. Xác minh không còn desktop/CLI writer đang hoạt động và
   kiểm tra process command line trước khi xóa thủ công; sau đó xác minh lại hash
   chain. Không tự động xóa lock.

Quy trình này là hướng dẫn điều tra thủ công, không phải crash-recovery protocol
tự động. Một transaction chưa có terminal event vẫn phải được báo là unresolved.


### Khôi phục lock còn sót sau crash

Các phiên bản hiện tại ghi owner JSON gồm `pid`, `hostname`, `token` và `acquiredAt` vào cả `fleet.jsonl.lock` lẫn `fleet.jsonl.lock.reaper`. File lock chỉ xuất hiện sau khi metadata đã được fsync và hard-link nguyên tử. Nếu process chết giữa lúc giữ reaper lease, writer mới sẽ fail-closed và timeout; không có auto-reaper theo PID/tuổi vì hai contender có thể xóa nhầm lease mới.

1. Dừng tất cả Open Bot Desktop và CLI process đang dùng cùng Fleet root trên máy đó; không chỉ đóng UI nếu CLI/service worker còn sống.
2. Đọc JSON trong `fleet.jsonl.lock.reaper` (nếu tồn tại) và `fleet.jsonl.lock`; xác minh `hostname` là host hiện tại. Xác minh PID tương ứng không còn tồn tại: POSIX dùng `kill -0 <pid>` (permission-denied nghĩa là process vẫn sống); Windows dùng `Get-Process -Id <pid>` và chỉ coi PID vắng mặt khi lệnh xác nhận không tìm thấy process. Nếu host khác, process tồn tại, metadata lỗi hoặc không chắc chắn, không xóa file và chuyển maintainer xử lý.
3. Chỉ sau khi mọi writer đã dừng và owner PID được xác minh đã chết, xóa reaper marker còn sót; nếu lock file owner cũng đã chết thì xóa đúng lock file đó. Không xóa `.claim-*` trừ khi mọi writer đã dừng; claim file không phải lock đang hoạt động.
4. Kiểm tra các file `.stale-*` để bảo toàn bằng chứng trước khi dọn, sau đó chạy verify audit/decision chain. Nếu chain không hợp lệ hoặc transaction còn unresolved, giữ nguyên log và đối soát theo quy trình phía trên trước khi bật lại writer.

Marker dạng **directory** là di sản của phiên bản lock cũ; nó không có owner metadata. Với legacy marker, chỉ có thể xử lý sau khi dừng và xác minh không còn bất kỳ writer nào trên Fleet root; không suy luận owner từ mtime.

Quy trình này là manual crash recovery, không phải tự động. Khi còn bất kỳ nghi ngờ nào, giữ lock và fail-closed.

## Dùng qua UI

Sidebar → **Fleet** (🚢). Màn hình liệt kê workspace (trạng thái
service, port, OS user, mức cô lập, CPU/RAM/đĩa đã cấp, mức dùng đo
được, thành viên), tạo mới (kèm nút kiểm tra sức chứa trước), start /
stop / restart, suspend / activate, xoá (tuỳ chọn xoá cả thư mục dữ
liệu), đo mức dùng, và dòng trạng thái verify audit + decision log.
Key i18n `fleet.*` + `sidebar.fleet` ở cả 6 locale (vi/en/zh/ja/es/fr).

## Dùng qua CLI

```sh
open-bot fleet list [--json]
open-bot fleet create --name alice --os-user alice [--cpu 1] [--ram-gb 1] [--disk-gb 10] [--json]
open-bot fleet status <id> [--json]
open-bot fleet start|stop|restart|suspend|activate <id> [--json]
open-bot fleet remove <id> [--delete-data] [--json]
open-bot fleet capacity [--cpu 1] [--ram-gb 1] [--disk-gb 10] [--json]
open-bot fleet audit [--json]        # verify + 20 sự kiện gần nhất
open-bot fleet decisions [--json]    # verify + 20 quyết định gần nhất
open-bot fleet usage <id> [--json]   # đo + ghi 1 mẫu mức dùng
open-bot fleet add-member <id> --user <userId> --role <admin|member|chat-only> [--json]
open-bot fleet remove-member <id> --user <userId> [--json]
open-bot fleet set-role <id> --user <userId> --role <admin|member|chat-only> [--json]
```

`start`/`restart` để service chạy tiếp sau khi CLI thoát (spawn
detached). `stop` dùng pid đã lưu trong registry nên dừng được service
do desktop start (cross-process, có test). Exit code: 0 = xong,
1 = lỗi / không đủ sức chứa / audit verify lỗi.

## IPC (`fleet:*`, desktop)

`fleet:list`, `fleet:status`, `fleet:create`, `fleet:remove`,
`fleet:rename`, `fleet:suspend`, `fleet:activate`, `fleet:start`,
`fleet:stop`, `fleet:restart`, `fleet:health`, `fleet:capacity`,
`fleet:audit`, `fleet:audit-verify`, `fleet:decisions`,
`fleet:decisions-verify`, `fleet:usage`, `fleet:record-usage`,
`fleet:add-member`, `fleet:remove-member`, `fleet:set-member-role`.
Preload expose cả kênh `fleet:*` lẫn alias camelCase (`listFleet`,
`createFleetWorkspace`, …). Actor ghi audit = OS user đang chạy app.
Service dừng toàn bộ ở `before-quit`.

## Giới hạn còn lại (trung thực)

- OS-user isolation cần chạy đặc quyền; trên máy user thường chỉ có
  mức `directory` (đúng thiết kế, không phải bug).
- Windows: spawn với `uid` khác chưa hỗ trợ; đo CPU/RSS chỉ có trên
  Linux (còn không thì `null`, chỉ còn đĩa).
- CLI không health-check được service do process khác start (token
  chỉ trong bộ nhớ của process đã start) — dùng `fleet status`.
- Audit chain không chống được kẻ sửa file rồi tính lại hash; giả
  định một writer duy nhất.
- Chưa có: tạo OS user tự động (cần quyền admin, phải làm tay),
  giới hạn tài nguyên thật theo workspace (cgroup — mới chỉ có ở tầng
  máy-tính-bot), quota đĩa enforce, UI quản lý thành viên (IPC + CLI
  đã có `add-member` / `remove-member` / `set-role`, UI sẽ thêm sau).
- VM thật cho workspace: chưa có — fleet hiện dùng service process
  trên host (box → container → VM là thang của tầng máy-tính-bot,
  xem `docs/team-b-platform.md`).


Nếu tiến trình chết giữa pha requested và applied/failed, intent còn lại là trạng thái unresolved. Nếu append cuối bị partial/fsync lỗi làm hỏng JSONL, append/read/verify tiếp theo sẽ fail-closed; không tự động cắt dòng hay tính lại hash. Operator phải giữ bản sao log, xác nhận không còn writer/lock owner, rồi thực hiện quy trình repair có kiểm tra thủ công. Nếu mutation và event `.applied` đã ghi/fsync nhưng việc đóng/xóa lock thất bại, API trả lỗi rõ `Fleet mutation already applied`; không retry trước khi đọc event transaction tương ứng. Chỉ xóa lock còn sót sau khi xác nhận PID/owner không còn writer đang hoạt động.

FleetManager workspace removal and optional directory cleanup share one audit transaction/lock. When `deleteData` is requested, the registry row is first changed to `suspended` while the lock is held, then the directory is removed, and only after successful cleanup is the row deleted. If recursive cleanup fails part-way, the row remains suspended and registered; this reserves the workspace ID/root, prevents service start or reuse of a partially deleted directory, and allows an operator to inspect/recover and retry removal. When a legacy registry stores the final workspace root as a symlink or Windows junction, cleanup first checks for an existing stable sibling quarantine marker derived from the normalized alias path, then atomically reserves that marker directory with no-overwrite `mkdir` and renames the alias entry into it. Only an entry that is still a symlink/junction is unlinked (POSIX) or removed with `rmdir` (Windows); a regular file/directory is preserved inside the quarantine marker and the workspace remains suspended for manual recovery. The original alias path is checked again after quarantine cleanup; if another writer recreated it, the workspace remains suspended rather than releasing its ID. If the process crashes while the marker exists, retries fail closed before deleting the canonical data root; an operator must inspect and resolve the stable quarantine directory before retrying. Before deleting a root, the manager also checks every other registered workspace's canonical root and refuses recursive cleanup if any legacy parent/child or symlink overlap exists, preserving the other workspace's data. When `deleteData` is false, the directory is intentionally retained; a later workspace create now rejects a non-empty unregistered root instead of silently adopting the previous workspace's files or secrets. Move/archive or explicitly remove retained contents before reusing that path. Workspace roots are checked against the real Fleet root by resolving the nearest existing ancestor before appending missing path segments, and are revalidated under the audit transaction immediately before create/cleanup; a symlinked parent that points outside Fleet is rejected even when the final directory does not exist. Cross-process `stopByPid` also verifies the persisted PID's command line matches the configured `serviceWorker.js` and exact workspace ID before sending a signal; if identity cannot be read or does not match on the native OS, it fails closed.
