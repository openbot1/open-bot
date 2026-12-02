# open-bot

## Trạng thái production / Production status

Cập nhật: 02/12/2026 (22:08 +07).

- Public GitHub `main`: `75ccf14b58e6c6caaaa4d8c92e1c22e96b2a70bc`, commit `snapshot: local main 5ee33a1c (PRs #45, #46, #47)` (2026-11-29T08:20:49Z), không đổi từ 29/11. Maintainer-reported local `main`: `5ee33a1c6e87a25bbb12a45b144bc3fc3acd85ef`, 2.235 commits, clean tree, 3.992 tracked files / 1.532.490 lines; TS/TSX: 2.465 files / 1.018.727 lines. Đây là số liệu local do maintainer xác minh, không phải dữ liệu public GitHub. Commit label không chứng minh tree/bytes đồng nhất: Drift-26 ghi nhận 18 binary paths chưa được byte-level reconcile.
- Có 36 PR đang mở; cả 36 đều Draft + HOLD, 0 land-ready (maintainer-verified lúc 22:08 +07). PR mở không đồng nghĩa với code đã được tích hợp vào `main`.
- GitHub Releases API hiện không có release nào được publish. Không có bằng chứng phát hành artifact production chỉ từ cấu hình build hoặc tài liệu release.
- Updater hiện kiểm tra release theo track và mở trang release chính thức để tải thủ công. **Ứng dụng chưa tự tải, xác minh rồi cài bản cập nhật trong app.**
- electron-builder có target AppImage (Linux), DMG (macOS) và NSIS (Windows). macOS/Windows cần signing; macOS cần notarization. Linux AppImage hiện không được GPG-sign.
- CI #85 đã đóng: 30/30 job completed, 7 success / 12 failure / 11 cancelled; chỉ Ubuntu shard 2/4 xanh ở cả hai run. PR #91 đề xuất Linux shard timeout 355 phút (chưa được xác minh), PR #93 bổ sung file-level progress diagnostics; cả hai vẫn Draft + HOLD. Xem [docs/TESTING.md](docs/TESTING.md).
- Release gate vẫn HOLD: chưa được publish cho tới khi có bằng chứng trên đúng source SHA và artifact cuối cùng, bao gồm signing/notarization, hash reconciliation và các bước acceptance tương ứng.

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

Local full-suite validation (run on the exact commit being considered for landing; see [docs/TESTING.md](docs/TESTING.md) for current CI limitations):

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

Local full-suite validation (run on the exact commit being considered for landing; see [docs/TESTING.md](docs/TESTING.md) for current CI limitations):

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

### Production readiness snapshot

As of 2 Dec 2026 (22:08 +07):

- Public GitHub `main` is `75ccf14b58e6c6caaaa4d8c92e1c22e96b2a70bc`, commit `snapshot: local main 5ee33a1c (PRs #45, #46, #47)` (2026-11-29T08:20:49Z), unchanged since 29 Nov. Maintainer-reported local `main` is `5ee33a1c6e87a25bbb12a45b144bc3fc3acd85ef`, 2,235 commits, clean, 3,992 tracked files / 1,532,490 lines; TS/TSX: 2,465 files / 1,018,727 lines. These local measurements are operator-verified, not public GitHub facts. Drift-26 records 18 binary paths without byte-level reconciliation.
- There are 36 open pull requests; all 36 are Draft + HOLD and none is land-ready (maintainer-verified 22:08 +07). An open PR is not integrated into `main`.
- The GitHub Releases API currently reports no published releases. Packaging configuration or release documentation is not evidence of a production artifact.
- The updater currently checks release tracks and opens the official release page for manual download. **It does not download, verify, or install updates in-app.**
- electron-builder declares Linux AppImage, macOS DMG, and Windows NSIS targets. macOS/Windows require signing; macOS also requires notarization. The Linux AppImage is not GPG-signed.
- PR #85 is closed with all 30 jobs completed: 7 success / 12 failure / 11 cancelled. Ubuntu shard 2/4 is the only full-suite shard green in both runs. PR #91 proposes a 355-minute Linux shard timeout (not yet validated); PR #93 adds file-level progress diagnostics. Both remain Draft + HOLD. See [docs/TESTING.md](docs/TESTING.md).
- The release gate remains HOLD until exact-source and final-artifact evidence is complete, including signing/notarization, byte reconciliation, and platform acceptance.

### Release builds

See [docs/RELEASING.md](docs/RELEASING.md) for tags, signing/notarization, GitHub Releases and required environment variables. A successful source build does not by itself mean a signed release exists.

### Architecture and license

- Architecture: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- Setup: [docs/SETUP.md](docs/SETUP.md)
- License: MIT — see [LICENSE](LICENSE).

## Disclaimer

This project is written from scratch. References to third-party products or provider names identify integrations or compatibility targets; they do not imply endorsement or affiliation.
