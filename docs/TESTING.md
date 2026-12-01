# Build, testing and production verification

Cập nhật: 02/12/2026, 00:01 +07. Yêu cầu runtime/build: Node.js 24+ và npm.

## Snapshot production và trạng thái gate hiện tại

- Public GitHub `main`: **`75ccf14b58e6c6caaaa4d8c92e1c22e96b2a70bc`**. Maintainer-reported local `main`: **`5ee33a1c6e87a25bbb12a45b144bc3fc3acd85ef`**; hai snapshot được báo cáo đồng bộ nội dung.
- GitHub có **31 PR đang mở; cả 31 đều Draft + HOLD; 0 land-ready**. Không coi thay đổi ở PR là đã land cho tới khi nó nằm trên đúng commit của `main`.
- GitHub Releases API hiện trả về **0 published releases**. Chưa có artifact phát hành được xác nhận qua release công khai.
- Release gate: **HOLD**. Không publish nếu full-suite trên đúng SHA còn fail, thiếu bằng chứng artifact, thiếu signing/notarization hoặc thiếu đối chiếu bytes.
- Updater hiện là check + thông báo + mở trang download thủ công; chưa tự tải, verify và cài đặt trong app.

## CI evidence hiện tại — PR #85

PR #85 (`1b0a27968f5d5aa44df228164afa17daaf9c13b6`) là thử nghiệm chia full suite thành bốn shard trên Ubuntu/Windows/macOS. Tại snapshot 02/12/2026 00:01 +07, hai workflow run (pull_request và push) có **30 check-runs: 6 success, 9 failure, 3 cancelled, 2 in progress, 10 queued**.

| Shard / job | Kết quả và bằng chứng |
|---|---|
| Ubuntu 1/4 | 27 test fail: 7 computer-use test không có `xdotool`; thiếu ImageMagick `import`, `ffmpeg`; 12 office-document fixture không tồn tại trong checkout; phần còn lại gồm lỗi CLI doctor trên tmpfs và assertion khác |
| Ubuntu 3/4 | 8 test fail: 7 computer-use test thiếu `xdotool`; 1 lỗi DNS của WebVoyager fixture |
| Windows 1/4 | 139 test fail; log cho thấy nhóm quyền file/EPERM, POSIX mode/path, lệnh Linux, timeout/child-process và file/binary thiếu |
| Windows 3/4 | 115 test fail; phần lớn là assertion/behavior hỗn hợp, cùng các lỗi quyền file, POSIX assumptions, timeout, binary và DNS |
| Ubuntu 2/4 | Success trong cả hai workflow run |
| Windows + Ubuntu platform smoke | Success trong cả hai workflow run |
| Windows 2/4 | Còn in progress tại thời điểm snapshot; không được tính là pass |
| macOS full-suite shards + platform smoke | Queued; không được tính là pass |

**Phân loại:** thiếu `xdotool`, ImageMagick, `ffmpeg` và office fixtures là lỗi chuẩn bị môi trường/fixture của CI, không tự chứng minh regression sản phẩm. WebVoyager DNS là lỗi fixture mạng riêng. Windows full-suite đỏ trên diện rộng do test suite hiện chứa giả định POSIX/X11, quyền file, shell và process semantics chưa portable; tuy nhiên nhóm assertion/behavior còn lại không thể tự động quy hết cho môi trường và cần được phân loại khi có môi trường kiểm thử phù hợp. Build và typecheck đã pass ở các shard đỏ; failure nằm ở bước test.

### Các slice CI đang chờ xác minh

- **PR #87** — giới hạn authoritative full-suite shards về Linux và giữ platform smoke trên Ubuntu/Windows/macOS. Đây là containment để CI phản ánh đúng phạm vi hỗ trợ hiện tại, không phải tuyên bố đã sửa Windows/macOS portability. Draft + HOLD, chưa land.
- **PR #88** — cài Linux host tools `xdotool`, ImageMagick và `ffmpeg`. Draft + HOLD, chưa land; commit dùng `[skip ci]`, nên không có check-run trên PR head. PR này không xử lý office fixtures hoặc DNS.
- Office fixture generator `tests/fixtures/gen-office-v087.py` tồn tại nhưng các file PDF/DOCX/XLSX sinh ra không có trong checkout. Đây là slice riêng; không gộp nó vào PR #88.
- Không dùng platform smoke success để kết luận full suite đã pass; không dùng job queued/cancelled/in-progress làm bằng chứng pass.

