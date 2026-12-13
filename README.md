# open-bot

## Trạng thái production / Production status

Cập nhật: 01/12/2026 (latest GitHub Actions job read-back). Trạng thái dưới đây phân biệt dữ liệu GitHub đã đọc lại với số liệu local do maintainer cung cấp.

- **Source identity:** GitHub `main` đã được đọc lại ở `75ccf14b58e6c6caaaa4d8c92e1c22e96b2a70bc`. Maintainer báo local `main` là `5ee33a1c` và đồng bộ với snapshot remote này; short SHA local là thông tin maintainer cung cấp, không phải kết quả suy ra từ GitHub.
- **Local full-suite evidence:** maintainer báo gate trên local `5ee33a1c` là **13,153 total / 13,150 passed / 0 failed / 3 skipped**. Đây không phải GitHub Actions CI và không chứng minh các PR đang mở đã được land.
- **Windows CRLF incident:** nguyên nhân đã được tái hiện là checkout CRLF làm strict whole-file comparison trong `scripts/sync-version.mjs` báo lệch dù version literals đều khớp. PR #79 chuẩn hóa CRLF trước khi so sánh; PR #80 đặt chính sách LF qua `.gitattributes`; PR #81 ghi lại runbook. Cả ba vẫn là Draft/HOLD, chưa được coi là landed.
- **CI is not fully green:** trên PR #79/#80, các platform-test jobs đã có kết quả thành công như ghi chi tiết trong [docs/TESTING.md](docs/TESTING.md), nhưng các matrix `build + typecheck + test` vẫn còn queued, in progress hoặc cancelled. Không suy ra full matrix PASS từ platform-test jobs.
- **Release remains HOLD:** S7 Drift-26 chưa được adjudicate vì thiếu binary bytes và quyết định include/exclude có bằng chứng; PR #75 là mẫu tiếp nhận S8, không phải native acceptance; PR #76 là contract S9; signing/notarization và các gate sau đó vẫn cần bằng chứng độc lập. Không có Draft PR nào đồng nghĩa với release approval.
- Updater hiện chỉ kiểm tra release và mở trang tải thủ công; ứng dụng chưa tự tải, xác minh rồi cài bản cập nhật trong app.
- electron-builder có target AppImage (Linux), DMG (macOS) và NSIS (Windows). Có target đóng gói không chứng minh artifact đã được tạo, ký, notarize hoặc chạy native acceptance trên OS đích.

### Version source

- **Nguồn version duy nhất:** trường `version` trong root `package.json`. Workspace manifests và `package-lock.json` là metadata mirror, đồng bộ bằng `npm run version:sync` và kiểm tra bằng `npm run version:check`.
- Chỉ kết luận một thay đổi đã land khi nó có mặt trên source snapshot/commit đã được xác minh. PR mở, CI queued, static review hoặc local test không thay thế bằng chứng đó.

## Tiếng Việt

**open-bot** là một agent AI local-first, chạy trên máy cá nhân của bạn. Ứng dụng dùng API key/provider do bạn cấu hình; khi gọi provider cloud, nội dung request vẫn được gửi tới provider đó. Dự án không vận hành backend cloud riêng để lưu lịch sử trò chuyện của bạn.

### Thành phần chính

- Agent chạy nền và điều phối tác vụ qua provider AI do người dùng chọn.
- Bộ nhớ và lịch sử lưu trữ local (SQLite và các file dữ liệu ứng dụng).
- Hỗ trợ provider cloud và model local như Ollama.
- Tool hệ thống, file/code, web, lập kế hoạch, MCP và các tích hợp khác; quyền thực thi phụ thuộc policy/approval của ứng dụng.
- Desktop app Electron với giao diện tiếng Việt và tiếng Anh.
- CLI headless cho quy trình chạy bot/team từ terminal.

### Cài đặt và chạy từ source

Yêu cầu: Node.js 24+ và npm.

```bash
npm run version:sync
npm ci
npm run version:check
npm run dev
```

Build và typecheck:

```bash
npm run build
npm run typecheck
```

Full-suite gate (run on the exact commit being considered for landing):

```bash
# Linux
xvfb-run -a npm test

# Windows / macOS
npm test
```

**Không land nếu full suite có bất kỳ test fail nào.** Skip phải được báo cáo riêng, có lý do; không coi skip là pass hoặc bằng chứng tích hợp thật. Các lệnh root build/typecheck chạy lần lượt các workspace core, tools, desktop và CLI. Xem [docs/TESTING.md](docs/TESTING.md) để biết lệnh từng workspace, CI matrix và quy trình Muse xác minh độc lập.

### Cấu hình API key

Lấy API key từ provider bạn chọn, sau đó nhập trong Settings hoặc cấu hình theo [docs/SETUP.md](docs/SETUP.md). Chỉ gửi key tới provider bạn đã cấu hình; không commit file `.env`, file cấu hình hay backup chứa secret vào Git.

### Bảo mật và giới hạn

