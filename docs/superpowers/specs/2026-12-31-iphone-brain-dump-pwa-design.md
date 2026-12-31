# iPhone Brain-Dump App (Home Screen PWA) — Design Document

**Date:** 2026-12-31  
**Status:** Ready for approval (builder check complete)

## 1. Intent & Why

This is a personal daily tool built for the user's partner to use on her iPhone. It addresses two specific bottlenecks that keep her ideas from turning into action:

1. **Getting ideas out & organized:** She has frequent business and content ideas, but they get stuck or scattered when capturing them requires structure up front.
2. **Knowing how to make an idea happen:** Even when she writes or talks an idea out, she struggles with turning it into concrete steps to complete it.

**Core loop:** Open the app on her iPhone → dump raw thoughts by voice or text with zero setup → tap **Sync** → the raw dump is saved permanently in an overall bin (**All Dumps**) while AI summarizes each distinct idea with starter steps and routes it into **Business** or **Content** → browse either bin and copy the summary (or a ready-to-paste AI coaching prompt) in one tap to continue in ChatGPT, Claude, Gemini, or another AI model.

## 2. Goals, Non-Goals, and Anti-Goals

### Goals
- **Zero-friction capture on iPhone:** Instant launch into voice or text brain-dumping, tuned for one-handed iPhone use and installed as an iOS Home Screen Progressive Web App (standalone full-screen mode, safe-area insets, large touch targets).
- **Reliable, ramble-friendly Sync:** Save the raw dump immediately on-device before any network call, split rambling dumps into zero, one, or more distinct ideas, classify each into **Business** or **Content**, and generate a clear title, short summary, and **3 bite-sized "First Steps"** so she immediately sees how to start.
- **One-tap copy for other AI models:** Provide effortless one-tap **Copy Summary** and **Copy AI Prompt** buttons on every Business and Content card.
- **Strictly on-phone-only storage:** Zero sign-in, zero accounts, and zero cloud database. All dumps, idea cards, and optional queued audio drafts live locally in `IndexedDB` on her iPhone, paired with persistent storage requests and manual local JSON export/import backup.
- **Graceful offline capture:** If she captures a dump without signal (or before configuring an AI key), it saves safely in **All Dumps** as `Unsynced` and can be synced with one tap later.

### Non-Goals
- Cloud database, user authentication, cross-device sync, or server-side storage (explicitly ruled out by user: **on-phone only**).
- Full project management (calendars, push reminders, Kanban boards, nested tag hierarchies, or multi-level task trees beyond the 3 starter steps).
- Native App Store publishing or paid Apple Developer account distribution.
- Full multi-turn AI chat inside the app (external AI apps handle deep execution conversations via the copied prompt).

### Anti-Goals (failure modes even if technically functional)
- Requiring her to pick a title, category, or bin *before* dumping (capture must stay pure brain-dump first; AI organizes on **Sync**).
- Producing dry summaries that recap her words without giving concrete next steps.
- Ever losing a raw dump due to an AI network failure, offline state, timeout, or invalid API key.
- Cluttering the daily capture screen with API configuration controls once set up.

## 3. Constraints

- **iOS Safari & Standalone Home Screen PWA:** Must include a Web App Manifest (`display: "standalone"`), Apple Home Screen meta tags (`apple-mobile-web-app-capable`, status bar style, title), an Apple touch icon, a Service Worker caching the static app shell for instant offline launch, `100dvh` layout with `env(safe-area-inset-*)` padding, and `font-size >= 16px` on all editable fields so iOS Safari never auto-zooms on focus.
- **On-Device Storage & Privacy:** All dumps, idea cards, and queued audio blobs stay in `IndexedDB` on her iPhone. Settings and her AI API key stay in `localStorage` on her iPhone only and are sent solely over HTTPS directly from her browser to the AI provider she selects (`generativelanguage.googleapis.com` or `api.openai.com`).
- **Static HTTPS Hosting & Origin Stability:** Purely static client-side bundle hosted on a permanent HTTPS origin—defaulting to **GitHub Pages** under the user's connected GitHub account `beando2122` at \$0/month `(Our Call)`. Because free GitHub Pages uses a **public** repository, only the static app shell lives in the repo (zero user data, dumps, or API keys ever touch GitHub). Choosing the final origin up front matters because iOS binds both the Home Screen install and `IndexedDB`/`localStorage` to the exact origin URL.

## 4. Approaches Considered & Chosen