## Single source of truth — app version

- Trường `version` trong root `package.json` là **nguồn version sản phẩm duy nhất**.
- Version trong `apps/*/package.json`, `packages/*/package.json` và các workspace entries của `package-lock.json` là generated/synchronized npm metadata mirrors, không phải nguồn version độc lập.
- Chạy `npm run version:sync` để đồng bộ metadata; `npm run version:check` phải pass trước khi release/tag.

## Single source of truth — app version## Single source of truth — app version

- Trường `version` trong root `package.json` là **nguồn version sản phẩm duy nhất** và là nơi duy nhất được sửa khi đổi release version.
- Version trong `apps/*/package.json`, `packages/*/package.json` và các workspace entries của `package-lock.json` là generated/synchronized npm metadata mirrors, không phải nguồn version độc lập.
- Chạy `npm run version:sync` để đồng bộ metadata; `npm run version:check` phải pass trước khi release/tag.
- PR #30 chuẩn hóa runtime consumers qua các generated `APP_VERSION` modules lấy từ root version và đã land trên local main tại `1fe41d25`. Sau thay đổi này, không tạo thêm literal product-version ở runtime và không sửa generated module thủ công. Public GitHub `main` chưa có commit local này cho tới khi snapshot được đẩy.

```bash
npm run version:sync
npm run version:check
```

## Release gate sequence và thứ tự phụ thuộc

Các PR tài liệu dưới đây vẫn là Draft/HOLD; chúng xác định acceptance/evidence, không tự tạo artifact hoặc thực hiện signing:

1. **Snapshot/preflight — #67 → #68 → #69.** Hoàn tất reconciliation, immutable release-candidate freeze và exact-SHA CI evidence trước khi chọn source candidate.
2. **S7 Drift-26 — BLOCKED.** Cần actual bytes/manifest được đối chiếu; không thay bằng mô tả hoặc snapshot cũ.
3. **S3 signing/notarization — #70.** Chạy native macOS Developer ID signing + notarization/stapling và Windows Authenticode trên host tương ứng. Cần publisher identity/certificate và Apple Developer credentials thật từ maintainer; không đưa secrets vào repo. Linux AppImage phải được ghi rõ unsigned.
4. **Updater + post-artifact evidence — #71 → #72.** Kiểm tra track discovery/manual handoff trên published release, sau đó thu thập evidence trên đúng artifact. Đây vẫn là updater check-and-manual-download; auto-install không được tuyên bố đã có.
5. **S8 native artifact acceptance — #75.** Thu thập artifact theo OS/architecture, native signature/Gatekeeper/notary evidence và SHA-256 của đúng bytes.
6. **S9 secure updater installation — #76.** Chỉ chấp nhận khi có implementation và kiểm thử cài đặt an toàn thực tế; tài liệu acceptance không thay thế implementation.
7. **Final dossier — #62.** Chỉ hoàn thiện sau khi các gate trước có evidence đầy đủ, exact-SHA CI xanh, bytes đã reconcile và reviewer/publisher phê duyệt.
8. **README/TESTING + release docs.** Đồng bộ mô tả sản phẩm với trạng thái đã được chứng minh; không ghi một PR Draft là tính năng đã phát hành.

## Cài đặt dependencies, build và typecheck## Cài đặt dependencies, build và typecheck

Yêu cầu: Node.js 24+ (khớp CI và `packages/core/package.json` engines) cùng npm. Tại repository root:

```bash
npm ci
npm run version:sync
npm run version:check
npm run build
npm run typecheck
```

Root scripts trong `package.json` thực hiện build/typecheck theo thứ tự core → tools → desktop → CLI. Lệnh tương đương từng workspace:

```bash
npm run build --workspace=@open-bot/core
npm run build --workspace=@open-bot/tools
npm run build --workspace=@open-bot/desktop
npm run build --workspace=@open-bot/cli

npm run typecheck --workspace=@open-bot/core
npm run typecheck --workspace=@open-bot/tools
npm run typecheck --workspace=@open-bot/desktop
npm run typecheck --workspace=@open-bot/cli
```

Root `prebuild` và `pretypecheck` tự gọi `version:sync`; chạy lệnh sync/check tường minh giúp chứng minh manifest/lockfile đồng bộ và tránh dựa vào lifecycle hook một cách ngầm định. Desktop workspace cũng có prebuild/predist sync.

