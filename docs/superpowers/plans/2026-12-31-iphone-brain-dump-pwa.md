# iPhone Brain-Dump PWA Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build an installable, on-phone-only iPhone Home Screen PWA where the user's partner can brain-dump ideas via voice or text, tap Sync to store raw dumps locally while AI distills 0+ actionable Business or Content idea cards with 3 starter steps, and copy summaries or coaching prompts in one tap.

**Architecture:** Purely static client-side React + TypeScript PWA located in `/home/antigravity/brain-dump` (isolated from `$HOME` dotfiles for clean GitHub Pages publishing under `beando2122`). All dumps, idea cards, and unsynced fallback audio blobs persist locally in `IndexedDB` (`idb`), preferences and API keys persist in `localStorage`, and Sync follows a strict save-before-network pipeline calling Gemini (`gemini-2.5-flash`), OpenAI (`gpt-4o-mini` + `whisper-1`), or a local `Demo Mode` analyzer directly over HTTPS.

**Tech Stack:** Node 22, Vite 6, React 19, TypeScript 5 (strict), `idb` (IndexedDB), `vite-plugin-pwa` (Workbox static shell precaching + standalone manifest), modular CSS (`100dvh` + `env(safe-area-inset-*)`), Vitest + `@testing-library/react` + `@testing-library/user-event` + `jsdom` + `fake-indexeddb`.

**Spec:** `/home/antigravity/docs/superpowers/specs/2026-12-31-iphone-brain-dump-pwa-design.md` (copied into `/home/antigravity/brain-dump/docs/superpowers/specs/` in Task 1)

## Global Constraints

- Repository root: `/home/antigravity/brain-dump` (never initialize `git` directly in `/home/antigravity`).
- Vite `base: "./"` so all assets, icons, and manifest paths resolve on both `http://localhost` and GitHub Pages (`https://beando2122.github.io/<repo>/`).
- Static hosting origin note: public GitHub Pages repo hosts only the static app shell at \$0/month; zero user data, dumps, or API keys ever enter the repo.
- iOS Safari / Home Screen PWA requirements: `display: "standalone"`, `apple-mobile-web-app-capable="yes"`, `apple-mobile-web-app-status-bar-style`, `apple-touch-icon`, `100dvh` layout with `env(safe-area-inset-*)`, and `font-size >= 16px` on every `<textarea>`, `<input>`, and `<select>` so iOS never auto-zooms on focus.
- Zero cloud persistence or auth: all dumps, cards, and queued audio blobs stay in `IndexedDB`; settings and API keys stay in `localStorage` and are sent only directly to `https://generativelanguage.googleapis.com` or `https://api.openai.com`.
- Save-before-network rule: tapping **Sync** writes the raw dump to `IndexedDB` *before* any network request starts so offline or failed requests never lose words.
- Card cardinality & bins: `category` is strictly `'business' | 'content'`; Sync produces `0, 1, or N` cards per dump (`status: 'synced_empty'` when 0 ideas are found, never forcing a 3rd bin); every card stores exactly 3 `firstSteps` and snapshots `originalDumpText`.
- Layer 2 audio fallback rules: supports typed text + ordered `audioClips[]` in one dump, enforces a 5-minute (`300_000` ms) per-clip cap with a 30-second countdown warning (`WARNING_THRESHOLD_MS = 30_000`), appends transcripts in order on Sync, and deletes raw audio blobs from `IndexedDB` once transcribed and persisted.
- Backup rules: versioned JSON (`version: 1`) excludes API keys and raw audio blobs, warns when unsynced audio dumps exist, and defaults import to Merge-by-ID (`updatedAt` wins) with an optional destructive Replace-all mode.
- Privacy & onboarding: regular iPhone Safari shows an **Add to Home Screen First** guard before API key entry (allowing **Preview in Demo Mode** or **Continue in browser anyway**); API key setup displays a plain-English note explaining Google's unpaid Gemini tier vs. paid/no-training tiers (Gemini paid billing or OpenAI API).

## Review Focus

