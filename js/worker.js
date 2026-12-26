import { LibreDwg, Dwg_File_Type } from '../vendor/libredwg-web/dist/libredwg-web.js';
import { flatten } from './geometry.js';
import { extractTags } from './extract.js';
import { traceLines } from './trace.js';

self.onmessage = async ({ data: buffer }) => {
  try {
    const signature = String.fromCharCode(...new Uint8Array(buffer, 0, Math.min(4, buffer.byteLength)));
    if (signature !== 'AC10') throw new Error('DWG 서명이 없는 파일');
    const lib = await LibreDwg.create(new URL('../vendor/libredwg-web/wasm', import.meta.url).href);
    const dwg = lib.dwg_read_data(buffer, Dwg_File_Type.DWG);
    if (!dwg) throw new Error('unreadable');
    const { circles, ...drawing } = flatten(lib.convert(dwg));
    const rows = extractTags(drawing.texts, circles);
    traceLines(rows, drawing);
    const transfer = [...drawing.strokes, ...drawing.fills].map((s) => s.pts.buffer);
    self.postMessage({ drawing, rows }, transfer);
  } catch (err) {
    self.postMessage({ error: String(err?.message || err) });
  }
};