## Full-suite test gate

Root `npm test` gọi `node --test` cho toàn bộ test suite. Trên Linux, nhóm computer-use/X11 cần virtual display:

```bash
xvfb-run -a npm test
```

Trên Windows/macOS có thể chạy `npm test` để tiếp tục điều tra portability, nhưng kết quả hiện tại không phải release evidence xanh: PR #85 đã cho thấy nhiều test giả định POSIX/X11 hoặc hành vi process/quyền file riêng của Linux. Không tắt hoặc bỏ qua test chỉ để tạo trạng thái xanh.

**Điều kiện land/release vẫn là 0 test fail trên đúng SHA dự định phát hành.** Ghi nguyên văn summary runner, số pass/fail/skipped, OS, Node/npm version, thời điểm và exact commit SHA. Test skipped phải có lý do; không diễn giải skip thành pass.

Trước full suite, chạy focused regression tests cho đúng lát cắt PR bằng `node --test <test-file...>`. Với platform boundary, chạy:

```bash
npm ci
npm run build
node --test tests/platform.test.mjs
```

## GitHub Actions CI

Workflow trên public `main` tại snapshot này vẫn khai báo full-suite matrix trên Ubuntu, Windows và macOS cùng một platform smoke job cho ba OS. PR #85 là thử nghiệm sharding bốn phần trên ba OS; PR #87 đề xuất giữ full suite trên Linux cho tới khi portability được sửa. **PR #87 chưa land**, vì vậy không mô tả cấu hình đề xuất của PR như trạng thái hiện hành của `main`.

Chỉ kết luận CI xanh sau khi kiểm tra Actions/checks của **đúng PR head SHA**. Job queued, cancelled hoặc in progress không phải pass; platform smoke không thay thế full-suite gate.

## Quy trình kiểm chứng PR do ChatGPT tạo## Quy trình kiểm chứng PR do ChatGPT tạo

ChatGPT hỗ trợ đọc/sửa source và mở PR qua GitHub, nhưng môi trường tác giả **không clone checkout, không chạy build, typecheck, unit test hoặc full suite**. Mọi PR do ChatGPT tạo đều phải được Muse độc lập kiểm chứng trên đúng head SHA trước khi land.

Muse cần:
1. Xác nhận PR head SHA/base branch và đọc toàn bộ diff; không tin test claims chưa có runner output.
2. Chạy `npm ci`, `npm run version:check`, `npm run build`, `npm run typecheck`.
3. Chạy focused regression tests liên quan đúng scope.
4. Chạy full-suite gate theo OS ở trên và ghi nguyên bản output summary (yêu cầu 0 fail).
5. Với PR ảnh hưởng platform, xác minh platform test và runtime trên OS đích khi phù hợp; kiểm tra GitHub Actions của đúng SHA.
6. Báo cáo SHA, OS, Node/npm versions, commands, thời điểm, pass/fail/skip và mọi giới hạn trước khi maintainer quyết định land.

Không mark PR là ready, không merge và không mô tả PR là verified chỉ vì code đã được soạn hoặc Draft PR đã mở.

## Release readiness và ranh giới ngoài scope

Quy trình packaging/tag/signing/notarization/GitHub Releases nằm trong [docs/RELEASING.md](RELEASING.md). Source build/test gate không thay thế signing, notarization hoặc kiểm thử artifact trên OS đích. Các lát cắt updater, signing/notarizing và tài liệu release khác cần PR/gate riêng; không coi chúng đã được xác minh chỉ từ PR docs này.

- Updater hiện chỉ check release và mở trang tải thủ công; không tự download/verify/install trong app.
- macOS yêu cầu Developer ID signing + notarization; Windows yêu cầu Authenticode signing. Linux AppImage không được GPG-sign theo cấu hình hiện tại.
- Không có thao tác signing/notarizing trong quy trình PR docs này. Chỉ xác nhận artifact signed/notarized sau khi tạo và verify thật trên nền tảng tương ứng.

## Known gaps / môi trường chưa xác minh

