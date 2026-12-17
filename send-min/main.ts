// Minimal sender: one file → an endless fountain-coded QR stream.
//
// Same wire format as send/main.ts (shared/protocol.ts, shared/fountain.ts), so
// the existing receiver decodes it unchanged. What is deliberately gone:
// the PNG/APNG/ZIP export pipeline, the snippet mode, the share dialog, the
// demo/benchmark preset panes, and the whole i18n framework — this build speaks
// Chinese only. Those were ~40 KB of the 105 KB standalone sender.

import { gridDims, rasterizeQr } from "../shared/qr-raster";
import { encodeQr } from "./qr";
import {
  blockLength,
  fitsInOneStream,
  minimumFrameBytes,
} from "../shared/frame-capacity";
import { LTEncoder } from "../shared/fountain";
import {
  MAX_FILE_BYTES,
  MAX_FILE_LABEL,
  fnv1a,
  packFile,
  packFrame,
  type FrameHeader,
} from "../shared/protocol";

const $ = (id: string) => document.getElementById(id) as any;

const canvas = $("qr");
const stage = $("stage");
const statusEl = $("status");
const fileInput = $("file");
const stopBtn = $("stop");
const cfgFps = $("fps");
const cfgBytes = $("bytes");
const cfgGrid = $("grid");
const cfgSize = $("size");

/** Quiet zone around every code, in modules — the same 4 the full sender uses. */
const MARGIN = 4;

let picked: { name: string; size: number; payload: Uint8Array } | null = null;
let generation = 0; // bumped on every restart; stale loops see it and die
let resizeDisplay: (() => void) | null = null;

const setStatus = (text: string): void => {
  statusEl.textContent = text;
};

const isFull = (): boolean => document.body.classList.contains("qr-full");
function setFull(on: boolean): void {
  if (on === isFull()) return;
  document.body.classList.toggle("qr-full", on);
  resizeDisplay?.();
}

canvas.addEventListener("click", () => setFull(!isFull()));
window.addEventListener("keydown", (event) => {
  if (event.key === "Escape") setFull(false);
});

function stop(): void {
  generation++;
  picked = null;
  setFull(false);
  canvas.hidden = true;
  fileInput.value = "";
  setStatus("选择一个文件开始");
}

function fail(message: string): void {
  setFull(false);
  canvas.hidden = true;
  setStatus(message);
}

async function pick(file: File): Promise<void> {
  if (file.size === 0) return fail("这个文件是空的");
  if (file.size > MAX_FILE_BYTES) return fail(`文件超过上限 ${MAX_FILE_LABEL}`);
  const gen = ++generation;
  setStatus("正在打包…");
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const packed = await packFile(file.name, file.type, bytes);
    if (gen !== generation) return;
    picked = { name: file.name, size: file.size, payload: packed.container };
    startStream(true);
  } catch (error) {
    fail(error instanceof Error ? error.message : String(error));
  }
}

