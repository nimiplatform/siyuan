# SiYuan (思源笔记) — Nimi Local-First Edition

Local-first block-level PKM workstation adapted from [siyuan-note/siyuan](https://github.com/siyuan-note/siyuan) (upstream baseline commit `b490d02`, AGPL-3.0) for Nimi (`managed-web` + `web`).

## Highlights

- **Block-Level Outliner (`src/core/blocks.ts`)**: Hierarchical notebooks → documents → typed blocks (`heading`, `paragraph`, `callout`, `todo`, `code`, `quote`, `math`) with stable SiYuan Block IDs (`YYYYMMDDHHmmss-xxxxxxx`), inline `((block-id "anchor"))` references and `[[Wiki Links]]` with hover previews and click-to-jump.
- **Backlinks & Interactive SVG Knowledge Graph**: Automatic incoming backlinks, outgoing references, document outline (TOC), and an interactive notebook-colored Knowledge Graph SVG.
- **SQL-like Block Query Studio & FSRS Flashcards**: Filter blocks across notebooks (`type:todo status:open`, `#architecture`, `notebook:engineering`, `has:flashcard`) and review marked blocks with `Again / Hard / Good / Easy` interval scheduling.
- **Offline Portability**: Full SiYuan JSON Workspace Archive and Markdown + Frontmatter export/import backed by `localStorage`.
- **Non-Intrusive Nimi v2 Integration**:
  - Empty sibling `<nimi-shell app-id="io.github.nimiplatform.siyuan"></nimi-shell>` in `index.html`.
  - On-demand AI Knowledge Synthesizer Drawer (`knowledge_synthesizer` slot) with `<nimi-model-pill slot-id="knowledge_synthesizer">`.
  - Passive cross-app integration provider `io.github.nimiplatform.siyuan.notes.v1` (`notes.list`, `notes.create_note`).

## Development

```bash
pnpm install
pnpm exec nimi-app sync
pnpm run dev:web       # http://127.0.0.1:4495
pnpm exec tsc --noEmit
pnpm test
pnpm run build && pnpm run build:web
pnpm exec nimi-app check --json
pnpm exec nimi-app pack --target desktop-universal --json
```

## License

Preserves upstream [AGPL-3.0](./LICENSE).