- Self-install/update end-to-end chưa được implement; xem `docs/unbuildable-gaps-v086.md` và `docs/update-tracks.md`.
- Computer-use ngoài Linux + X11 chưa được xác minh trong môi trường tương ứng; xem `docs/unbuildable-gaps-v086.md`.
- Build target macOS/Windows không thay thế test runtime thật trên Mac/Windows.
- Provider live tests yêu cầu key/service thật; nếu thiếu key, test có thể skip. Không ghi live-provider pass dựa trên mock.
- Signing/notarization đòi certificate và secrets bên ngoài; source PR không phải signed release.
---

## Lịch sử kiểm thử cũ (chỉ tham khảo, không phải bằng chứng release hiện tại)

Các ghi chép bên dưới được giữ lại để bảo toàn bối cảnh lịch sử của repository. Mọi kết quả, test count và kết luận bên dưới thuộc checkout/ngày chạy được ghi trong từng mục; **không được dùng để khẳng định trạng thái của HEAD hiện tại hoặc CI hiện tại**.

## Smoke test agent core (mock provider + tool thật)

Script kiểm tra (tạm, lưu ở `/tmp/open-bot-smoke/mock-test.cjs`, không commit):
mock server HTTP local giả lập OpenAI `/chat/completions`.

- Vòng 1: mock trả tool call `write_file` (`hello.txt`, nội dung
  `xin chao open-bot`).
- Vòng 2: mock kiểm tra request chứa assistant message có `tool_calls` +
  message `role: tool` với `tool_call_id` khớp, rồi trả tool call `read_file`.
- Vòng 3: mock kiểm tra lại pairing, trả text cuối.
- Kết quả: **PASS** — 3 vòng, file `hello.txt` được ghi thật bằng
  `createDefaultTools()` (autoApprove true trong test) và đọc lại đúng nội
  dung, câu trả lời cuối chứa `xin chao open-bot`.

## Kiểm tra provider Anthropic + Gemini (mock server)

Script `/tmp/open-bot-smoke/provider-test.cjs`:

- Anthropic: vòng 2 gửi đúng `tool_use` (id `toolu_1`) trước `tool_result`
  với `tool_use_id` khớp và nội dung kết quả — **PASS**.
- Gemini: vòng 2 gửi đúng `functionCall` + `functionResponse` với `name`
  `read_file` và `response.result` là nội dung file — **PASS**.

## Kiểm tra BotMemory (API thật mà desktop dùng)

Script `/tmp/open-bot-smoke/websearch-test.cjs`: `saveBot`/`getBot`,
`saveMessage`/`getHistory`, `setMemory`/`getMemory`,
`createTask`/`updateTask`/`listTasks` trên DB SQLite tạm — **PASS**.

## Kiểm tra web_search (DuckDuckGo + fallback Bing)

Cùng script trên, query `open source desktop AI agent`:

- DuckDuckGo không trả kết quả dùng được trong lần chạy này → fallback Bing
  chạy và trả **8 kết quả** — **PASS** (fallback đã được chứng minh chạy).

## Smoke test desktop (Electron thật)

- `npm run build` trong `apps/desktop`: **PASS** (`dist/main/main.js`,
  `dist/main/preload.js`, `dist/renderer/index.html` đều có).
- Khởi động thật: `timeout 20 xvfb-run -a npx electron . --no-sandbox`
  (cần `--no-sandbox` vì đang chạy dưới user root; `xvfb-run` đã có sẵn
  trên máy, không cần cài thêm). App **chạy suốt 20s** tới khi bị timeout
  kill (exit 124 = bị kill, không phải crash), không có lỗi JS
  (không `Uncaught`, `TypeError`, `Cannot find module` trong log).
  Bằng chứng main process chạy thật: file `settings.json` được tạo ở
  `~/.config/@open-bot/desktop/` với bot mặc định `Trợ lý` (xai, grok-4.7)
  và Local Storage/Cache của renderer được tạo.
- Log chỉ có nhiễu môi trường VM: lỗi kết nối D-Bus (không có system bus),
  lỗi khởi tạo GPU, và `FATAL: Failed to shutdown` lúc bị SIGTERM kill —
  không phải lỗi của app.

## Kiểm tra v0.2 (2026-11-08)

