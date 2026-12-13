# Build, testing and production verification

Cập nhật: 02/12/2026, 22:08 +07. Yêu cầu runtime/build: Node.js 24+ và npm.

## Snapshot production và trạng thái gate hiện tại

- Public GitHub `main`: **`75ccf14b58e6c6caaaa4d8c92e1c22e96b2a70bc`**, commit message xác định snapshot local `5ee33a1c`. Maintainer-reported local `main`: **`5ee33a1c6e87a25bbb12a45b144bc3fc3acd85ef`**. Nhãn snapshot không chứng minh tree/bytes đồng nhất: Drift-26 ghi nhận 18 binary paths vắng trên public snapshot.
- GitHub có **36 PR đang mở; cả 36 đều Draft + HOLD; 0 land-ready** (maintainer-verified lúc 22:08 +07). Không coi thay đổi ở PR là đã land cho tới khi nó nằm trên đúng commit của `main`.
- GitHub Releases API hiện trả về **0 published releases**. Chưa có artifact phát hành được xác nhận qua release công khai.
- Release gate: **HOLD**. Không publish nếu full-suite trên đúng SHA còn fail, thiếu bằng chứng artifact, thiếu signing/notarization hoặc thiếu đối chiếu bytes.
- Updater hiện là check + thông báo + mở trang download thủ công; chưa tự tải, verify và cài đặt trong app.

## CI evidence hiện tại — PR #85 (đã đóng, snapshot 22:08 +07)

PR #85 head `1b0a27968f5d5aa44df228164afa17daaf9c13b6` đã **CLOSED**. Hai workflow run `46595814470` và `46595753542` có 15 job mỗi run; tổng cộng **30/30 completed = 7 success / 12 failure / 11 cancelled / 0 queued / 0 in progress**.

- Run `46595814470`: 4 success / 7 failure / 4 cancelled.
- Run `46595753542`: 3 success / 5 failure / 7 cancelled.
- Ubuntu full-suite shard 2/4 là shard duy nhất xanh ở cả hai run. Không có full-suite cross-platform PASS.
- macOS shard 4/4 job `142464522100` (run `46595814470`) thất bại ở test step; Build và Typecheck đã pass. Summary: 3.335 tests / 3.279 pass / 26 fail / 30 skipped.
- Các lỗi macOS đã được phân nhóm trong PR #89; nhóm path canonicalization có dấu hiệu mismatch fail-closed do `/tmp`→`/private/tmp` và `/var`→`/private/var`. Chưa mở fix PR vì contract cho workspace root symlink/chưa tồn tại và test matrix Linux/macOS cần được xác lập trước.
- Elevate + V4: log xác nhận assertion cwd và 7/8; chưa có stdout fake-sudo hoặc per-task V4 reward/reason. Fleet V28 tools/panels: assertion trần chưa xác định nguyên nhân. Không mở PR sửa đoán mò.

### CI candidate follow-up

- **PR #91** head `02c659aec98a1a7d556752f35362ea6d12d7d328`, Draft + HOLD. Patch và guard đều đặt `timeout-minutes: 355`; đây là đề xuất, chưa được xác minh bằng exact-head full-suite. Baseline #85 dùng 330 phút; không mô tả #91 là giữ 330.
- **PR #93** head `a1a9a5401353ed2acd40c8db7a06d25d737186fc`, Draft + HOLD, stacked trên #91. Reporter cung cấp file-level progress, không hứa xác định inner test đang chạy.
- Dynamic verification của các PR đã fetch vẫn bị execution-risk flag chặn; Muse không checkout/build/execute/import/test chúng nếu chưa có phép rõ ràng của Huy.
- Không dùng platform smoke thay full-suite; queued/cancelled/failure không phải PASS. Mọi gate phải gắn với đúng head SHA và yêu cầu 0 test fail.

## Single source of truth — app version

- Trường `version` trong root `package.json` là **nguồn version sản phẩm duy nhất**.
- Version trong `apps/*/package.json`, `packages/*/package.json` và các workspace entries của `package-lock.json` là generated/synchronized npm metadata mirrors, không phải nguồn version độc lập.
- Chạy `npm run version:sync` để đồng bộ metadata; `npm run version:check` phải pass trước khi release/tag.

## Release gate sequence và thứ tự phụ thuộc

Các PR tài liệu dưới đây là acceptance/evidence contracts; không tự tạo artifact, chạy signing hoặc cấp quyền release.