1. **Malformed or fenced AI JSON / wrong step count** (Task 3): AI wraps JSON in ` ```json ` fences, returns an unknown category, or outputs 1 or 5 steps instead of 3 — parser must strip fences, normalize/validate `'business' | 'content'`, enforce exactly 3 non-empty `firstSteps` (slicing extras or padding sensible fallback steps), and throw `AIParseError` on unrecoverable output.
2. **Mid-sync summarization failure after audio transcription succeeds** (Task 4): When Layer 2 audio clips finish transcribing but summarization fails (401/429/network drop), `DumpRecord.rawText` retains the appended transcript, that clip's blob is removed from `audioClips` and its ID removed from `audioClipIds` once persisted into `rawText`, `status` becomes `'failed'` with a readable `errorMessage`, and retrying Sync skips re-transcribing that clip so text is never duplicated.
3. **iOS `webkitSpeechRecognition` cumulative interim/final results & auto-stop pauses** (Task 5): When she types `"Note: "` then talks, pauses, and talks again, cumulative `SpeechRecognitionEvent` results must not duplicate phrases or overwrite `"Note: "`.
4. **iOS standalone PWA `navigator.clipboard.writeText` rejection** (Task 6): When `navigator.clipboard.writeText` rejects or is missing, `copyTextToClipboard` falls back to a read-only `16px` offscreen `<textarea>` + `document.execCommand('copy')` without triggering iOS keyboard zoom.
5. **Corrupt, wrong-version, or secret-containing JSON backup on import, plus local unsynced audio protection** (Task 2): Importing invalid JSON or `version !== 1` throws `BackupFormatError` without mutating `IndexedDB`; stray `geminiApiKey` / `openaiApiKey` fields inside an imported file are ignored; Merge import preserves local `audioClipIds` on unsynced local dumps.

## File Structure

- `package.json`, `tsconfig.json`, `vite.config.ts`, `index.html`, `src/test-setup.ts`, `src/main.tsx`, `public/icon.svg`, `public/apple-touch-icon.png` (180×180), `public/icon-192.png` (192×192), `public/icon-512.png` (512×512) — Vite + React + TS + `vite-plugin-pwa` + Vitest scaffold.
- `src/types.ts` — canonical shared domain types.
- `src/storage/settings.ts` — `localStorage` preferences, API key lookup, and standalone display-mode check.
- `src/storage/db.ts` — `idb` schema and repository functions for `dumps`, `ideas`, and `audioClips`.
- `src/storage/backup.ts` — text-only versioned JSON export/import and unsynced-audio counter.
- `src/ai/prompts.ts` — system prompt, response JSON schema, and audio transcription prompt.
- `src/ai/parser.ts` — resilient `parseExtractedIdeas` and `AIParseError`.
- `src/ai/demoProvider.ts` — local rule-based Demo Mode summarizer.
- `src/ai/geminiProvider.ts` — Gemini `gemini-2.5-flash` generateContent & multimodal audio client.
- `src/ai/openaiProvider.ts` — OpenAI `gpt-4o-mini` chat completions & `whisper-1` audio transcription client.
- `src/ai/client.ts` — unified `analyzeDump`, `transcribeAudioClip`, and `testProviderConnection`.
- `src/sync/syncDump.ts` — save-first pipeline (`createAndSyncDump`, `retrySyncDump`, `editAndResyncDump`, `createManualCardFromDump`).
- `src/voice/voiceController.ts` — framework-agnostic 3-layer voice capture state machine.
- `src/voice/useVoiceCapture.ts` — React hook wrapping `createVoiceController`.
- `src/copy/formatters.ts` — `formatSummaryCopy` and `formatAiPromptCopy`.
- `src/copy/clipboard.ts` — `copyTextToClipboard` with iOS read-only `16px` fallback.
- `src/components/IdeaCard.tsx` — actionable Business/Content card with checkable steps, copy buttons, inline edit, bin flip, original dump drawer, and delete.
- `src/components/BinView.tsx` — filtered list view for **Business** or **Content** bins.
- `src/components/AllDumpsView.tsx` — chronological raw dump log, status badges, retry, manual card creation on empty dumps, edit & re-sync modal, and safe delete confirmation.
- `src/components/DumpView.tsx` — zero-friction capture composer with 3-layer voice button, queued clip list + countdown warning, and **Sync** button.
- `src/components/SafariInstallGuard.tsx` — iOS Safari storage-isolation onboarding card before API key entry.
- `src/components/SettingsSheet.tsx` — provider/key setup with Gemini free-tier privacy note, Test Connection, Demo cleanup, Home Screen guide, and JSON Backup Export/Import.
- `src/App.tsx`, `src/styles/app.css` — 4-tab bottom-nav shell (**Dump**, **Business**, **Content**, **All Dumps**) + Settings sheet + persistent storage request.
- `.github/workflows/deploy.yml` — static GitHub Pages build & deploy workflow.

---

### Task 1: Project Scaffold, PWA Shell, Canonical Types, & Settings Store

**Files:**
- Create: `/home/antigravity/brain-dump/package.json`
- Create: `/home/antigravity/brain-dump/tsconfig.json`
- Create: `/home/antigravity/brain-dump/vite.config.ts`
- Create: `/home/antigravity/brain-dump/index.html`
- Create: `/home/antigravity/brain-dump/public/icon.svg`
- Create: `/home/antigravity/brain-dump/public/apple-touch-icon.png`, `public/icon-192.png`, `public/icon-512.png` (generated from Python/Node script so iOS Home Screen receives real PNGs rather than SVG)
- Create: `/home/antigravity/brain-dump/src/test-setup.ts`
- Create: `/home/antigravity/brain-dump/src/main.tsx`
- Create: `/home/antigravity/brain-dump/src/types.ts`
- Create: `/home/antigravity/brain-dump/src/storage/settings.ts`
- Test: `/home/antigravity/brain-dump/src/storage/__tests__/settings.test.ts`

**Interfaces:**
- Consumes: none.
- Produces:
  - `src/types.ts`:
    - `export type BinCategory = 'business' | 'content';`
    - `export type DumpStatus = 'unsynced' | 'syncing' | 'synced' | 'synced_empty' | 'failed';`
    - `export type AIProviderId = 'gemini' | 'openai' | 'demo';`
    - `export interface FirstStep { id: string; text: string; done: boolean; }`
    - `export interface AudioClipRecord { id: string; dumpId: string; mimeType: string; blob: Blob; durationMs: number; createdAt: string; }`
    - `export interface DumpRecord { id: string; rawText: string; audioClipIds: string[]; status: DumpStatus; isDemo: boolean; errorMessage?: string; createdAt: string; updatedAt: string; syncedAt?: string; }`
    - `export interface IdeaCardRecord { id: string; dumpId: string; category: BinCategory; title: string; summary: string; firstSteps: [FirstStep, FirstStep, FirstStep]; originalDumpText: string; isDemo: boolean; createdAt: string; updatedAt: string; }`
    - `export interface ExtractedIdeaDraft { category: BinCategory; title: string; summary: string; firstSteps: [string, string, string]; }`
    - `export interface AppSettings { provider: AIProviderId; geminiApiKey: string; openaiApiKey: string; safariContinueDismissed: boolean; }`
    - `export interface BackupPayloadV1 { version: 1; exportedAt: string; dumps: DumpRecord[]; ideas: IdeaCardRecord[]; preferences: { provider: AIProviderId }; }`
  - `src/storage/settings.ts`:
    - `DEFAULT_SETTINGS: AppSettings` (`provider: 'gemini'`, empty keys, `safariContinueDismissed: false`)
    - `loadSettings(): AppSettings`
    - `saveSettings(next: AppSettings): void`
    - `getActiveApiKey(settings: AppSettings): string`
    - `isStandaloneDisplayMode(win?: Window): boolean` (true if `matchMedia('(display-mode: standalone)').matches` or `navigator.standalone === true`)
    - `isIosSafariBrowser(win?: Window): boolean` (true on iPhone/iPad/iPod user-agent when not standalone)

- [ ] **Step 1: Initialize `/home/antigravity/brain-dump`, copy spec/plan docs, and install dependencies**

Create `/home/antigravity/brain-dump`, run `git init -b main`, copy `/home/antigravity/docs/superpowers/` to `/home/antigravity/brain-dump/docs/superpowers/`, and create `package.json` (with scripts `"dev": "vite"`, `"build": "tsc --noEmit && vite build"`, `"preview": "vite preview"`, `"test": "vitest run"`, `"typecheck": "tsc --noEmit"`), `tsconfig.json` (`strict: true`, `jsx: "react-jsx"`, `moduleResolution: "bundler"`), `vite.config.ts` (`base: "./"`, `VitePWA` with `display: "standalone"`, `registerType: "autoUpdate"`, manifest name `"SparkBin"` / short name `"SparkBin"`, `icon-192.png` + `icon-512.png`, and Vitest `environment: "jsdom"`, `setupFiles: ["./src/test-setup.ts"]`, `globals: true`), `index.html` (`viewport-fit=cover`, `apple-mobile-web-app-capable="yes"`, `apple-mobile-web-app-status-bar-style="default"`, `apple-mobile-web-app-title="SparkBin"`, `theme-color="#f7f4ef"`, `<link rel="apple-touch-icon" href="./apple-touch-icon.png" />`), `public/icon.svg` plus generated `apple-touch-icon.png` (180×180), `icon-192.png` (192×192), and `icon-512.png` (512×512) (warm minimal spark/bin icon), minimal `src/main.tsx`, and `src/test-setup.ts` (importing `@testing-library/jest-dom/vitest` and `fake-indexeddb/auto`). Run `npm install` installing `react`, `react-dom`, `idb`, `lucide-react` and devDependencies `vite`, `@vitejs/plugin-react`, `vite-plugin-pwa`, `typescript`, `@types/react`, `@types/react-dom`, `vitest`, `jsdom`, `@testing-library/react`, `@testing-library/user-event`, `@testing-library/jest-dom`, `fake-indexeddb`.

Verify: `npx tsc --noEmit` exits `0` once `src/types.ts` and `src/storage/settings.ts` exist (run after Step 4).

- [ ] **Step 2: Write the failing settings tests**

Create `src/storage/__tests__/settings.test.ts`:
- `returns default settings when localStorage is empty` — `expect(loadSettings()).toEqual({ provider: 'gemini', geminiApiKey: '', openaiApiKey: '', safariContinueDismissed: false })`.
- `persists and reloads provider and keys without losing fields` — `saveSettings({ provider: 'openai', geminiApiKey: 'g', openaiApiKey: 'o', safariContinueDismissed: true })` then `loadSettings()` matches; `getActiveApiKey` returns `'o'`, and `''` when `provider: 'demo'`.
- `recovers gracefully from corrupt JSON in localStorage` — sets invalid JSON under key `'sparkbin.settings.v1'` and expects `DEFAULT_SETTINGS`.
- `detects standalone mode and iOS Safari accurately` — mocks `matchMedia` and `navigator.standalone` / `navigator.userAgent` for desktop, iOS Safari tab (`isIosSafariBrowser === true`), and iOS Home Screen (`isStandaloneDisplayMode === true`, `isIosSafariBrowser === false`).

- [ ] **Step 3: Run settings tests to verify failure**

Run: `npx vitest run src/storage/__tests__/settings.test.ts`
Expected: FAIL with missing module `../settings`.

- [ ] **Step 4: Implement `src/types.ts` and `src/storage/settings.ts`**

Create `src/types.ts` with the exact types in **Interfaces** above. Implement `src/storage/settings.ts` storing JSON under `SETTINGS_STORAGE_KEY = 'sparkbin.settings.v1'`. Wrap `JSON.parse` in `try/catch` and merge onto `DEFAULT_SETTINGS` validating `provider` is `'gemini' | 'openai' | 'demo'`. Also provide a clean `src/App.tsx` placeholder (`export function App() { return <main>SparkBin</main>; }`) so `main.tsx` compiles immediately.

- [ ] **Step 5: Run tests and typecheck**

Run: `npx vitest run src/storage/__tests__/settings.test.ts && npx tsc --noEmit`
Expected: PASS (4 tests) and exit 0.

- [ ] **Step 6: Commit**

```bash
git add -A
git commit -m "chore: scaffold PWA shell, canonical types, and settings store"
```

---

### Task 2: IndexedDB Repository & Text-Only JSON Backup/Restore

**Files:**
- Create: `/home/antigravity/brain-dump/src/storage/db.ts`
- Create: `/home/antigravity/brain-dump/src/storage/backup.ts`
- Test: `/home/antigravity/brain-dump/src/storage/__tests__/db.test.ts`
- Test: `/home/antigravity/brain-dump/src/storage/__tests__/backup.test.ts`

**Interfaces:**
- Consumes: `DumpRecord`, `IdeaCardRecord`, `AudioClipRecord`, `BinCategory`, `BackupPayloadV1`, `AIProviderId` from `src/types.ts`.
- Produces:
  - `src/storage/db.ts` (DB name `'sparkbin-db'`, version `1`, stores `dumps` keyPath `'id'`, `ideas` keyPath `'id'` with indexes `'by-category'` and `'by-dumpId'`, `audioClips` keyPath `'id'` with index `'by-dumpId'`):
    - `openBrainDumpDb(): Promise<IDBPDatabase<BrainDumpSchema>>`
    - `resetDbForTests(): Promise<void>` (closes cached connection and deletes `'sparkbin-db'`)
    - `saveDump(dump: DumpRecord): Promise<void>`
    - `getDump(id: string): Promise<DumpRecord | undefined>`
    - `listDumps(): Promise<DumpRecord[]>` (newest `createdAt` first)
    - `updateDump(id: string, patch: Partial<DumpRecord>): Promise<DumpRecord>`
    - `deleteDump(id: string, options?: { deleteLinkedCards?: boolean }): Promise<void>` (defaults `deleteLinkedCards` to `false`; always cleans up that dump's `audioClips`)
    - `saveAudioClip(clip: AudioClipRecord): Promise<void>`
    - `getAudioClipsForDump(dumpId: string): Promise<AudioClipRecord[]>` (oldest `createdAt` first)
    - `deleteAudioClip(id: string): Promise<void>`
    - `saveIdeaCards(cards: IdeaCardRecord[]): Promise<void>`
    - `getIdeaCard(id: string): Promise<IdeaCardRecord | undefined>`
    - `listAllIdeas(): Promise<IdeaCardRecord[]>` (newest `createdAt` first)
    - `listIdeasByCategory(category: BinCategory): Promise<IdeaCardRecord[]>` (newest `createdAt` first)
    - `updateIdeaCard(id: string, patch: Partial<IdeaCardRecord>): Promise<IdeaCardRecord>`
    - `toggleIdeaStep(cardId: string, stepId: string): Promise<IdeaCardRecord>`
    - `moveIdeaCategory(cardId: string, target: BinCategory): Promise<IdeaCardRecord>`
    - `deleteIdeaCard(id: string): Promise<void>`
    - `deleteIdeasForDump(dumpId: string): Promise<void>`
    - `clearDemoData(): Promise<{ deletedDumps: number; deletedIdeas: number }>` (removes dumps/ideas with `isDemo === true` and any audioClips belonging to those dumps)
  - `src/storage/backup.ts`:
    - `export class BackupFormatError extends Error`
    - `export interface ImportBackupResult { mode: 'merge' | 'replace'; importedDumps: number; importedIdeas: number; preferences: { provider: AIProviderId }; }`
    - `countUnsyncedAudioDumps(): Promise<number>` (counts dumps with `audioClipIds.length > 0`)
    - `exportBackupJson(provider: AIProviderId): Promise<string>` (returns `JSON.stringify(payload, null, 2)` matching `BackupPayloadV1`, never writing API keys or audio blobs)
    - `importBackupJson(jsonText: string, mode: 'merge' | 'replace'): Promise<ImportBackupResult>`

- [ ] **Step 1: Write the failing DB and backup tests**

In `src/storage/__tests__/db.test.ts` (calling `resetDbForTests()` in `beforeEach`):
- `saves and lists dumps newest-first and preserves audio clip ordering` — stores two dumps and two clips for dump 1; verifies `listDumps()` order and `getAudioClipsForDump(dump1.id)` oldest-first order.
- `keeps linked cards intact with snapshotted originalDumpText when deleting a dump by default` — creates dump + card, calls `deleteDump(dump.id)`, expects dump gone, its audio clip deleted, card still present with `originalDumpText` intact.
- `cascade-deletes linked cards when deleteLinkedCards is true` — expects card deleted alongside dump.
- `toggles individual firstSteps, flips category, and clears only demo records` — verifies `toggleIdeaStep`, `moveIdeaCategory`, and `clearDemoData` leaving non-demo rows intact.

In `src/storage/__tests__/backup.test.ts` (pins **Review Focus #5**):
- `exports version 1 text-only JSON excluding API keys and audio blobs` — seeds a dump with `audioClipIds: ['clip-1']` and an audio clip; verifies `countUnsyncedAudioDumps() === 1`, exported JSON has `version: 1`, no `geminiApiKey` / `openaiApiKey` / `blob` keys, and parses back cleanly.
- `merges by id using newer updatedAt and preserves local audioClipIds on unsynced dumps` — seeds local dump `d1` (`updatedAt: '2026-12-31T10:00:00Z'`, `audioClipIds: ['c1']`), imports backup with `d1` (`updatedAt: '2026-12-31T12:00:00Z'`, `audioClipIds: []`) and new `d2`; expects both present, `d1.audioClipIds` still `['c1']` when local audio clip exists, and `d1.rawText` updated to newer timestamp.
- `replaces all local dumps and ideas when mode is replace` — verifies old local-only records disappear after `'replace'`.
- `rejects corrupt JSON or wrong version without mutating IndexedDB, and ignores stray API key fields` — imports `'not json'` and `{"version":2}` expecting `BackupFormatError` and existing data untouched; imports valid v1 payload containing `geminiApiKey: "secret"` and verifies result has no API key property.

- [ ] **Step 2: Run tests to verify failure**

Run: `npx vitest run src/storage/__tests__/db.test.ts src/storage/__tests__/backup.test.ts`
Expected: FAIL with missing modules `../db` and `../backup`.

- [ ] **Step 3: Implement `src/storage/db.ts` and `src/storage/backup.ts`**

Use `openDB<BrainDumpSchema>('sparkbin-db', 1, { upgrade })` from `idb`. Ensure `updateDump` and `updateIdeaCard` always stamp `updatedAt: new Date().toISOString()`. In `importBackupJson`, validate parsed JSON shape (`version === 1`, `Array.isArray(dumps)`, `Array.isArray(ideas)`, valid `category` and `firstSteps` length 3) *before* opening a write transaction so invalid backups never partially mutate storage. Strip unknown keys when normalizing imported `DumpRecord`, `IdeaCardRecord`, and `preferences`. In `'merge'` mode, when a local dump already exists and has `audioClipIds.length > 0` while the incoming backup has `audioClipIds: []`, keep local `audioClipIds` so un-exported local audio isn't orphaned.

- [ ] **Step 4: Run tests and typecheck**

Run: `npx vitest run src/storage/__tests__/ && npx tsc --noEmit`
Expected: PASS and exit 0.

- [ ] **Step 5: Commit**

```bash
git add src/storage/db.ts src/storage/backup.ts src/storage/__tests__/db.test.ts src/storage/__tests__/backup.test.ts
git commit -m "feat: add IndexedDB repository and text-only JSON backup"
```

---

### Task 3: AI Output Parser & Providers (Gemini, OpenAI, Demo Mode)

**Files:**
- Create: `/home/antigravity/brain-dump/src/ai/prompts.ts`
- Create: `/home/antigravity/brain-dump/src/ai/parser.ts`
- Create: `/home/antigravity/brain-dump/src/ai/demoProvider.ts`
- Create: `/home/antigravity/brain-dump/src/ai/geminiProvider.ts`
- Create: `/home/antigravity/brain-dump/src/ai/openaiProvider.ts`
- Create: `/home/antigravity/brain-dump/src/ai/client.ts`
- Test: `/home/antigravity/brain-dump/src/ai/__tests__/parser.test.ts`
- Test: `/home/antigravity/brain-dump/src/ai/__tests__/providers.test.ts`

**Interfaces:**
- Consumes: `ExtractedIdeaDraft`, `AppSettings`, `AudioClipRecord` from `src/types.ts`.
- Produces:
  - `src/ai/prompts.ts`: `ORGANIZE_SYSTEM_PROMPT: string`, `AUDIO_TRANSCRIBE_PROMPT: string`, `GEMINI_RESPONSE_SCHEMA: object` (structured array `{ ideas: [...] }`).
  - `src/ai/parser.ts`:
    - `export class AIParseError extends Error`
    - `parseExtractedIdeas(rawText: string): ExtractedIdeaDraft[]`
  - `src/ai/demoProvider.ts`:
    - `analyzeWithDemo(rawText: string): Promise<ExtractedIdeaDraft[]>`
    - `transcribeWithDemo(clip: AudioClipRecord): Promise<string>`
  - `src/ai/geminiProvider.ts`:
    - `GEMINI_MODEL = 'gemini-2.5-flash'`
    - `analyzeWithGemini(rawText: string, apiKey: string): Promise<ExtractedIdeaDraft[]>`
    - `transcribeWithGemini(clip: AudioClipRecord, apiKey: string): Promise<string>`
    - `testGeminiConnection(apiKey: string): Promise<void>`
  - `src/ai/openaiProvider.ts`:
    - `OPENAI_MODEL = 'gpt-4o-mini'`
    - `OPENAI_WHISPER_MODEL = 'whisper-1'`
    - `analyzeWithOpenAI(rawText: string, apiKey: string): Promise<ExtractedIdeaDraft[]>`
    - `transcribeWithOpenAI(clip: AudioClipRecord, apiKey: string): Promise<string>`
    - `testOpenAIConnection(apiKey: string): Promise<void>`
  - `src/ai/client.ts`:
    - `export class MissingApiKeyError extends Error`
    - `export class AIRequestError extends Error` (carries `status?: number`)
    - `analyzeDump(rawText: string, settings: AppSettings): Promise<ExtractedIdeaDraft[]>`
    - `transcribeAudioClip(clip: AudioClipRecord, settings: AppSettings): Promise<string>`
    - `testProviderConnection(settings: AppSettings): Promise<void>`

- [ ] **Step 1: Write the failing parser and provider tests**

In `src/ai/__tests__/parser.test.ts` (pins **Review Focus #1**):
- `parses valid multi-idea JSON and empty ideas array` — asserts `{"ideas": [...]}` returns typed array and `{"ideas": []}` returns `[]`.
- `strips markdown code fences and normalizes category case` — parses ```` ```json\n{"ideas":[{"category":"Business",...}]}\n``` ```` successfully.
- `enforces exactly 3 non-empty firstSteps by slicing extras or padding shortfalls` — given 5 steps returns first 3; given 1 step pads 2 actionable fallback steps so `firstSteps.length === 3` and none are empty.
- `drops invalid category entries when other valid ideas remain, and throws AIParseError on unrecoverable text` — `"Sorry, I cannot help"` throws `AIParseError`; `{}` without `ideas` array throws `AIParseError`; non-empty array with only `category: "errand"` throws `AIParseError`; array with 1 valid `'business'` and 1 invalid `'errand'` returns just the valid `'business'` idea.

In `src/ai/__tests__/providers.test.ts`:
- `demo provider splits business and content sentences and returns empty array for errands` — tests a mixed ramble yielding both `'business'` and `'content'` drafts, and `"buy milk and eggs"` yielding `[]`.
- `gemini provider calls generativelanguage endpoint with structured JSON config and returns parsed ideas` — stubs `globalThis.fetch`, checks URL contains `gemini-2.5-flash:generateContent`, checks `x-goog-api-key` header (so the key stays out of URL query logs), and checks inline `audio/mp4` base64 payload for `transcribeWithGemini`.
- `openai provider calls chat/completions and whisper-1 FormData endpoint` — stubs `globalThis.fetch`, checks `Authorization: Bearer` header, `gpt-4o-mini` JSON mode, and `FormData` upload to `/v1/audio/transcriptions` with `model: 'whisper-1'`.
- `client throws MissingApiKeyError when real provider has empty key and surfaces readable HTTP 401 message` — asserts `AIRequestError` on non-OK HTTP status.

- [ ] **Step 2: Run tests to verify failure**

Run: `npx vitest run src/ai/__tests__/`
Expected: FAIL with missing modules.

- [ ] **Step 3: Implement `prompts.ts`, `parser.ts`, `demoProvider.ts`, `geminiProvider.ts`, `openaiProvider.ts`, and `client.ts`**

Encode `Blob` to base64 using `FileReader` / `arrayBuffer` in `geminiProvider.ts`. Use `AbortController` with a 45-second timeout (`45_000` ms) for text calls and 90 seconds for audio transcription. Pass Gemini API key via the `x-goog-api-key` header. Set `ORGANIZE_SYSTEM_PROMPT` to explicitly instruct splitting multi-topic rambles, returning `{"ideas": []}` when there is no business/content idea (e.g., errands or unintelligible noise), and producing warm, concise, low-overwhelm 3-step plans (each step starting with a concrete verb). In `demoProvider.ts`, use simple keyword heuristics (business words: `sell`, `client`, `price`, `shop`, `pop-up`, `offer`, `service`, `product`, `business`, `launch`, `store`, `cart`, `course`; content words: `video`, `post`, `tiktok`, `reel`, `youtube`, `podcast`, `newsletter`, `content`, `thread`, `series`, `blog`, `script`, `story`, `filming`) split by sentence/clause to produce realistic sample summaries and 3 steps; return `[]` if neither matches (e.g., `"buy milk"`).

- [ ] **Step 4: Run tests and typecheck**

Run: `npx vitest run src/ai/__tests__/ && npx tsc --noEmit`
Expected: PASS and exit 0.

- [ ] **Step 5: Commit**

```bash
git add src/ai/
git commit -m "feat: add AI parser, Gemini, OpenAI, and Demo Mode providers"
```

---

### Task 4: Sync Coordinator (Save-First Pipeline, Audio Transcription, & Re-Sync Modes)

**Files:**
- Create: `/home/antigravity/brain-dump/src/sync/syncDump.ts`
- Test: `/home/antigravity/brain-dump/src/sync/__tests__/syncDump.test.ts`

**Interfaces:**
- Consumes: `db.ts` helpers (`saveDump`, `getDump`, `updateDump`, `saveAudioClip`, `getAudioClipsForDump`, `deleteAudioClip`, `saveIdeaCards`, `deleteIdeasForDump`), `ai/client.ts` (`analyzeDump`, `transcribeAudioClip`, `MissingApiKeyError`), `getActiveApiKey`, types from `src/types.ts`.
- Produces:
  - `export interface StagedAudioClip { mimeType: string; blob: Blob; durationMs: number; }`
  - `export interface SyncResult { dump: DumpRecord; cards: IdeaCardRecord[]; offlineQueued: boolean; needsApiKey: boolean; error?: string; }`
  - `createAndSyncDump(input: { rawText: string; audioClips?: StagedAudioClip[]; settings: AppSettings }): Promise<SyncResult>`
  - `retrySyncDump(dumpId: string, settings: AppSettings): Promise<SyncResult>`
  - `editAndResyncDump(dumpId: string, newRawText: string, mode: 'append' | 'replace', settings: AppSettings): Promise<SyncResult>`
  - `createManualCardFromDump(dumpId: string, draft: ExtractedIdeaDraft): Promise<IdeaCardRecord>`

- [ ] **Step 1: Write the failing sync tests**

Create `src/sync/__tests__/syncDump.test.ts` (mocking `../ai/client` and `navigator.onLine`):
- `persists raw dump before calling AI and keeps dump saved on network failure` — inside mocked `analyzeDump`, assert `getDump` already returns the saved record with `status: 'syncing'`; then reject with `new Error('Network down')` and assert dump ends with `status: 'failed'`, `errorMessage: 'Network down'`, and original `rawText` preserved.
- `queues dump as unsynced when offline or when no API key is configured` — `!navigator.onLine` returns `{ offlineQueued: true }` and `status: 'unsynced'`; empty key for `'gemini'` returns `{ needsApiKey: true }` and `status: 'unsynced'` without calling AI.
- `sets status synced_empty when AI returns zero ideas and supports manual card creation` — asserts `status === 'synced_empty'`, then calls `createManualCardFromDump` and verifies card linked with snapshotted `originalDumpText`.
- `transcribes queued audio clips in order, appends transcript, and deletes raw audio blobs after success` — stages 2 audio clips + typed `"Morning walk: "`, asserts `rawText` contains `"Morning walk: "` followed by clip 1 then clip 2 transcript, and `getAudioClipsForDump` returns `[]`.
- `preserves transcribed clip text and avoids duplicate transcription when summarization fails and user retries (Review Focus #2)` — clip 1 transcribes to `"Build a candle kit"`, `analyzeDump` rejects once with `"429 rate limit"`. Assert after attempt 1: `dump.rawText` contains `"Build a candle kit"`, `dump.audioClipIds` is `[]`, `getAudioClipsForDump` is `[]`, and `dump.status === 'failed'`. On retry (attempt 2), `analyzeDump` succeeds; assert `transcribeAudioClip` was called **only once total** and `"Build a candle kit"` appears **only once** in `dump.rawText`.
- `supports editAndResyncDump in both append and replace modes` — `'append'` keeps prior card and its checked step; `'replace'` deletes old linked cards and writes newly generated ones.

- [ ] **Step 2: Run tests to verify failure**

Run: `npx vitest run src/sync/__tests__/syncDump.test.ts`
Expected: FAIL with missing module `../syncDump`.

- [ ] **Step 3: Implement `src/sync/syncDump.ts`**

`createAndSyncDump` writes the `DumpRecord` and every `AudioClipRecord` to `IndexedDB` *before* calling `runSyncForDump(dumpId, settings, 'append')`. `retrySyncDump` calls `runSyncForDump(dumpId, settings, 'append')`. `editAndResyncDump` persists the updated `rawText` (and `updatedAt`) first, then calls `runSyncForDump(dumpId, settings, mode)`.

Follow strict sequence inside `runSyncForDump(dumpId, settings, resyncMode)`:
1. If `!navigator.onLine` -> leave `status: 'unsynced'`, return `{ offlineQueued: true, needsApiKey: false }`.
2. If `settings.provider !== 'demo' && !getActiveApiKey(settings)` -> leave `status: 'unsynced'`, return `{ offlineQueued: false, needsApiKey: true }`.
3. Update `status: 'syncing'`, `errorMessage: undefined`.
4. Loop ordered `AudioClipRecord` items: transcribe each clip; immediately append its transcript to `rawText`, remove its ID from `audioClipIds`, persist updated `DumpRecord` to `IndexedDB`, and call `deleteAudioClip(clip.id)`. (Guarantees retry after a later failure never duplicates transcription!)
5. If trimmed `rawText` is empty -> mark `status: 'synced_empty'`, return `cards: []`.
6. Call `analyzeDump(rawText, settings)`.
7. If `resyncMode === 'replace'`, call `deleteIdeasForDump(dumpId)`.
8. Build `IdeaCardRecord[]` with `originalDumpText: rawText`, `isDemo: settings.provider === 'demo'`, and 3 `{ id, text, done: false }` steps. Save cards if non-empty.
9. Update dump to `status: drafts.length > 0 ? 'synced' : 'synced_empty'`, `isDemo: settings.provider === 'demo'`, `syncedAt`.
10. On any thrown error in steps 4 or 6, catch, set `status: 'failed'` and `errorMessage: err instanceof Error ? err.message : 'Sync failed'`, and return `{ error }`.

- [ ] **Step 4: Run tests and typecheck**

Run: `npx vitest run src/sync/__tests__/syncDump.test.ts && npx tsc --noEmit`
Expected: PASS and exit 0.

- [ ] **Step 5: Commit**

```bash
git add src/sync/
git commit -m "feat: add save-first sync coordinator with safe audio retry and resync modes"
```

---

### Task 5: 3-Layer iPhone Voice Capture Controller

**Files:**
- Create: `/home/antigravity/brain-dump/src/voice/voiceController.ts`
- Create: `/home/antigravity/brain-dump/src/voice/useVoiceCapture.ts`
- Test: `/home/antigravity/brain-dump/src/voice/__tests__/voiceController.test.ts`

**Interfaces:**
- Consumes: `StagedAudioClip` from `src/sync/syncDump.ts`.
- Produces:
  - `MAX_CLIP_MS = 300_000` (5 minutes)
  - `WARNING_THRESHOLD_MS = 30_000` (countdown notice in final 30 seconds)
  - `export type VoiceMode = 'idle' | 'live_speech' | 'recording_audio';`
  - `export interface VoiceSnapshot { mode: VoiceMode; interimText: string; elapsedMs: number; remainingWarningSeconds: number | null; fallbackNotice: string | null; error: string | null; }`
  - `export interface VoiceControllerDeps { getText: () => string; setText: (next: string) => void; onAudioClipReady: (clip: StagedAudioClip) => void; onStateChange: (snapshot: VoiceSnapshot) => void; }`
  - `export function createVoiceController(deps: VoiceControllerDeps): { start(): Promise<void>; stop(): void; dispose(): void; getSnapshot(): VoiceSnapshot; }`
  - `export function useVoiceCapture(deps: { text: string; onTextChange: (next: string) => void; onAudioClipReady: (clip: StagedAudioClip) => void; }): VoiceSnapshot & { toggle: () => void; stop: () => void; }`

- [ ] **Step 1: Write the failing voice controller tests**

Create `src/voice/__tests__/voiceController.test.ts` (using fake `SpeechRecognition`, fake `MediaRecorder` / `navigator.mediaDevices.getUserMedia`, and `vi.useFakeTimers()`):
- `preserves pre-typed text and avoids duplicating cumulative webkitSpeechRecognition final results (Review Focus #3)` — seeds `text = 'Note: '`, fires cumulative result events (index 0 interim `'launch'`, index 0 final `'launch matcha'`, index 1 final `'and film a reel'`), stops, restarts a second session firing `'tomorrow'`; expects final text `'Note: launch matcha and film a reel tomorrow'` with zero duplicate words.
- `falls back automatically to MediaRecorder preferring audio/mp4 when SpeechRecognition is missing` — removes `SpeechRecognition`/`webkitSpeechRecognition`, stubs `MediaRecorder.isTypeSupported` returning `true` for `'audio/mp4'`, starts/stops, expects `fallbackNotice` populated and `onAudioClipReady` called with `mimeType: 'audio/mp4'`.
- `falls back to MediaRecorder when live speech emits service-not-allowed or language-not-supported` — simulates `onerror({ error: 'service-not-allowed' })` and asserts mode transitions cleanly to `'recording_audio'`.
- `shows 30-second countdown warning at 270s and auto-stops at 300s producing clip` — advances timers to `270_000` asserting `remainingWarningSeconds === 30`, advances to `300_000` asserting `mode === 'idle'` and `onAudioClipReady` called with `durationMs >= 300_000`.

- [ ] **Step 2: Run tests to verify failure**

Run: `npx vitest run src/voice/__tests__/voiceController.test.ts`
Expected: FAIL with missing module `../voiceController`.

- [ ] **Step 3: Implement `src/voice/voiceController.ts` and `src/voice/useVoiceCapture.ts`**

Track `baseText` at session start and maintain a `finalSegments: Map<number, string>` (or index-tracked array) per `SpeechRecognition` session so cumulative `event.results` never re-append earlier finalized phrases; when joining `baseText` + finalized transcript, insert a single space only if `baseText` is non-empty and does not end with whitespace. For Layer 2 `MediaRecorder`, check `isTypeSupported('audio/mp4')`, then `'audio/webm;codecs=opus'`, then `'audio/webm'`, otherwise `''`. Stop all media stream tracks on stop/dispose. Clear interval/timeout handles in `stop()` and `dispose()`. Use refs inside `useVoiceCapture` so callbacks always read latest `text`.

- [ ] **Step 4: Run tests and typecheck**

Run: `npx vitest run src/voice/__tests__/voiceController.test.ts && npx tsc --noEmit`
Expected: PASS and exit 0.

- [ ] **Step 5: Commit**

```bash
git add src/voice/
git commit -m "feat: add 3-layer iPhone voice capture controller with 5-minute clip cap"
```

---

### Task 6: Copy Formatters, iOS Clipboard Helper, & Bin Components (Business, Content, All Dumps)

**Files:**
- Create: `/home/antigravity/brain-dump/src/copy/formatters.ts`
- Create: `/home/antigravity/brain-dump/src/copy/clipboard.ts`
- Create: `/home/antigravity/brain-dump/src/components/IdeaCard.tsx`
- Create: `/home/antigravity/brain-dump/src/components/BinView.tsx`
- Create: `/home/antigravity/brain-dump/src/components/AllDumpsView.tsx`
- Test: `/home/antigravity/brain-dump/src/copy/__tests__/copy.test.ts`
- Test: `/home/antigravity/brain-dump/src/components/__tests__/BinsAndDumps.test.tsx`

**Interfaces:**
- Consumes: `IdeaCardRecord`, `DumpRecord`, `BinCategory`, `ExtractedIdeaDraft` from `src/types.ts`.
- Produces:
  - `src/copy/formatters.ts`:
    - `formatSummaryCopy(card: IdeaCardRecord): string` (bin label + title + summary + numbered 3 First Steps)
    - `formatAiPromptCopy(card: IdeaCardRecord): string` (includes title, summary, `originalDumpText`, 3 steps, and instruction to break Step 1 into a concrete under-30-minute action today and ask at most 2 clarifying questions)
  - `src/copy/clipboard.ts`:
    - `copyTextToClipboard(text: string): Promise<boolean>`
  - `src/components/IdeaCard.tsx`:
    - `export function IdeaCard(props: { card: IdeaCardRecord; onToggleStep: (cardId: string, stepId: string) => void; onMoveCategory: (cardId: string, target: BinCategory) => void; onUpdateCard: (cardId: string, patch: { title: string; summary: string; firstSteps: IdeaCardRecord['firstSteps'] }) => void; onDeleteCard: (cardId: string) => void; onNotify: (message: string) => void; })`
  - `src/components/BinView.tsx`:
    - `export function BinView(props: { category: BinCategory; cards: IdeaCardRecord[]; onToggleStep: ...; onMoveCategory: ...; onUpdateCard: ...; onDeleteCard: ...; onNotify: (message: string) => void; })`
  - `src/components/AllDumpsView.tsx`:
    - `export function AllDumpsView(props: { dumps: DumpRecord[]; ideasByDumpId: Record<string, IdeaCardRecord[]>; onRetrySync: (dumpId: string) => void; onEditAndResync: (dumpId: string, newRawText: string, mode: 'append' | 'replace') => void; onUpdateUnsyncedDump: (dumpId: string, newRawText: string) => void; onDeleteDump: (dumpId: string, deleteLinkedCards: boolean) => void; onCreateManualCard: (dumpId: string, draft: ExtractedIdeaDraft) => void; onNotify: (message: string) => void; })`

- [ ] **Step 1: Write the failing copy and component tests**

In `src/copy/__tests__/copy.test.ts` (pins **Review Focus #4**):
- `formatSummaryCopy and formatAiPromptCopy include bin label, 3 steps, and under-30-minute coaching instructions` — checks exact key sections (`[Business]`, `1.`, `2.`, `3.`, `under 30 minutes`, `at most 2 clarifying questions`, and `originalDumpText`).
- `copyTextToClipboard falls back to read-only 16px textarea + execCommand when clipboard.writeText rejects` — mocks `navigator.clipboard.writeText` rejecting, spies on `document.execCommand`, asserts textarea created with `fontSize: '16px'` and `readOnly: true`, cleaned up afterward, returns `true`.

In `src/components/__tests__/BinsAndDumps.test.tsx`:
- `IdeaCard toggles step, flips bin, edits title/summary, expands original dump, and copies summary/prompt` — renders a Business card, checks step 1, clicks **Move to Content**, expands **Original dump**, edits and saves title, clicks **Copy AI Prompt** verifying callback notification `"Copied AI prompt"`.
- `AllDumpsView shows Synced · No ideas found with Create Card Manually button` — verifies manual form submits `ExtractedIdeaDraft` to `onCreateManualCard`.
- `AllDumpsView delete dialog keeps linked cards unchecked by default and passes true when checked` — clicks Delete on a dump with 2 linked cards, verifies checkbox `"Also delete 2 linked idea cards"` starts unchecked, confirms once (`false`), repeats checking it (`true`).
- `AllDumpsView Edit & Re-Sync dialog offers Add new cards and Replace linked cards` — clicks **Edit & Re-Sync** on a synced dump, modifies text, clicks **Replace linked cards**, verifies `onEditAndResync(id, text, 'replace')`.

- [ ] **Step 2: Run tests to verify failure**

Run: `npx vitest run src/copy/__tests__/copy.test.ts src/components/__tests__/BinsAndDumps.test.tsx`
Expected: FAIL with missing modules.

- [ ] **Step 3: Implement `formatters.ts`, `clipboard.ts`, `IdeaCard.tsx`, `BinView.tsx`, and `AllDumpsView.tsx`**

Use accessible button labels and large touch targets (`min-height: 44px`). Display subtle **Demo** badge whenever `isDemo === true`. On `IdeaCard`, show `"Copied ✓"` feedback directly on the clicked copy button for 1.8s in addition to calling `onNotify`. In `AllDumpsView`, show clear status pills (`Unsynced`, `Syncing…`, `Synced`, `Synced · No ideas found`, `Sync Failed`), audio-clip count indicator when `audioClipIds.length > 0`, **Sync / Retry** button, and **Copy Raw Dump**.

- [ ] **Step 4: Run tests and typecheck**

Run: `npx vitest run src/copy/__tests__/ src/components/__tests__/BinsAndDumps.test.tsx && npx tsc --noEmit`
Expected: PASS and exit 0.

- [ ] **Step 5: Commit**

```bash
git add src/copy/ src/components/IdeaCard.tsx src/components/BinView.tsx src/components/AllDumpsView.tsx src/components/__tests__/
git commit -m "feat: add copy formatters, iOS clipboard fallback, and Bin/All Dumps views"
```

---

### Task 7: Dump Screen, Safari Install Guard, Settings Sheet, 4-Tab App Shell, & GitHub Pages Workflow

**Files:**
- Create: `/home/antigravity/brain-dump/src/components/DumpView.tsx`
- Create: `/home/antigravity/brain-dump/src/components/SafariInstallGuard.tsx`
- Create: `/home/antigravity/brain-dump/src/components/SettingsSheet.tsx`
- Modify: `/home/antigravity/brain-dump/src/App.tsx`
- Create: `/home/antigravity/brain-dump/src/styles/app.css`
- Modify: `/home/antigravity/brain-dump/src/main.tsx` (import `./styles/app.css`)
- Create: `/home/antigravity/brain-dump/.github/workflows/deploy.yml`
- Test: `/home/antigravity/brain-dump/src/__tests__/AppFlow.test.tsx`

**Interfaces:**
- Consumes: `settings.ts`, `db.ts`, `backup.ts`, `ai/client.ts`, `sync/syncDump.ts`, `voice/useVoiceCapture.ts`, `IdeaCard.tsx`, `BinView.tsx`, `AllDumpsView.tsx`.
- Produces: complete installable **SparkBin** PWA wired end-to-end with `.github/workflows/deploy.yml` deploying `dist/` to GitHub Pages on pushes to `main`.

- [ ] **Step 1: Write the failing end-to-end app flow tests**

Create `src/__tests__/AppFlow.test.tsx` (using real `fake-indexeddb`, `localStorage`, and mocked `navigator.clipboard`):
- `captures a mixed ramble in Demo Mode, syncs into Business and Content tabs with badge counts, and clears demo items from Settings` — switches to Demo Mode via the friendly no-key setup sheet after tapping **Sync**, verifies **Business (1)** and **Content (1)** badges update, views card in **Business**, checks **All Dumps** shows the raw dump, opens **Settings**, taps **Clear Demo Items**, and verifies counts drop to `0`.
- `shows Add to Home Screen First guard in regular iOS Safari before API key entry, with Demo Mode and Continue options` — mocks iPhone Safari UA + non-standalone, verifies guard text mentioning `Share` and `Add to Home Screen`, taps **Preview in Demo Mode** verifying provider becomes `'demo'`.
- `renders Settings privacy note explaining unpaid Gemini tier vs paid billing or OpenAI` — opens Settings, asserts privacy note mentions Google's unpaid free tier and paid/no-training alternatives (Gemini paid billing or OpenAI API).
- `keeps all editable text inputs at >= 16px in app.css` — reads `src/styles/app.css` via `fs` (or Vite raw import) and verifies `font-size: 16px` rule applies to `input, textarea, select`.

- [ ] **Step 2: Run tests to verify failure**

Run: `npx vitest run src/__tests__/AppFlow.test.tsx`
Expected: FAIL because `App.tsx` is still the placeholder.

- [ ] **Step 3: Implement `DumpView.tsx`, `SafariInstallGuard.tsx`, `SettingsSheet.tsx`, `App.tsx`, `src/styles/app.css`, and `.github/workflows/deploy.yml`**

Key UX details from the spec:
- **Design aesthetic:** Calm warm-alabaster background (`#f7f4ef`), crisp white rounded cards (`#ffffff`), soft hairline borders (`#e8e2d9`), deep slate ink (`#1f2428`), Business badge/accent deep teal-emerald (`#0f766e` on `#e6f4f1`), Content badge/accent warm terracotta-coral (`#c2410c` on `#ffefe8`), subtle Demo pill (`#6d28d9` on `#f3e8ff`), system sans-serif stack (`-apple-system, BlinkMacSystemFont, ...`).
- **`DumpView.tsx`:** Zero pre-dump categories or titles—just a spacious auto-growing `16px+` `<textarea>`, live speech / audio clip **Record** button (`useVoiceCapture`), queued audio clip chips (removable before sync) with 30-second countdown warning, subtle hint for iPhone keyboard mic, and a prominent thumb-friendly **Sync** button. Clears the composer immediately once `createAndSyncDump` writes the raw dump locally (even if offline or queued) so she can keep dumping right away.
- **`SafariInstallGuard.tsx`:** Triggered when `isIosSafariBrowser()` && `!settings.safariContinueDismissed`, guiding **Share → Add to Home Screen** before API key entry, with **Preview in Demo Mode** and **Continue in browser anyway** buttons.
- **`SettingsSheet.tsx`:** AI provider dropdown (**Google Gemini `gemini-2.5-flash`**, **OpenAI `gpt-4o-mini`**, **Demo Mode**), masked API key input, plain-English privacy note on Google's unpaid free tier vs. paid/no-training tiers, **Test Connection** button with live status, **Add to iPhone Home Screen** visual steps, **Clear Demo Items** button (showing count derived from `dumps` + `ideas` when demo items exist), and **Export JSON Backup** (warns if `countUnsyncedAudioDumps() > 0`) / **Import JSON Backup** file picker with Merge-by-ID default and optional **Replace all local data** confirmation.
- **`App.tsx`:** Requests `navigator.storage?.persist?.()` silently on mount. Renders header (`SparkBin` + Settings gear), active tab view, toast notifications (including brief **Undo** toast calling `saveIdeaCards([deletedCard])` when deleting a single card), friendly 3-step no-key Setup Modal triggered when Sync returns `{ needsApiKey: true }` (offering **Try Demo Mode** or **Open Settings**), and 4-tab fixed bottom nav (**Dump**, **Business**, **Content**, **All Dumps**) with safe-area bottom inset padding.
- **`.github/workflows/deploy.yml`:** Official GitHub Pages workflow (`actions/checkout@v4`, `actions/setup-node@v4` Node 22, `npm ci`, `npm run build`, `actions/upload-pages-artifact@v3` on `./dist`, `actions/deploy-pages@v4`).

- [ ] **Step 4: Run full test suite, typecheck, and production PWA build**

Run: `npm test && npx tsc --noEmit && npm run build && ls -la dist/ dist/manifest.webmanifest dist/sw.js`
Expected: ALL tests pass, `tsc` exits 0, `dist/manifest.webmanifest` and `dist/sw.js` exist with zero warnings/errors blocking build.

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "feat: complete SparkBin 4-tab PWA shell, settings, styles, and GitHub Pages workflow"
```

---

## Verification After Task 7 (Handoff Readiness)
- Verify `git status` is clean inside `/home/antigravity/brain-dump`.
- Verify `dist/manifest.webmanifest` contains `"display":"standalone"` and relative icon paths.
- Preview the built app visually inside the conversation's sandbox if requested or confirm live deployment once pushed to GitHub Pages under `beando2122`.