| Lệnh | Kết quả |
| --- | --- |
| `npm run build` (root: core → tools → desktop) | PASS — exit 0 |
| `npm run typecheck` (root) | PASS — 0 lỗi |
| `npm test` (root, `node --test`) | PASS — **111/111 test, 0 fail** (i18n 12, MCP 12, planning 5, subagent 8, tools-code 14, integration 6, agent-marketplace 9, plugins 10, mcp-marketplace-team 14, coordinator 11, daemon 10) — cập nhật 2026-11-08, v0.3 wave 2 hoàn tất |
| Electron-coordinator e2e (`/tmp/open-bot-smoke/electron-coordinator-test.cjs`, chạy bằng binary Electron dưới xvfb) | PASS — coordinator spawn từ trong Electron (env `ELECTRON_RUN_AS_NODE=1`), ping/pong, 48 tool, approval round-trip, file ghi đúng, history lưu đúng |
| Ollama e2e qua coordinator (`/tmp/open-bot-smoke/ollama-coordinator-e2e.mjs`, model local thật qwen2.5:0.5b) | PASS — chat tiếng Việt đúng, tool task ghi đúng `hello-ollama.txt` với nội dung `xin chao ollama`, history lưu đúng |
| Electron-daemon e2e (`/tmp/open-bot-smoke/electron-daemon-test.cjs`, chạy bằng binary Electron dưới xvfb) | PASS — daemon cháu của Electron (lazy, `running:false` trước khi dùng shell), shell_exec qua daemon ra đúng `hello-electron-daemon` + `exit code: 0`, `daemonStatus` báo `running:true` + pid |
| Ollama shell e2e qua coordinator + daemon (`/tmp/open-bot-smoke/ollama-shell-e2e.mjs`, model local thật qwen2.5:0.5b) | PASS — model gọi đúng `shell_exec` (`echo xin chao`), kết quả về đúng qua daemon, model trả lời tiếng Việt đúng, `daemonStatus` running |
| Mock smoke test v0.1 (`/tmp/open-bot-smoke/mock-test.cjs`, `provider-test.cjs`) | PASS — không regression sau thay đổi loop v0.2 |
| Desktop xvfb 25s (`electron --no-sandbox`) | PASS — chạy suốt 25s tới khi bị timeout kill (exit 124), không lỗi JS |

### End-to-end với model local thật (Ollama, lần đầu có provider thật)

- Cài Ollama 0.40.15 (`/usr/local/bin/ollama`, cần `zstd` để giải nén
  installer); `ollama pull` bị lỗi TLS qua egress proxy của VM nên đã
  tải GGUF trực tiếp từ Hugging Face (`Qwen2.5-0.5B-Instruct-GGUF`,
  q4_k_m, 468 MB) rồi `ollama create qwen2.5:0.5b` từ Modelfile.
- **Phát hiện thật:** lần chạy đầu lỗi HTTP 400 — 48 tool definitions
  chiếm 5.562 token, vượt context mặc định 4.096 token của Ollama.
  Đã sửa bằng `PARAMETER num_ctx 16384` trong Modelfile rồi tạo lại
  model; sau đó chạy lại thì PASS hết (xem dưới). Bài học đã ghi vào
  ARCHITECTURE.md: model context nhỏ + nhiều tool = lỗi 400.
