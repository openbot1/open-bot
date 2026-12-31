# Workspace abstraction v3 (v1.03, Đội T4)

Agent code không bao giờ chạm host trực tiếp: mọi thao tác file/shell
đi qua một interface `Workspace` duy nhất, factory chọn backend local
hay container theo config. Ý tưởng học từ OpenHands V1 SDK (Workspace
package) — chỉ học ý tưởng, không copy code.

## Dùng nhanh

```ts
import { WorkspaceManager } from '@open-bot/core';

const manager = new WorkspaceManager({ rootDir: '/path/to/workspaces' });
const ws = manager.create({ id: 'demo', backend: 'local' });
const run = await ws.exec('/bin/echo', ['hello']);
ws.writeFile('notes.txt', 'hello');
const snap = ws.createSnapshot('before-refactor');
ws.restoreSnapshot(snap.id);
```

## Backend

- `local` (mặc định): `BotBoxManager` — env allow-list, timeout/cap ghi;
  `Workspace.exec` yêu cầu filesystem isolation thật: Linux `bwrap` hoặc
  macOS `sandbox-exec`. Linux `unshare` chỉ tạo user/PID namespace, không
  cô lập filesystem; chạy thường/host fallback cũng không được chấp nhận cho
  workspace commands. Nếu không có isolation hoặc backend lỗi, exec bị từ
  chối trước khi chạy lệnh thay vì âm thầm chạy trên host.
- `container`: mỗi workspace là một container docker/podman chạy nền
  (`sleep infinity`), file bind-mount vào `/workspace`, exec qua
  `docker exec` / `podman exec`, quota CPU/RAM bằng `--cpus` / `--memory`.

Không có docker/podman thì `create({ backend: 'container' })` chọn local ngay từ đầu và đánh dấu `status: degraded`; file APIs và backend local vẫn trỏ cùng một Local files directory. Tuy nhiên, `Workspace.exec()` chỉ chạy nếu local filesystem isolation thực sự có sẵn; nếu không, lệnh bị từ chối trước khi spawn (không host fallback). Với workspace đã lưu dưới backend `container`, nếu mở lại trên máy không có runtime và Local backend dùng một files directory khác, `get()` từ chối an toàn thay vì tách file-tool và exec sang hai cây dữ liệu. Cần khôi phục container runtime hoặc thực hiện migration dữ liệu tường minh trước khi mở workspace đó.

## Quota

- Ngân sách host tính bằng cùng công thức headroom của
  `compute/planner` (chừa CPU/RAM/đĩa cho host). Hết ngân sách thì
  create bị từ chối kèm lý do.
- Mỗi workspace có quota riêng (CPU/RAM/đĩa/process/write/wall/timeout)
  + cửa sổ sử dụng (mặc định 1 ngày). Exec bị từ chối trước khi spawn
  khi vượt quota cửa sổ.
- Số liệu "đang dùng" đo thật từ đĩa (`dirSizeBytes`); số đã cấp ghi
  riêng.

## Workspace execution trust boundary

Workspace commands are treated as untrusted filesystem writers. The local
backend therefore passes `requireIsolation: true`: only a filesystem boundary
(`bwrap` mount namespace or the macOS Seatbelt profile) can execute them.
The Linux `unshare` fallback is not a filesystem boundary and is reported as
`isolated: false`; plain-host fallback is refused for `Workspace.exec`.
Container workspaces use their container mount boundary.

Workspace file reads/writes/list, public usage refresh/status, snapshot create/restore, quota updates and workspace destroy are refused while a managed command is active. The exec owner has a private completion-only usage refresh after its backend settles. A process-shared registry enforces the default four-command concurrency cap across fresh `Workspace` handles and `WorkspaceManager` instances for the same persisted directory. Callers receive a retryable busy/limit error instead of racing or bypassing the workspace lifecycle guard.

Snapshot path checks defend against workspace-launched commands within these
supported isolation boundaries. They do not claim protection from another
host process running with the same OS account/administrator authority and
concurrently rewriting the manager's directories; that requires OS-level
descriptor-relative filesystem primitives beyond Node's path-based APIs.

## Snapshot / restore

Copy toàn bộ cây file + manifest sha256 từng file. Restore kiểm tra
hash trước và sau khi copy; lỗi giữa chừng thì rollback về nội dung
cũ — workspace không rơi vào trạng thái nửa-vời. Giữ tối đa 10
snapshot/workspace (prune tự động).
Manifest path được kiểm tra lại trước restore: chặn traversal, symlink và
collision theo quy tắc filesystem của nền tảng. Trên Windows, restore từ chối
tên thiết bị DOS, ký tự cấm/ADS, control character và tên kết thúc bằng dấu
chấm hoặc ASCII space; trên macOS, so sánh tên sau Unicode NFD + case-fold.
Manager root cũng được kiểm tra bằng `lstat`: manager mới từ chối khởi tạo
nếu root là symlink/không phải thư mục thường; stale handles từ chối verify,
list, create và restore snapshot nếu root bị chuyển hướng.

## Hardening (kế thừa sandbox, không phá API cũ)

`Workspace.exec` qua 3 lớp: quota cửa sổ → `WorkspaceExecGuard`
(mẫu lệnh nguy hiểm + tối đa 4 exec đồng thời + `SandboxEnforcer`
theo profile) → backend exec (timeout/cap ghi/cap output + cách ly
thật). File read/write qua `resolveWithinRoot` (chặn `..` escape và
symlink trỏ ra ngoài) + enforcer (cấm path credential dưới mọi profile).

## Layout trên đĩa

```
<root>/
  audit.log                  — audit exec của mọi workspace
  <id>/
    workspace.json           — meta (quota, usage, status; không secret)
    snapshots/<snapId>/      — snapshot.json + manifest.json + files/
  boxes/ws-<id>/workspace/   — file của workspace local (box)
  <id>/files/                — file của workspace container (bind-mount)
```

## Giới hạn còn lại

- Container backend cần image `alpine:latest` pull được; chưa kiểm
  chứng trên macOS/Windows; container không có network namespace
  riêng — egress vẫn qua gate của host.
- Giới hạn prlimit (CPU/RAM/process) của box local chỉ áp lúc tạo box;
  quota đổi sau đó vẫn được enforce ở tầng Workspace (cửa sổ + đĩa).
- Snapshot copy bằng fs (không tar) — workspace rất lớn sẽ chậm.
