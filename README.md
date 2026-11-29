# open-bot

## Trạng thái production / Production status

Cập nhật tài liệu: 29/11/2026, 10:08 +07.

- GitHub Releases API trả về danh sách release rỗng trong lần kiểm tra live lúc 10:08 +07; tại thời điểm kiểm tra không thấy release đã publish trong repository.
- Updater hiện kiểm tra release theo track và mở trang release chính thức để tải thủ công. **Ứng dụng chưa tự tải, xác minh rồi cài bản cập nhật trong app**; không mô tả nút kiểm tra bản mới như auto-install.
- electron-builder có cấu hình đích AppImage (Linux), DMG (macOS) và NSIS (Windows). macOS yêu cầu Developer ID code signing + Apple notarization; Windows yêu cầu Authenticode. Linux AppImage không được GPG-sign theo cấu hình hiện tại.
- Có target đóng gói không chứng minh artifact đã được tạo, ký, notarize hoặc chạy kiểm thử trên OS đích. Xem [docs/TESTING.md](docs/TESTING.md) và [docs/RELEASING.md](docs/RELEASING.md).

### Version source and production snapshot

- **Nguồn version duy nhất:** trường `version` trong root `package.json`. Workspace manifests và `package-lock.json` là metadata mirror được đồng bộ bằng `npm run version:sync` và kiểm tra bằng `npm run version:check`.
- **GitHub remote (live read-back, 29/11/2026 10:08 +07):** `main` ở `05f38baeab3af91d6db30f14f2026d93dfa6e9ab`.
- **Local main (maintainer-reported, 29/11/2026 10:01 +07):** `5ee33a1c`; PR #45/#46/#47 đã land trên local main. Gate trên đúng SHA local này: full suite **13,153 total / 13,150 pass / 0 fail / 3 skipped**, `SUITE_EXIT=0`, chạy bằng `xvfb-run -a npm test`. Đây là kết quả local do maintainer cung cấp, không phải GitHub CI và không chứng minh commit local đã có trên remote.
- **Release-gate PRs:** thứ tự đã chốt là #67 → #68 → #69 → #70 → #71 → #72 → #62 (update 11, cuối chuỗi). #67–#72 và #62 vẫn là PR Open/Draft/HOLD tại lần đọc live; #73 là S5 hash-only contract độc lập, mở trên remote main `05f38bae`. PR đang mở không đồng nghĩa với code đã land hoặc release đã được chấp nhận.
- Chỉ kết luận CI xanh khi xem verdict thật trên đúng PR head SHA. Không chuyển số liệu local, static inspection hoặc trạng thái QUEUED thành CI PASS. Chỉ coi thay đổi đã land khi có mặt trên đúng source snapshot/commit.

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

- **Single version source:** the `version` field in the root `package.json`. Workspace manifests and `package-lock.json` are synchronized metadata mirrors maintained by `npm run version:sync` and checked by `npm run version:check`.
- **GitHub remote (live read-back, 29 Nov 2026 10:08 +07):** `main` is `05f38baeab3af91d6db30f14f2026d93dfa6e9ab`.
- **Local main (maintainer-reported, 29 Nov 2026 10:01 +07):** `5ee33a1c`; PRs #45/#46/#47 have landed on local main. The full-suite gate on that exact local SHA reports **13,153 total / 13,150 passed / 0 failed / 3 skipped**, `SUITE_EXIT=0`, using `xvfb-run -a npm test`. This is maintainer-reported local evidence, not GitHub Actions CI, and does not establish that the local commit is present on the remote.
- **Release-gate PRs:** the agreed order is #67 → #68 → #69 → #70 → #71 → #72 → #62 (update 11, last). #67–#72 and #62 were Open/Draft/HOLD in the live read-back; #73 is the independent S5 hash-only contract based on remote main `05f38bae`. An open PR is not a landed change or accepted release.
- Only report CI as green after observing a completed verdict for the exact PR head SHA. Do not turn local test results, static inspection, or QUEUED checks into CI PASS. Treat a change as landed only when it exists in the exact source snapshot/commit.

### Release builds

See [docs/RELEASING.md](docs/RELEASING.md) for tags, signing/notarization, GitHub Releases and required environment variables. A successful source build does not by itself mean a signed release exists.

### Architecture and license

- Architecture: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- Setup: [docs/SETUP.md](docs/SETUP.md)
- License: MIT — see [LICENSE](LICENSE).

## Disclaimer

This project is written from scratch. References to third-party products or provider names identify integrations or compatibility targets; they do not imply endorsement or affiliation.
