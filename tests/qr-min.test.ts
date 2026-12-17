// The hand-rolled encoder must produce exactly what the general `qrcode`
// package produces for the configurations this sender pins: ECC L, byte mode,
// mask 4, and the version that fits the frame. Anything less is a wire-format
// change, and the receiver would simply stop decoding.

import assert from "node:assert/strict";
import test from "node:test";
import QRCode from "qrcode";
import { capacityBytes, encodeQr, pickVersion } from "../send-min/qr";

function reference(bytes: Uint8Array, version: number): Uint8Array {
  const qr = QRCode.create([{ data: bytes, mode: "byte" } as unknown as QRCode.QRCodeSegment], {
    errorCorrectionLevel: "L",
    version,
    maskPattern: 4,
  });
  const size = qr.modules.size;
  const out = new Uint8Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) out[y * size + x] = qr.modules.get(y, x) ? 1 : 0;
  }
  return out;
}

function payload(length: number): Uint8Array {
  const out = new Uint8Array(length);
  let state = (length * 2654435761) >>> 0;
  for (let i = 0; i < length; i++) {
    state = (state * 1664525 + 1013904223) >>> 0;
    out[i] = state >>> 24;
  }
  return out;
}

test("picks the version the wire format implies", () => {
  // Full-capacity payloads must land on their own version, and one byte more
  // must roll over to the next.
  for (const version of [1, 2, 7, 10, 12, 22, 27, 32, 36, 40]) {
    const cap = capacityBytes(version);
    assert.equal(pickVersion(cap), version, `capacity of V${version}`);
    if (version < 40) assert.equal(pickVersion(cap + 1), version + 1, `one past V${version}`);
  }
});

test("matches the reference library at every relevant version", () => {
  const cases: [number, number][] = [];
  for (const version of [1, 2, 5, 7, 10, 12, 20, 22, 27, 32, 36, 38, 40]) {
    cases.push([version, capacityBytes(version)]);
    cases.push([version, Math.max(1, Math.floor(capacityBytes(version) / 2))]);
    cases.push([version, 1]);
  }
  for (const [version, length] of cases) {
    const bytes = payload(length);
    const mine = encodeQr(bytes);
    assert.equal(mine.version, pickVersion(length));
    if (mine.version !== version) continue; // length rounded down past the version
    const theirs = reference(bytes, version);
    assert.equal(mine.size, version * 4 + 17);
    for (let i = 0; i < theirs.length; i++) {
      if (mine.modules[i] !== theirs[i]) {
        assert.fail(
          `V${version} ${length}B: mismatch at (${i % mine.size}, ${Math.floor(i / mine.size)})`,
        );
      }
    }
  }
});

test("rejects payloads past V40-L capacity", () => {
  assert.equal(capacityBytes(40), 2953);
  assert.throws(() => encodeQr(new Uint8Array(2954)), /exceeds QR version 40/);
});