1. **Snapshot reconciliation — #67 (+ #92 đã merge vào topic branch).** #92 đã được chấp nhận vào branch #67, không phải `main`. #67 hiện Open/Draft/HOLD, head `242578cd898fb245f554afbbbaa82d04b3548702`, 9 commits; guard đã sửa vẫn cần Muse chạy trên đúng head và review độc lập trước khi xem xét landing.
2. **Immutable RC — #68.** Open/Draft/HOLD; base #67 head `242578cd898fb245f554afbbbaa82d04b3548702`, head `1c3c7f90f4a3936b5361d2e3b5d144d2bdd1ad40`, compare 1 ahead / 0 behind; 2 files, +283/−0. Chưa freeze candidate.
3. **Exact-SHA CI — #69.** Open/Draft/HOLD; base #68 head `1c3c7f90f4a3936b5361d2e3b5d144d2bdd1ad40`, head `b92b9c8f514903d495fd6b7abf79b198d21df4e0`, compare 1 ahead / 0 behind; 2 files, +231/−0. Chưa dispatch hoặc xác nhận CI.
4. **Signing/notarization contract — #70.** Open/Draft/HOLD; base #69 head `b92b9c8f514903d495fd6b7abf79b198d21df4e0`, head `20e917c79a6031297e4f941217d0335d45900c1e`, compare 1 ahead / 0 behind; 2 files, +269/−0. Execution vẫn BLOCKED vì cần publisher identity/Developer ID và credential thật của maintainer; không truy cập hoặc tạo secrets.
5. **Updater manual handoff — #71.** Open/Draft/HOLD; base #70 head `20e917c79a6031297e4f941217d0335d45900c1e`, head `bcd4eb678b7f7aa2ff498cadba532dfb14f771f3`, compare 1 ahead / 0 behind; 2 files, +229/−0. Chưa có production updater acceptance; app vẫn manual download.
6. **Post-artifact evidence intake — #72.** Open/Draft/HOLD; base #71 head `bcd4eb678b7f7aa2ff498cadba532dfb14f771f3`, head `858e1454f976db4ec2b19e436b6ac6efee9df07b`, compare 1 ahead / 0 behind; 2 files, +259/−0. Chưa có artifact/signature/provenance bundle để adjudicate.
7. **README / TESTING operational docs — #89.** Đang là slice tài liệu tiếp theo; cập nhật trạng thái 22:08 +07, CI #85 cuối cùng, chain #67→#68→#69→#70→#71→#72 và các blocker thật. #89 vẫn Draft/HOLD, không làm thay đổi runtime.
8. **S7 Drift-26 — #90 + adjudication.** BLOCKED: #90 chỉ tạo 10 office fixtures tại CI time; không khôi phục byte gốc và không tạo lại 8 EventLog PNG. Cần 18 byte binary gốc hoặc phương thức transfer được duyệt; nếu không, S7 phải ghi disposition rõ từng nhóm/path và tuyên bố không đạt byte-identical reconciliation.
9. **S8 native artifact acceptance — #75.** Draft/HOLD, hiện target trực tiếp `main`; chưa restack. Cần artifact thật, SHA-256, native signing/notarization và platform acceptance.
10. **S9 secure updater installation — #76.** Draft/HOLD, hiện target trực tiếp `main`; chưa restack. Contract không thay thế implementation và thử nghiệm cài đặt thực tế.
11. **Final Go-Live dossier — #62.** Draft/HOLD, hiện target trực tiếp `main`; chưa restack. Là gate cuối, không đủ điều kiện GO khi các evidence upstream chưa hoàn tất.

PR #75, #76 và #62 không thuộc chuỗi restack #67→#68→#69→#70→#71→#72; không thay base hoặc restack chúng trong chu kỳ này. Các PR #49–#66 vẫn bị execution-risk flag chặn dynamic verification cho tới khi Huy cấp phép rõ ràng. Không có candidate/tag/GO; không landing PR chỉ vì compare hoặc static review xanh.

## Cài đặt dependencies, build và typecheck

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

Workflow trên public `main` tại snapshot này vẫn khai báo full-suite matrix trên Ubuntu, Windows và macOS cùng một platform smoke job cho ba OS. PR #85 là thử nghiệm sharding bốn phần trên ba OS; PR #91 hiện là ứng viên hợp nhất thay #87/#88, nhưng vẫn Draft + HOLD và chưa land; public `main` vẫn giữ cấu hình hiện hành cho tới khi PR được chấp nhận và tích hợp.

Chỉ kết luận CI xanh sau khi kiểm tra Actions/checks của **đúng PR head SHA**. Job queued, cancelled hoặc in progress không phải pass; platform smoke không thay thế full-suite gate.

## Quy trình kiểm chứng PR do ChatGPT tạo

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
