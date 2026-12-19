# SiYuan — Local-First Block-Level Personal Knowledge Management

SiYuan runs the real upstream SiYuan Go + SQLite FTS5/SQLCipher kernel and full Webpack desktop block editor locally inside Nimi Desktop. Create hierarchical notebooks, write block-addressed Markdown notes with bidirectional `((block-ref))` references, run live SQLite block queries, review FSRS flashcards, and open the optional **Knowledge Copilot** drawer whenever you want Nimi AI grounded directly in your workspace.

## First Steps

1. **Start writing immediately in a real local SiYuan workspace** — On launch, the embedded `siyuan-kernel` boots automatically on a private loopback port (`127.0.0.1`) with an isolated workspace inside this app's local OS data directory and per-launch session authentication. No sign-in or external server is required.
2. **Organize notebooks, blocks, and backlinks** — Create notebooks and documents in the left tree, edit rich Markdown/Protyle blocks, insert `((block-ref))` block links, inspect backlinks and outlines, render diagrams/math, and explore the knowledge graph.
3. **Query blocks with live SQLite** — Use SiYuan's native SQL embed blocks (`{{select * from blocks ...}}`) or open the **Knowledge Copilot → SQL** tab to generate and run read-only `SELECT` queries directly against your live SQLite index.
4. **Sync and export** — All documents live on disk in standard SiYuan `.sy` / Markdown-exportable form under `siyuan-workspace/`.

## On-Demand Knowledge Copilot (Nimi Runtime)

Click the floating **Copilot** button (or press `Alt+K`) whenever you want on-demand AI assistance powered by your connected Nimi PC (`assistant` text generation slot):

- **Q&A** — Ask questions grounded in your live SiYuan notebooks and SQLite-indexed blocks, citing real `((block-id))` references.
- **Summarize** — Select any document from your workspace and generate key takeaways, action items, and suggested backlinks.
- **Draft** — Generate structured Markdown outlines or Zettelkasten notes grounded in existing notebooks, then click **Create Note in SiYuan** or **Append to Selected Doc** to persist them straight into SiYuan via the live kernel.
- **SQL** — Describe the blocks you want to locate, generate a SiYuan `SELECT` query, and click **Run SQL Live** to inspect matching blocks immediately.

If Nimi PC is not connected or the `assistant` slot is unconfigured, invoking Copilot guides setup in Nimi Center while leaving your local SiYuan workspace completely unaffected.

## Cross-App Knowledge Integration

When connected to Nimi Runtime, SiYuan registers the local integration `io.github.nimiplatform.siyuan.knowledge.v1` backed by the live embedded Go + SQLite kernel:

- `knowledge.list_notebooks` (`read`) — Lists notebooks in your local SiYuan workspace.
- `knowledge.search_blocks` (`read`) — Queries indexed blocks from SiYuan's live SQLite database by keyword, notebook, or block type.
- `knowledge.append_note` (`write`) — Creates a new Markdown document or appends a Markdown block into an existing document in your local workspace.

Each operation is individually gated and authorized by Nimi Home.

## Data & Privacy

- **Machine-local OS storage**: Your SiYuan workspace (`siyuan-workspace/`, including notebooks, `.sy` documents, assets, history snapshots, and the SQLite index `temp/siyuan.db`) and kernel home config (`siyuan-home/`) are stored locally under Electron `userData` on this PC and are not isolated per Nimi account.
- **Private loopback boundary**: The embedded Go kernel binds strictly to `127.0.0.1` on an ephemeral port with `--fixed-port=false` and a freshly generated per-launch access auth code owned solely by the Electron host process.
- **Zero telemetry**: SiYuan makes no automatic publisher telemetry calls. Only the workspace context and prompt you explicitly submit inside **Knowledge Copilot** are sent to your configured Nimi Runtime `assistant` model slot.

## Limitations

- Built-in ONNX OCR binaries and optional third-party Pandoc binaries are not bundled in this package; standard Markdown, HTML, and SiYuan `.sy` workflows operate natively out of the box.
- Optional third-party cloud sync (WebDAV/S3) or bazaar plugin downloads require user-initiated network configuration inside SiYuan settings.

## Help & Upstream Project

- Nimi adaptation & issue tracker: https://github.com/nimiplatform/siyuan/issues
- Upstream SiYuan project (AGPL-3.0 License): https://github.com/siyuan-note/siyuan
- SiYuan community & documentation: https://b3log.org/siyuan