| Approach | Summary | Trade-offs | Status |
| --- | --- | --- | --- |
| **Option 1: Installable iPhone Home Screen Web App (PWA)** | Static HTTPS PWA added to iPhone Home Screen; 100% on-phone `IndexedDB` storage; voice + text capture; direct browser-to-AI call on **Sync**. | Works on her iPhone immediately at \$0, never expires, needs no Mac/Xcode or \$99/year developer fee, and keeps all data on-device. Trades off needing internet at the moment she taps **Sync** (offline drafts queue safely) and being ~95% native feel instead of an App Store binary. | **Chosen by user** |
| **Option 2: React Native (Expo) iOS App** | Native TypeScript + Expo app using on-phone `SQLite`, native speech recognition, and direct AI API calls. | True native animations, haptics, and mic integration, plus an App Store path. Requires either launching via Expo Go or paying \$99/year for TestFlight builds that expire every 90 days. | Rejected |
| **Option 3: Native SwiftUI iOS App (Xcode)** | Pure SwiftUI + `SwiftData` Xcode project using Apple `SFSpeechRecognizer` and optional on-device summarization on newer iPhones. | 100% native look and offline transcription. Requires a Mac with Xcode, and free installs expire and stop opening every 7 days without a \$99/year Apple Developer account. | Rejected |

## 5. How the App Works

### Decided by User
- Capture thoughts on an iPhone via **voice or text**, then tap **Sync**.
- **Sync** saves the raw dump into an overall bin (**All Dumps**), summarizes it with AI, and categorizes it into separate **Business** and **Content** bins.
- Opening **Business** or **Content** shows the summarized dumps, designed to be easy to copy in one tap for use in other AI models.
- **On-phone only** storage (no sign-in, no cloud backup).
- Built as **Option 1** (installable iPhone Home Screen Web App / PWA).

### Our Calls (proposals for user review)

#### Idea Cards & Bin Routing
- **Action-oriented Idea Cards `(Our Call)`:** Every card inside **Business** and **Content** contains:
  - A concise **title** (3–7 words).
  - A **summary** (2–3 encouraging, plain-English sentences capturing the essence of the idea).
  - **3 bite-sized "First Steps"** to make it happen, each with an optional tap-to-check checkbox persisted locally so she can mark progress right on the card.
  - An expandable **Original dump** drawer showing a snapshot of the exact raw words behind the card.
  - A one-tap **Move to Content / Move to Business** toggle so she can refile any borderline idea immediately.
- **Multi-idea Ramble Splitting & Zero-Idea Dumps `(Our Call)`:** Each brain dump stays intact as one chronological record inside **All Dumps**. When synced, AI extracts **0, 1, or more distinct idea cards** from that dump:
  - A multi-topic ramble (e.g., a pop-up business idea plus a TikTok series idea) splits into separate cards in **Business** and **Content**, both linked back to the same raw dump.
  - A cohesive idea spanning both bins goes to the primary intent; she can flip it in one tap.
  - If a dump has no business or content idea (e.g., a personal errand, accidental tap, or unintelligible audio), no card is forced and the 4-tab layout stays clean. Instead, the raw dump is marked `Synced · No ideas found` in **All Dumps**, preserving her raw text with a one-tap **Create Card Manually** action if she wants to promote it anyway.
- **Two One-Tap Copy Modes `(Our Call)`:**
  - **Copy Summary:** Copies clean markdown/plain text with the bin label, title, summary, and 3 first steps.
  - **Copy AI Prompt:** Copies a ready-to-paste coaching prompt wrapping the idea title, summary, raw dump excerpt, and 3 starter steps, asking ChatGPT/Claude/Gemini to break Step 1 into a concrete under-30-minute action she can do today and ask at most 2 clarifying questions.

#### Voice Capture (3-Layer iPhone Strategy)
- **Layer 1 — In-app Tap-to-Talk Mic (Live Speech) `(Our Call)`:** Uses `SpeechRecognition` / `webkitSpeechRecognition` (`continuous: true`, `interimResults: true`) to stream live text directly into the dump box so she can pause, edit by hand, and continue talking in the same dump.
- **Layer 2 — Recorded Audio Fallback `(Our Call)`:** If live speech recognition is unavailable or fails in iOS standalone mode, automatically switches to `MediaRecorder` (`audio/mp4` on iOS WebKit / `audio/webm` fallback).
  - **Mixed text + multiple clips:** A single unsynced dump supports typed text plus an ordered list of audio clips (`audioClips[]`), so she can pause, jot a note, and record another clip in the same dump.
  - **5-minute clip cap:** Each individual fallback audio clip caps at **5 minutes** (with a countdown notice in the final 30 seconds and an easy option to start a new clip), keeping every upload safely under both Gemini inline audio (~15 MB) and OpenAI Whisper (25 MB) limits without needing chunking or server upload APIs.
  - **Audio retention:** While unsynced or offline, audio blobs stay safely queued in `IndexedDB`. On **Sync**, clips transcribe in order and append to the dump's typed text in **All Dumps**. Once transcription and summarization succeed, raw audio blobs are **automatically deleted** to conserve iPhone storage (the full text transcript stays permanently in **All Dumps**).
