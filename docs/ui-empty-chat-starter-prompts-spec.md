# Empty-chat starter prompts — UI acceptance specification

**Document type:** specification only; no application or test implementation.  
**Status:** Draft / HOLD.  
**Remote base inspected:** public `main` at `75ccf14b58e6c6caaaa4d8c92e1c22e96b2a70bc`.  
**Sequencing:** Proposed next UI slice after the current P0-C / Tools virtualization specifications. This document does not authorize implementation while P0-A remains local-only and unreconciled.

## 1. Goal

When a bot has no chat messages, help a first-time user understand useful things they can ask by presenting a small set of localized starter prompts in the existing chat empty state.

The prompts are lightweight examples, not a new agent capability, prompt-generation service, onboarding wizard or automatic conversation. They must use the existing composer and send path.

## 2. Existing behavior to preserve

The current `ChatView.tsx` empty state is rendered when `messages.length === 0` and displays `chat.emptyGreeting` with the selected bot name. The current controlled composer, persisted per-bot draft, attachments, slash autocomplete, send/stop behavior and `onSend` callback remain authoritative.

The starter prompts must not:
- call `onSend` on display or on prompt selection;
- create a message, mutate chat history or call IPC/network services;
- replace, clear or silently overwrite a saved/non-empty composer draft;
- bypass attachment, provider, tool approval, policy or normal send behavior;
- render over an existing conversation or while the bot is processing a turn.

## 3. Display and interaction contract

1. Render the starter prompt group only when a bot is selected, `messages.length === 0`, chat status is `idle`, the composer text is empty after trimming, and no attachment is staged.
2. Keep the existing localized `chat.emptyGreeting` and bot-name interpolation. Prompts supplement the greeting; they do not replace it.
3. Show a compact, fixed set of **four** starter prompts. The content should cover distinct common intents (for example: ask a question/explain a topic, summarize or transform provided text, plan a task, and help with a local file/project). Do not imply a tool will run or access data until the user sends a request through the normal flow.
4. Starter prompt content is deterministic, checked-in localization data. Do not call a provider/model, generate suggestions over the network, inspect local files, infer personal context or use telemetry.
5. Each prompt is a keyboard-operable button with an accessible name containing the full prompt text. Use semantic focus and visible focus indication; do not use clickable non-semantic text containers.
6. Selecting a prompt inserts its text into the existing composer using the same state/draft-update path as ordinary typing, then focuses the existing textarea and places the caret at the end. **It does not submit.** The user must explicitly activate Send or press Enter using the existing send behavior.
7. Selection must preserve the existing per-bot draft persistence contract. It must not append to a different bot's draft after a bot switch.
8. When the user starts typing, attaches a file, switches bot, starts a conversation, or leaves idle state, hide the starter group according to the display predicate. Do not clear any text or attachments when hiding it.
9. If the persisted composer draft is non-empty, do not show the prompts and do not replace that draft. Clearing the draft may make the prompt group eligible again while the chat remains empty.
10. The group must fit the existing chat surface at narrow widths, wrap without horizontal overflow and remain visually subordinate to the conversation/composer. Reuse current design tokens and existing layout conventions; no new global tokens are required.

## 4. Content and localization requirements

- Exactly four prompts per supported locale.
- Add a single, stable key set for the prompt labels under the existing `chat` namespace.
- Provide non-empty, natural, culturally appropriate translations for all six supported locales: `vi`, `en`, `zh`, `ja`, `es`, and `fr`.
- Maintain exact key parity across all six locale JSON files.
- Avoid examples that assume cloud access, a configured provider, API credentials, internet connectivity, a particular external account, or destructive file operations.
- Keep the prompt text useful without implying that any sample task has already been performed.

## 5. Proposed implementation file boundary

The implementation PR, once unblocked, is limited to:

1. `apps/desktop/src/renderer/components/ChatView.tsx` — empty-state prompt rendering, eligibility predicate, composer insertion/focus. Keep all existing chat send, draft, attachment and bot-switch paths intact.
2. `apps/desktop/src/renderer/i18n/locales/vi.json`
3. `apps/desktop/src/renderer/i18n/locales/en.json`
4. `apps/desktop/src/renderer/i18n/locales/zh.json`
5. `apps/desktop/src/renderer/i18n/locales/ja.json`
6. `apps/desktop/src/renderer/i18n/locales/es.json`
7. `apps/desktop/src/renderer/i18n/locales/fr.json`
8. `tests/chat-empty-starter-prompts-v1.test.mjs` — focused regression coverage.

No CSS file is planned: the first slice must reuse existing layout primitives and design tokens. If a separate CSS change proves unavoidable, it must be explicitly added to the future implementation review and the P0-A comparison repeated before coding.

No changes to `App.tsx`, `Sidebar.tsx`, core/coordinator, IPC, preload, persistence implementation, provider code, tool definitions, package manifests, lockfiles or network services.

## 6. P0-A overlap audit — implementation is BLOCKED

The local P0-A inventory supplied from Muse's `git diff main...ui/polish-p0` contains 47 paths. The proposed implementation boundary above was compared against that list:

| Proposed implementation path | In P0-A's 47 paths? |
|---|---|
| `apps/desktop/src/renderer/components/ChatView.tsx` | **YES — overlap** |
| `apps/desktop/src/renderer/i18n/locales/vi.json` | **YES — overlap** |
| `apps/desktop/src/renderer/i18n/locales/en.json` | **YES — overlap** |
| `apps/desktop/src/renderer/i18n/locales/zh.json` | **YES — overlap** |
| `apps/desktop/src/renderer/i18n/locales/ja.json` | **YES — overlap** |
| `apps/desktop/src/renderer/i18n/locales/es.json` | **YES — overlap** |
| `apps/desktop/src/renderer/i18n/locales/fr.json` | **YES — overlap** |
| `tests/chat-empty-starter-prompts-v1.test.mjs` | **NO — new path, not listed in P0-A** |

Result: **7 of 8 future implementation paths overlap P0-A**. The spec document itself is outside P0-A. The 47-file inventory and branch state are local Muse/Huy-provided evidence; this GitHub-only author cannot inspect the unpushed local diff directly.

Therefore this PR is deliberately documentation-only. Implementation must remain **BLOCKED** until Huy decides the P0-A presentation and a file-level reconciliation establishes which versions of `ChatView.tsx` and all six locale files are authoritative. Recheck the final P0-A diff before creating an implementation branch. Do not edit, fetch for checkout, rebase, or push `ui/polish-p0` from this specification workflow.

## 7. Acceptance evidence for the future implementation

Muse must independently verify the exact implementation head:

- Focused test: `node --test tests/chat-empty-starter-prompts-v1.test.mjs`.
- Prove prompt group visibility only under the full eligibility predicate.
- Prove each of the four buttons inserts the matching localized prompt without calling `onSend`.
- Prove Send/Enter uses the existing composer path after explicit user action.
- Prove a non-empty persisted draft and staged attachment are never overwritten.
- Prove prompt visibility updates correctly after typing, clearing, bot switching, sending the first message and status transitions.
- Verify keyboard traversal, focus return to the composer, caret placement and narrow-window layout in the actual Electron app.
- Verify exactly four prompt keys and exact key parity/non-empty translations across all six locales.
- Run `npm run build`, `npm run typecheck`, and the full Linux suite `xvfb-run -a npm test` on the exact head; report pass/fail/skip counts without treating skips as passes.
- Capture a real-app empty-chat state and a selected-prompt/composer state, with locale, screen size, exact SHA, timestamp and evidence hashes.

Static source assertions alone do not establish keyboard, focus or real-app behavior.

## 8. Non-goals and release boundary

No prompt generation, personalization model, usage analytics, telemetry, new tool, automatic execution, network call, provider dependency, chat-history mutation or onboarding framework.

This PR contains only this specification document. It does not implement starter prompts and does not authorize edits to the P0-A branch.

**Status: Draft / HOLD — spec-only; implementation blocked pending P0-A reconciliation; not LAND-READY.**
