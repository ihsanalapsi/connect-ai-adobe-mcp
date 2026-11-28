// Frames are flattened onto the comp background and scaled in plain Node.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deflateSync } from 'node:zlib';
import { decodePng, encodePngRgb, flattenAndFit, pngSize } from '../src/core/image.js';

function rgbaPng(w, h, pixel) {
  // Build an RGBA PNG by hand using filter type 1 (Sub) on every row.
  const rows = [];
  for (let y = 0; y < h; y++) {
    const row = Buffer.alloc(1 + w * 4);
    row[0] = 1;
    for (let x = 0; x < w; x++) {
      const p = pixel(x, y);
      for (let c = 0; c < 4; c++) {
        const left = x > 0 ? pixel(x - 1, y)[c] : 0;
        row[1 + x * 4 + c] = (p[c] - left) & 0xff;
      }
    }
    rows.push(row);
  }
  const base = encodePngRgb(1, 1, Buffer.from([0, 0, 0]));
  // Reuse the encoder's chunk layout: swap IHDR colour type and IDAT payload.
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  const chunk = (kind, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    return Buffer.concat([len, Buffer.from(kind), data, Buffer.alloc(4)]); // CRC is not checked by our decoder
  };
  return Buffer.concat([base.subarray(0, 8), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(Buffer.concat(rows))), chunk('IEND', Buffer.alloc(0))]);
}

test('decode an RGBA PNG with filters', () => {
  const png = rgbaPng(4, 2, (x, y) => [x * 60, y * 100, 7, x === 0 ? 0 : 255]);
  const img = decodePng(png);
  assert.equal(img.width, 4);
  assert.deepEqual([...img.px.subarray(4, 8)], [60, 0, 7, 255]);
  assert.deepEqual([...img.px.subarray(28, 32)], [180, 100, 7, 255]);
});

test('transparent pixels take the background color, and the image is scaled', () => {
  const png = rgbaPng(8, 4, (x) => (x < 4 ? [0, 0, 0, 0] : [255, 255, 255, 255]));
  const flat = flattenAndFit(decodePng(png), [1, 0, 0], 4);
  assert.deepEqual(pngSize(flat.png), { width: 4, height: 2 });
  const back = decodePng(flat.png);
  assert.deepEqual([...back.px.subarray(0, 4)], [255, 0, 0, 255]);
  assert.deepEqual([...back.px.subarray(12, 16)], [255, 255, 255, 255]);
});