function startStream(reveal = false): void {
  const gen = ++generation;
  resizeDisplay = null;
  if (!picked) return setStatus("选择一个文件开始");
  const { name, size: fileSize, payload } = picked;

  const txFps = Number(cfgFps.value);
  const frameBytes = Number(cfgBytes.value);
  const gridCodes = Number(cfgGrid.value) || 1;
  const { cols: gridCols, rows: gridRows } = gridDims(gridCodes);
  const displayPx = Number(cfgSize.value);

  const sessionId = (Math.floor(Math.random() * 0xffff) + 1) & 0xffff;
  const blockLen = blockLength(frameBytes);
  if (!fitsInOneStream(payload.length, frameBytes)) {
    return fail(
      `内容 ${(payload.length / 1024).toFixed(0)} KB 超出单流容量；把每帧字节调到 ${minimumFrameBytes(payload.length)} 及以上`,
    );
  }

  const encoder = new LTEncoder(payload, blockLen, sessionId);
  const header: FrameHeader = {
    sessionId,
    seq: 0,
    k: encoder.k,
    blockLen,
    totalLen: payload.length,
    payloadFnv: fnv1a(payload),
    flags: 0,
  };

  let version: number | undefined; // locked after the first frame
  let modules = 0;
  let scale = 1;
  const staging = document.createElement("canvas");
  const stagingCtx = staging.getContext("2d")!;
  const ctx = canvas.getContext("2d")!;
  const queue: ImageData[] = [];
  const cells: (ImageData | null)[] = new Array<ImageData | null>(gridCodes).fill(null);
  let nextSeq = 0;
  canvas.hidden = false;

  const sizeCanvas = (): void => {
    const dpr = window.devicePixelRatio || 1;
    const cell = modules + 2 * MARGIN;
    const totalW = cell * gridCols;
    const totalH = cell * gridRows;
    let budgetW: number;
    let budgetH: number;
    if (isFull()) {
      budgetW = window.innerWidth;
      budgetH = window.innerHeight;
    } else {
      const containerWidth = stage.parentElement?.getBoundingClientRect().width ?? window.innerWidth;
      budgetW = budgetH = Math.max(
        1,
        Math.min(0.9 * Math.min(window.innerWidth, window.innerHeight), containerWidth, displayPx),
      );
    }
    scale = Math.max(1, Math.floor(Math.min((budgetW * dpr) / totalW, (budgetH * dpr) / totalH)));
    staging.width = totalW;
    staging.height = totalH;
    canvas.width = totalW * scale;
    canvas.height = totalH * scale;
    const cssNativeW = (totalW * scale) / dpr;
    const cssNativeH = (totalH * scale) / dpr;
    const stretch = Math.max(1, Math.min(budgetW / cssNativeW, budgetH / cssNativeH));
    canvas.style.width = `${cssNativeW * stretch}px`;
    canvas.style.height = `${cssNativeH * stretch}px`;
    cells.forEach((img, i) => {
      if (img) stagingCtx.putImageData(img, (i % gridCols) * cell, Math.floor(i / gridCols) * cell);
    });
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(staging, 0, 0, canvas.width, canvas.height);
  };

  const makeCell = (): ImageData => {
    const bytes = packFrame({ ...header, seq: nextSeq }, encoder.encode(nextSeq));
    nextSeq++;
    const qr = encodeQr(bytes);
    if (version === undefined) {
      version = qr.version;
      modules = qr.size;
      sizeCanvas();
      resizeDisplay = sizeCanvas;
      if (reveal) {
        requestAnimationFrame(() => stage.scrollIntoView({ block: "start" }));
      }
      const kb = (fileSize / 1024).toFixed(0);
      setStatus(`${name} · ${kb} KB · V${version} ×${gridCodes} · K=${encoder.k}`);
    }
    const raster = rasterizeQr(qr.size, qr.modules, MARGIN);
    return new ImageData(new Uint8ClampedArray(raster.pixels.buffer), raster.size, raster.size);
  };

  let generatorFailed = false;
  const lookahead = 3 * gridCodes;
  const pump = (max = lookahead): void => {
    if (generatorFailed || gen !== generation) return;
    try {
      for (let n = 0; n < max && queue.length < lookahead; n++) queue.push(makeCell());
    } catch (error) {
      generatorFailed = true;
      fail(error instanceof Error ? error.message : String(error));
    }
  };
  pump();

  const interval = 1000 / txFps;
  const subInterval = interval / gridCodes;
  let cellCursor = 0;
  let nextAt = performance.now();
  let lastTickAt = nextAt;
  let flips = 0;
  let statusAt = nextAt;

  const tick = (now: number): void => {
    if (gen !== generation || generatorFailed) return;
    requestAnimationFrame(tick);
    // rAF is throttled hard in occluded or background windows; the stream then
    // freezes on whatever frame was up. Say so instead of looking dead.
    const sinceLastTick = now - lastTickAt;
    lastTickAt = now;
    if (sinceLastTick > 1000) {
      setStatus(`数据流冻结 ${(sinceLastTick / 1000).toFixed(1)} 秒（窗口被遮挡或后台）`);
    }
    if (now - statusAt > 500 && flips > 0) {
      statusAt = now;
      const kb = (flips * frameBytes) / 1024;
      setStatus(`${name} · 已发 ${flips} 帧 · ${kb.toFixed(0)} KB · V${version} ×${gridCodes}`);
    }
    if (now < nextAt) return;
    if (now - nextAt > interval) nextAt = now;
    while (now >= nextAt) {
      const img = queue.shift();
      pump(1);
      if (!img) {
        nextAt = now + subInterval;
        break;
      }
      const cell = modules + 2 * MARGIN;
      const cx = (cellCursor % gridCols) * cell;
      const cy = Math.floor(cellCursor / gridCols) * cell;
      cells[cellCursor] = img;
      stagingCtx.putImageData(img, cx, cy);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(staging, cx, cy, cell, cell, cx * scale, cy * scale, cell * scale, cell * scale);
      cellCursor = (cellCursor + 1) % gridCodes;
      nextAt += subInterval;
      flips++;
    }
  };
  requestAnimationFrame(tick);
}

fileInput.addEventListener("change", () => {
  const file = fileInput.files?.[0];
  if (file) void pick(file);
});
stopBtn.addEventListener("click", stop);
for (const el of [cfgFps, cfgBytes, cfgGrid, cfgSize]) {
  el.addEventListener("change", () => startStream());
}
window.addEventListener("resize", () => resizeDisplay?.());