- Dữ liệu ứng dụng được lưu local; các request tới provider bên ngoài vẫn rời khỏi máy.
- Mức bảo vệ secret phụ thuộc secure storage khả dụng trên hệ điều hành và cấu hình hiện hành. Không suy ra rằng mọi môi trường đều có cùng mức bảo vệ như OS keychain.
- Self-update hiện là **check + thông báo + mở trang download**, chưa tự tải/cài.
- Computer-use hiện có giới hạn nền tảng; không coi target đóng gói là bằng chứng computer-use đã hỗ trợ trên Wayland/macOS/Windows. Xem [docs/unbuildable-gaps-v086.md](docs/unbuildable-gaps-v086.md).

### Build phát hành

Xem [docs/RELEASING.md](docs/RELEASING.md) để biết tag, signing/notarization, GitHub Releases và các biến môi trường. Không có release đã ký nào được hứa hẹn chỉ bởi việc source build thành công.

### Kiến trúc và giấy phép

- Kiến trúc: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- Setup: [docs/SETUP.md](docs/SETUP.md)
- License: MIT — xem [LICENSE](LICENSE).

---

## English

**open-bot** is a local-first AI agent that runs on your computer. It uses the AI providers and API keys you configure. When a cloud provider is selected, request content is sent to that provider; the project does not operate a separate cloud backend for storing your chat history.

### Main components

- Background agent runtime and task orchestration through the provider selected by the user.
- Local conversation and memory storage (SQLite and application data files).
- Cloud providers and local models such as Ollama.
- System, file/code, web, planning, MCP and other tools; execution permissions depend on the app's policy and approval flow.
- Electron desktop application with Vietnamese and English UI.
- Headless CLI for running bots and applying team configuration from a terminal.

### Install and run from source

Requirements: Node.js 24+ and npm.

```bash
npm run version:sync
npm ci
npm run version:check
npm run dev
```

Build and typecheck:

```bash
npm run build
npm run typecheck
```

Full-suite gate (run on the exact commit being considered for landing):

```bash
# Linux
xvfb-run -a npm test

# Windows / macOS
npm test
```

Do not land with any full-suite test failures. Report skipped tests separately with reasons; a skip is neither a pass nor proof of real integration. The root build/typecheck scripts run core, tools, desktop and CLI workspaces in sequence. See [docs/TESTING.md](docs/TESTING.md) for per-workspace commands, the CI matrix and Muse's independent verification procedure.

### API keys

Create a key with the provider you choose, then enter it in Settings or follow [docs/SETUP.md](docs/SETUP.md). Keys are sent only to the provider you configure. Never commit `.env`, app configuration, or backups containing secrets.

### Security and limitations

- Application data is stored locally; requests to external AI providers still leave the machine.
- Secret protection depends on the operating system's secure-storage availability and the active configuration. Do not assume every environment provides the same protection as an OS keychain.
- Self-update currently provides **check + notification + opening the download page**; it does not download and install updates in-app.
- Computer-use has platform limitations. A packaging target is not evidence that computer-use is supported on Wayland/macOS/Windows. See [docs/unbuildable-gaps-v086.md](docs/unbuildable-gaps-v086.md).

### Version source and production snapshot

Documentation snapshot: 1 Dec 2026 (latest GitHub Actions job read-back).

- **Remote source identity:** GitHub `main` was read back at `75ccf14b58e6c6caaaa4d8c92e1c22e96b2a70bc`. The maintainer reports local `main` as `5ee33a1c`, synchronized with that remote snapshot; the local short SHA is maintainer-supplied, not inferred from GitHub.
- **Local full-suite evidence:** the maintainer reports **13,153 total / 13,150 passed / 0 failed / 3 skipped** on local `5ee33a1c`. This is not GitHub Actions CI and does not prove that open PRs have landed.
- **Windows CRLF incident:** the reproduced cause is CRLF checkout interacting with the strict whole-file comparison in `scripts/sync-version.mjs`, despite matching version literals. PR #79 normalizes CRLF before comparison; PR #80 adds the repository LF policy through `.gitattributes`; PR #81 records the runbook. All remain Draft/HOLD and are not treated as landed.
- **CI is not fully green:** platform-test jobs on #79/#80 have successful results as detailed in [docs/TESTING.md](docs/TESTING.md), but the separate `build + typecheck + test` matrices still include queued, in-progress or cancelled jobs. Platform-test success is not a full-matrix PASS.
- **Release remains HOLD:** S7 Drift-26 is not adjudicated because binary bytes and evidence-backed include/exclude decisions are missing. PR #75 is an S8 evidence template, not native acceptance; PR #76 is the S9 contract. Signing/notarization and later gates still require independent evidence. No open Draft PR constitutes release approval.
- The updater currently checks for a release and opens the manual download page; it does not download, verify and install updates in-app.
- electron-builder has AppImage (Linux), DMG (macOS) and NSIS (Windows) targets. A packaging target does not prove that an artifact was built, signed, notarized or natively accepted on its target OS.


### Release builds

See [docs/RELEASING.md](docs/RELEASING.md) for tags, signing/notarization, GitHub Releases and required environment variables. A successful source build does not by itself mean a signed release exists.

### Architecture and license

- Architecture: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- Setup: [docs/SETUP.md](docs/SETUP.md)
- License: MIT — see [LICENSE](LICENSE).

## Disclaimer

This project is written from scratch. References to third-party products or provider names identify integrations or compatibility targets; they do not imply endorsement or affiliation.
