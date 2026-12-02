# Image-Count Scaling Check

2026-11-15. User requested a graph up to 128 board images and approved repeating
the 32 files in the supplied PureRef export folder. This is a bounded diagnostic,
not engine selection or production performance acceptance.

## Setup

- Patched Excalidraw 0.18.1, Electron 45.3.2 / Chromium 156, Windows.
- 1424x911 content viewport, DPR 1, 180 Hz display. Hardware-accelerated canvas and
  compositing enabled. The follow-up check identifies NVIDIA RTX 3080 Ti Laptop
  GPU through ANGLE D3D11 as active.
- 32 original PNGs: 47.91 MiB compressed, 41.20 megapixels. Most large files are
  around 1.57 MP; this is not a 4K/8K-per-image workload.
- Counts: 0, 1, 8, 16, 32, 64, 128. Above 32, scene elements reference the same
  original assets; there are not 128 separately decoded source files.
- Fresh disposable Electron profile per count. Import originals, arrange a grid,
  fit it into 72% of the viewport, allow two seconds to settle. All images remain
  visible during small pans and zoom oscillations. Higher counts have smaller
  displayed thumbnails; this is an overview workload, not full-size inspection.
- One second warmup plus four measured seconds each for idle, pan, and zoom.
  Synthetic pointer/wheel events run inside the renderer at animation-frame
  cadence through the existing input handlers. Camera movement is asserted.
  This avoids per-event automation round trips but does not measure physical
  mouse delivery, input-to-photon latency, or compositor presentation.

## Results

CPU work is the Chrome Performance TaskDuration delta divided by elapsed time,
multiplied by the mean callback interval. It includes all page main-thread tasks
and warmup, not just the canvas renderer. It excludes asynchronous GPU execution.

| Board images | Unique assets | Pan CPU work/callback | Zoom CPU work/callback | Pan/zoom p95 callback interval |
| --- | --- | --- | --- | --- |
| 0 | 0 | 2.14 ms | 3.40 ms | 5.7 / 5.7 ms |
| 1 | 1 | 2.17 ms | 3.61 ms | 5.7 / 5.7 ms |
| 8 | 8 | 2.34 ms | 3.79 ms | 5.7 / 5.7 ms |
| 16 | 16 | 2.43 ms | 3.73 ms | 5.7 / 5.7 ms |
| 32 | 32 | 2.50 ms | 3.83 ms | 5.7 / 5.7 ms |
| 64 | 32 | 2.67 ms | 3.91 ms | 5.7 / 5.7 ms |
| 128 | 32 | 2.98 ms | 4.37 ms | 5.7 / 5.7 ms |

Callback cadence stays approximately 178-180 Hz in this first series. No measured
callback gap exceeds 16.8 ms. Some zoom gaps reach approximately 11 ms. These
callback rates are not a claim of confirmed displayed FPS.

An additional 128-image run counts actual static-canvas redraws and drawImage
calls. Every observed redraw draws all 128 images. Panning produces 720 redraws
over about four seconds, with a 6.1 ms p95 redraw interval. Zoom produces 616
redraws, approximately 154 per second, with a 10.5 ms p95 redraw interval and one
approximately 21 ms gap. Its callback p95 is 11.2 ms and CPU work is 5.68 ms per
callback. The extra counters change measurement overhead; run-to-run conditions
also were not controlled. Do not hide this slower result or attribute the entire
difference to counters without further evidence. The graph marks it separately.

Import completion for 32 unique PNGs took 4.4-4.6 seconds in the count series and
5.7 seconds in the follow-up. This ends at the import status, not a guarantee that
all image decoding/upload has completed; the separate settling delay follows it.

## Interpretation And Evidence

This overview does not show a sharp image-count performance collapse through
128 references. It demonstrates board redraw rates above 120 Hz are possible in
this Electron setup. It does not diagnose the user's reported choppiness or
guarantee consistently meeting 120/180 Hz, particularly in zoom, maximized windows,
or with more unique high-resolution assets. No renderer optimization was made.

Local, ignored evidence under `output/playwright/excalidraw-scaling/`:
`result.json`, `paint-validation.json`, `summary.csv`, `image-count.png`, the
128-image screenshot, and the one-off `measure.cjs` / `graph.cjs` tools. The tools
read the original files without modifying them; tests use separate disposable
boards and do not save a snapshot. No source artwork is committed.