- **Layer 3 — iOS Native Keyboard Dictation `(Our Call)`:** The plain `<textarea>` always supports Apple's built-in iPhone keyboard microphone button with zero extra browser permissions.

#### AI Provider, Privacy Note & Demo Mode
- **Provider options `(Our Call)`:** Defaults to **Google Gemini (`gemini-2.5-flash`)** for fast structured JSON output, native `audio/mp4` audio handling, and an easy Google AI Studio setup path; also supports **OpenAI (`gpt-4o-mini` + Whisper for audio fallback)** in Settings.
- **Transparent API privacy note `(Our Call)`:** Because Google's *unpaid* Gemini API tier permits submitted prompts/audio to improve Google models (unlike paid Gemini billing or OpenAI's API default), the one-time API setup sheet displays a clear, plain-English privacy note explaining that choice so she can pick either a free key for casual brainstorming or a paid/no-training key (Gemini paid billing or OpenAI API) for sensitive business ideas.
- **Demo Mode & transition `(Our Call)`:** Includes a clearly labeled **Demo Mode** (local rule-based sample summarizer) so the full Capture → Sync → Bins → Copy flow can be tried immediately before adding an API key. Demo-created dumps and cards carry a subtle **Demo** badge (`isDemo: true`). Attempting a real Sync with no key shows a friendly 3-step setup sheet with a **Try Demo Mode** option. Once a real API key is saved, Settings (and the setup confirmation banner) offers both a one-tap **Clear Demo Items** button and per-dump **Re-sync with Real AI**.

#### Navigation, Safari Install Guard & Data Lifecycle
- **4-Tab Bottom Navigation + Settings Sheet `(Our Call)`:**
  - Bottom tabs in iPhone thumb reach: **Dump** (default launch screen), **Business** (with count badge), **Content** (with count badge), and **All Dumps** (chronological raw dump log showing status—`Unsynced`, `Synced`, `Synced · No ideas found`, or `Sync Failed`—one-tap **Sync / Retry**, and **Copy Raw Dump**).
  - Top-right **Settings** gear opens a sheet containing: AI provider & API key (stored locally, with **Test Connection**), an **Add to iPhone Home Screen** visual guide, **Clear Demo Items**, and one-tap **Export / Import JSON Backup** to iPhone Files.
- **iOS Safari vs. Home Screen Storage Isolation Guard `(Our Call)`:** On iOS, regular Safari tabs and Home Screen PWAs maintain completely separate `IndexedDB` and `localStorage` containers. When opened inside regular iPhone Safari (not standalone mode), the app displays a prominent **Add to Home Screen First** onboarding card guiding her through **Share → Add to Home Screen** before API key entry so her key and first dumps don't vanish when she switches to the Home Screen icon. She can still tap **Preview in Demo Mode** right away, or **Continue in browser anyway** (with a brief warning about separate storage).
- **Dump ↔ Card Lifecycle, Editing & Deletion `(Our Call)`:**
  - Every card snapshots its `originalDumpText` so cards never break if their source dump is deleted or edited.
  - **Unsynced dumps** are freely editable in place. **Synced dumps** offer **Edit & Re-Sync**, prompting **Add new cards** (preserves existing cards and checked steps) or **Replace linked cards** (explicitly warns that edits/checkmarks on those old cards will be replaced).
  - Deleting a **card** leaves the raw dump intact in **All Dumps**. Deleting a **synced raw dump** keeps its linked Business/Content cards by default, with an optional unchecked checkbox (`Also delete N linked idea cards`) in the confirmation dialog. Card titles, summaries, and steps remain directly editable before copying, with a brief undo toast for deletions where feasible.
- **JSON Backup Export & Import `(Our Call)`:**
  - **Text-only backup:** Exports dumps, idea cards, checked steps, and non-secret preferences as a versioned JSON file. **Never includes the API key** (so saving to iPhone Files / iCloud Drive never exposes a plaintext secret) and **excludes raw audio blobs** (preventing Safari memory crashes); if any unsynced audio dumps exist, the export sheet warns her to sync them first or notes they won't be included.
  - **Merge by default:** Importing a backup defaults to **Merge by ID** (adds missing dumps/cards; if an item ID exists on both sides, keeps the newer `updatedAt` timestamp), with an optional **Replace all local data** toggle gated behind a destructive-action confirmation.

## 6. What's Left to the Builder

- Concrete frontend stack and tooling choices for the static PWA (for example: Vite + React + TypeScript, styling setup, `IndexedDB` wrapper, Vitest test suite, and GitHub Pages build/deploy workflow).
- Visual design system: calm, uncluttered, iOS-inspired typography, spacing, icons, and distinct accent badges separating **Business** and **Content** bins.
- Exact AI system prompt wording, structured JSON output schema, runtime validation, timeout/retry handling, and handling of iOS clipboard API fallbacks.
- Specific PWA icon artwork and splash/manifest metadata values.
