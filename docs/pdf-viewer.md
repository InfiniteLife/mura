# PDF references

Drop a PDF on the board, or use the arrow next to **Import** and choose
**PDF document...**. The movable card shows the first page, filename and page
count. Double-click the card (or use **Open PDF** in Details) to read the original
in a Mura tab. Reopening the same document focuses its existing tab.

- Scroll, enter a page number, use **Previous / Next**, zoom, or **Fit width**.
  Switching back to the board leaves the PDF tab at its current place.
- Select text and press **Ctrl+C** to copy it as text. **Ctrl+F** searches the
  entire active PDF. Matches are yellow; the current match has an orange fill
  and outline. Drag-selected text is blue. System high-contrast colors take
  precedence. Enter and Shift+Enter move between matches; Escape closes search.
  Copy permissions and the document's text encoding still apply.
- Image-only scans display normally but do not gain searchable text. Scans with
  an existing text layer can be searched. No OCR, PDF editing, password prompt,
  document scripts, or external link launching is provided.

The board's PNG preview is not the document. The original PDF is copied unchanged
to `assets/<sha256>.pdf`, once per distinct file, and is included in **Copy board
as project**. Unsaved drafts use temporary files for the current Mura session;
saving the draft copies its referenced PDFs into the project. Moving a
source file or the saved project folder does not break the card. Closing the
reader tab does not remove the card or original. Import one PDF at a time, up
to 128 MiB per file.

Boards containing PDF cards use board version 5 so older readers cannot
accidentally save a copy without the PDFs. Other boards retain their existing
format; there is no bulk migration.

**Verification:** `npm run check:pdf` exercises the built app in hidden Electron
windows with a generated three-page document. It drops a file from disk with
background throttling enabled and no animation frames in the hidden preview,
then verifies that a retry during import leaves exactly one card. It also checks
the Windows text clipboard and compares search marks and mouse selection with
printed rows at two zoom levels. It covers reader tabs, portable copy and
reopening after moving the project. This is not a guarantee for every PDF.
