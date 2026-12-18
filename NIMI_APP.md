# SiYuan — Block-Level Personal Knowledge Management Workstation

SiYuan is a local-first bilingual Chinese and English block-level personal knowledge management (PKM) workstation inspired by SiYuan Note. Organize hierarchical notebooks and documents composed of addressable typed blocks with stable SiYuan Block IDs, connect ideas with bidirectional `((block-id "anchor"))` references and `[[Wiki Links]]`, explore your vault in an interactive Knowledge Graph, query blocks with SQL-like filters, review spaced-repetition Flashcards, and invoke an optional **AI Knowledge Synthesizer** on demand.

## First Steps

1. **Explore the preloaded bilingual knowledge base immediately** — SiYuan opens directly into a local workspace seeded with three notebooks (*PKM*, *Engineering*, and *Reading*) and 10 interlinked documents. No sign-in, Go kernel server, or external database is required to write, link, graph, query, review flashcards, or export.
2. **Edit block-level outliner documents** — Expand notebooks in the left document tree, open or create documents, and compose typed blocks (`heading`, `paragraph`, `callout`, `todo`, `code`, `quote`, `math`). Every block carries a stable SiYuan Block ID (such as `20260418102030-a1b2c3d`) that you can copy and cite anywhere.
3. **Link ideas with hover previews and backlinks** — Write `((block-id "anchor"))` block references or `[[Note Title]]` wiki links inside any block. Hover over a link to preview the target block in place, click to jump straight to it, and inspect automatic **Incoming Backlinks**, **Outgoing References**, and the **Document Outline (TOC)** in the right inspector pane.
4. **Navigate the Interactive Knowledge Graph** — Switch to **Graph** to inspect your entire vault as a clickable SVG network colored by notebook, distinguishing block references from wiki links. Click any node to view its connections or open the document in the editor.
5. **Query blocks and review Flashcards** — Use **Query Studio** to filter blocks across all notebooks with concise SQL-like expressions (such as `type:todo status:open`, `#architecture`, `notebook:engineering`, or `has:flashcard`). Mark any block as a Flashcard and switch to **Flashcards** to review due cards with FSRS-inspired `Again`, `Hard`, `Good`, and `Easy` interval scheduling.
6. **Export and import offline archives** — Export your entire workspace as a portable SiYuan JSON archive or Markdown with YAML frontmatter, or import existing JSON archives and Markdown files locally.

## Optional AI Knowledge Synthesizer (Nimi Runtime)

Click **AI Synthesizer** in the top toolbar whenever you want on-demand AI synthesis powered by your connected Nimi PC (`knowledge_synthesizer` text generation slot):

- **Synthesize Interlinked Zettelkasten Note** — Enter a topic brief (or load the built-in sample prompt) to synthesize a structured multi-block note grounded in your existing notebook titles and Block IDs, complete with real `[[Wiki Links]]`, `((block-id "anchor"))` references, tags, and flashcard Q&A pairs. Click **Insert Note into Notebook** to save it, open it in the editor, and update your Knowledge Graph immediately.
- **Extract Flashcards from Active Doc** — Analyze the currently open document and generate structured Q&A flashcards ready to insert into your spaced-repetition deck.

If Nimi is not connected yet or the `knowledge_synthesizer` slot is unconfigured, invoking AI opens Nimi Center to guide setup while keeping all local notebooks, documents, blocks, and flashcards intact.

## Cross-App Notes Integration

When connected to Nimi Runtime, SiYuan passively provides the local integration `io.github.nimiplatform.siyuan.notes.v1` with operations `notes.list` (list and filter local notes and block counts) and `notes.create_note` (create a new structured block note in your local SiYuan workspace) for approved Nimi Apps.

## Data & Privacy

- All notebooks, documents, typed blocks, attributes, backlinks, flashcard schedules, and preferences are stored locally in your browser's `localStorage` on this device.
- SiYuan makes no direct third-party network calls and collects no telemetry.
- Only the prompt and workspace context you explicitly submit inside **AI Knowledge Synthesizer** is sent to your configured Nimi Runtime model slot.
- Export portable SiYuan JSON archives or Markdown + Frontmatter bundles at any time.

## Limitations

- This standalone local-first edition runs completely in the browser without requiring the upstream Go kernel, SQLite binary, or Electron runtime.
- Live cloud WebDAV/S3 sync, multi-user collaborative publishing, and native filesystem kernel plugins are not hosted locally; use JSON or Markdown export/import to exchange notes with other environments.

## Help & Upstream Project

- SiYuan Nimi adaptation & issue tracker: https://github.com/nimiplatform/siyuan/issues
- Upstream SiYuan project (AGPL-3.0 License): https://github.com/siyuan-note/siyuan
- SiYuan official community & documentation: https://b3log.org/siyuan
