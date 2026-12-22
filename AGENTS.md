# SiYuan (思源笔记) — Nimi App Engineering Guide

This repository contains the Nimi v2 local-first native Electron adaptation of **SiYuan** (`io.github.nimiplatform.siyuan`, carrier `native`, dev renderer port `4495`).

## Product & Non-Intrusive Boundaries

- Preserve upstream AGPL-3.0 `LICENSE`, the embedded real upstream SiYuan Go + SQLite FTS5/SQLCipher kernel (`kernel/`), and the full Webpack desktop block editor (`app/`).
- Keep all core PKM workflows (notebooks, documents, typed blocks with stable SiYuan Block IDs, `((block-ref))` backlinks, SQLite FTS5 full-text search, SQL queries, and flashcards) 100% functional offline without Nimi sign-in.
- Mount `<nimi-shell app-id="io.github.nimiplatform.siyuan"></nimi-shell>` as an empty sibling of `#app` in `index.html`.
- Keep Knowledge Copilot (`assistant` slot) strictly on demand via the subtle floating Copilot trigger (`Alt+K`) with zero persistent Nimi status bars or duplicate model chrome.
- Enforce cross-window, reload, notebook, workspace, and account/session write fencing (epoch + `AbortSignal`) on both the renderer overlay and Electron main-process host, and unconditionally stop the SiYuan kernel and reset windows on Desktop `onSessionInvalidated`.
- Provide `io.github.nimiplatform.siyuan.knowledge.v1` (`knowledge.list_notebooks`, `knowledge.search_blocks`, `knowledge.append_note`) via the fenced Electron main-process companion (`src-electron/knowledge-companion.ts`).

<!-- nimicoding:managed:agents:start -->
# Nimi Coding Managed Block

- Canonical product authority lives under `.nimi/spec/**` (`*.authority.yaml` or `*.authority.md` only). Keep derived and local verification output under `.nimi/local/**`; it is never product authority.
- Invoke the pinned project-local CLI as `pnpm exec nimicoding` from the repository root (never a global `nimicoding` binary in `PATH`). Routine implementation against settled contracts needs no authority call; query on demand when editing `.nimi/spec/**` or resolving an authority, ownership, static-dependency, or explicit-link question.
- Before editing authority, running authority or code queries, or adding `@nimi-authority` markers, read `.nimi/methodology/authority-authoring.yaml` on demand for full commands, budgets, boundaries, and examples.
- After editing `.nimi/spec/**`, run `pnpm exec nimicoding authority fmt` on each changed file, then `pnpm exec nimicoding authority check .nimi/spec` on the complete canonical root. Refused, missing, or incomplete results supply no usable context; pause only decisions that depend on them.
<!-- nimicoding:managed:agents:end -->

<!-- nimi-app:managed:start -->
## Nimi App development

- For Nimi feasibility, integration, upgrades, Home introductions, verification or release, use the [App lifecycle guide](.agents/skills/nimi-app-lifecycle/SKILL.md) and the relevant scenario. Follow this App's own guides for business tasks.
- Keep the user's scope and decisions. Audits and plans deliver evidence and recommendations. Implement only when authorized. Recheck earlier assumptions if inputs change.
- `nimi.app.yaml` v2 declares intent. `package.json` supplies the version. Preserve the App's Host, product logic, accounts, registry ranges and licenses. Use the public SDK and App Shell for Nimi access.
- **Keep integration non-intrusive and ownership clear**: Nimi Center (`<nimi-shell>`) owns sign-in, PC connection status, transient reconnect notices and model selection. Mount `<nimi-shell>` as an empty sibling (never wrap the App root) and gate Nimi actions on demand with `requireNimiRuntime()`. Do not add persistent Nimi status bars, connection badges or optional-slot nags to App headers, sidebars or onboarding. Unauthenticated usage, draft lifecycle and local/managed storage strategy belong strictly to the App, not Nimi.
- Keep the English Home introduction in `NIMI_APP.md` and translations in `NIMI_APP.<lang>.md` for other languages. Keep App-specific instructions outside this managed block and the lifecycle skill directory.
- Verify the actual user outcome. Report command checks separately and mark relevant unrun paths `NOT-VERIFIED` with their impact.
<!-- nimi-app:managed:end -->