- Script: `/tmp/open-bot-smoke/ollama-e2e.mjs` — **PASS**:
  `listModels()` trả `["qwen2.5:0.5b"]`; 48 tool được nối vào runner;
  chat thường trả lời đúng tiếng Việt ("Tôi là trợ lý AI được tạo ra
  để giúp bạn."); nhiệm vụ tool ("Tạo file hello-ollama.txt với nội
  dung 'xin chao ollama'") khiến model gọi đúng `write_file`, file được
  tạo thật với đúng nội dung, câu trả lời cuối đúng.

## Chưa kiểm chứng

- Provider cloud thật (OpenAI/Anthropic/Gemini/xAI): chưa có API key thật
  — cần Huy đưa key. Code provider đã được kiểm tra bằng mock server ở trên.
- Chat end-to-end trong UI thật (gõ tin nhắn, phê duyệt tool call, hộp
  hỏi người dùng): chưa làm — cần key thật + thao tác tay trong app.
- Chạy trên Windows/macOS: chưa test, chỉ test trên Linux VM này.

## Test flaky đã biết (v0.51)

- `tests/detected-cli-m3.test.mjs` — test `M3 opencode: abort giữa turn
  kill sạch process group (pid chết thật)`: fail 1 lần khi chạy full
  suite ở v0.50, chạy lẻ pass 3/3. Nguyên nhân: dưới tải full suite
  (nhiều file test chạy song song trên CPU chia sẻ) SIGTERM tới process
  group + thu hồi process con có thể chậm hơn 5s bình thường. Đã sửa
  v0.51: cửa sổ chờ `waitUntil(() => !isAlive(pid))` tăng 5s → 15s;
  vẫn còn sống thì ép `SIGKILL` vào cả group (chỉ POSIX) rồi đợi thêm
  5s trước khi kết luận fail. Lưu ý `isAlive()` dùng `kill(pid, 0)` nên
  process zombie chưa thu hồi vẫn tính là sống — chờ dài là để thu hồi
  kịp, không phải chỉ để kill kịp. Chứng minh: chạy file test 3 lần
  liên tiếp đều pass (xem `docs/BEYOND-ROADMAP.md` mục v0.51).

- `tests/detected-cli-m2.test.mjs` — cùng họ flake với M3: 2 test abort
  (`M2 codex` / `M2 grok: abort giữa turn kill sạch process group`) fail
  khi chạy full suite ở cuối sóng v0.51–v0.58, chạy lẻ 35/35 pass.
  Nguyên nhân giống hệt: `waitUntil` mặc định chỉ 3s, dưới tải full suite
  process cha thu hồi con chậm hơn 3s nên zombie vẫn tính là sống. Đã sửa
  (cuối sóng v0.51–v0.58): mặc định `waitUntil` trong file này tăng 3s →
  15s, và thêm helper `waitForDeath(pid)` theo đúng mẫu M3 (chờ 15s, còn
  sống thì ép `SIGKILL` vào cả process group rồi đợi thêm 5s) cho cả 6
  điểm kiểm tra "process phải chết" (abort / timeout / dispose, codex +
  grok). Lần chạy full suite đầu sau sửa này vẫn fail 1 test
  (`M2 codex` abort, hết cả 15s chờ) — chính vì vậy mới cần bước ép
  SIGKILL của `waitForDeath`, chứ chỉ tăng cửa sổ chờ là chưa đủ.

- Composio: 1 fail khi chạy chung 3 file test composio bằng một lệnh ở
  báo cáo v0.59 (mục 5), chạy riêng từng file đều xanh — KHÔNG TÁI HIỆN
  ĐƯỢC (điều tra sau v0.59, 2026-11-10). Cách tái hiện đã thử (sau khi
  `npm run build --workspace=@open-bot/core`):
  `node --test tests/composio-v057.test.mjs tests/composio-v058.test.mjs
  tests/composio-seed-v059.test.mjs` — 10 lần, lần nào cũng **31/31 pass**
  (kể cả 1 lần chạy cùng lúc với 1 CPU burner 60s: vẫn 31/31, chỉ chậm
  hơn 8,4s → 14,2s); cả 5 file composio cùng lệnh → **46/46 pass**;
  các trio khác cũng xanh (v057+v058+ipc-v057 → 30/30,
  v057+v058+live-harness-v059 → 29/29, v058+seed-v059+ipc-v057 → 29/29).
  Đã kiểm tra và LOẠI TRỪ các nguyên nhân liên file thường gặp: mock
  server nào cũng `listen(0, '127.0.0.1')` (port tạm, không cố định);
  thư mục tạm qua `mkdtempSync` (duy nhất mỗi test); `node --test` chạy
  mỗi file trong process riêng (singleton key/seed trong
  `packages/core/src/composio` không chia sẻ qua file); không có
  `setTimeout`/`waitUntil`/polling trong 3 file; timeout RPC NDJSON mặc
  định 10 phút (`DEFAULT_REQUEST_TIMEOUT_MS`, client.ts); không file nào
  chạm Ollama hay đường dẫn cố định. Giả thuyết còn lại (chưa chứng
  minh được vì báo cáo v0.59 không ghi tên test fail): nhiễu timing nhất
  thời dưới tải full suite — cùng họ với flake M2/M3 ở trên (spawn
  coordinator con + mock server chậm hơn bình thường khi CPU chia sẻ bị
  chiếm) — hoặc một worker khác rebuild `packages/core/dist` giữa lúc
  trio đang chạy (test import từ `dist`). Không có gì để sửa tận gốc
  khi chưa tái hiện được, nên KHÔNG đổi code test. Nếu fail tái xuất:
  ghi lại TÊN test + message lỗi, chạy lại trio 3 lần rồi chạy riêng
  file đó, và kiểm tra xem lúc đó có ai đang build/rebuild `dist` không.
