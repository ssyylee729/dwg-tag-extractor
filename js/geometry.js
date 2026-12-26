// libredwg 데이터베이스를 화면에 그릴 선, 면, 글자 목록으로 펼친다.
const I = [1, 0, 0, 1, 0, 0];
const mul = (m, n) => [
  m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
const apply = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
const MIRROR = [-1, 0, 0, 1, 0, 0];

const BASIC = { 1: 0xff0000, 2: 0xffff00, 3: 0x00ff00, 4: 0x00ffff, 5: 0x0000ff, 6: 0xff00ff, 7: 0, 8: 0x808080, 9: 0xa0a0a0 };

export function aciToRgb(i) {
  if (i in BASIC) return BASIC[i];
  if (i >= 250) return ((v) => (v << 16) | (v << 8) | v)(i === 255 ? 0 : 50 + (i - 250) * 32);
  if (i < 10) return 0;
  const hue = (Math.floor(i / 10) - 1) * 15, k = i % 10;
  const v = [1, 0.8, 0.6, 0.5, 0.3][k >> 1], sat = k % 2 ? 0.5 : 1;
  const f = (n) => { const q = (n + hue / 60) % 6; return Math.round(255 * v * (1 - sat * Math.max(0, Math.min(q, 4 - q, 1)))); };
  return (f(5) << 16) | (f(3) << 8) | f(1);
}

// 검은 바탕용 CAD 색을 흰 종이 위에서도 읽히게 어둡게 만든다.
export function inkColor(rgb) {
  let c = [(rgb >> 16) & 255, (rgb >> 8) & 255, rgb & 255];
  if (Math.min(...c) > 235) c = [0, 0, 0];
  const lum = (0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2]) / 255;
  const k = lum > 0.4 ? 0.4 / lum : 1;
  return `rgb(${c.map((v) => Math.round(v * k)).join(',')})`;
}

const unescape = (s) => s
  .replace(/\\U\+([0-9A-F]{4})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));

export function cleanText(s) {
  return unescape(s || '').replace(/%%[uok]/gi, '').replace(/%%d/gi, '°').replace(/%%c/gi, 'Ø').replace(/%%p/gi, '±')
    .replace(/%%(\d{3})/g, (_, n) => String.fromCharCode(+n)).replace(/%%%/g, '%');
}

export function cleanMText(s) {
  return cleanText((s || '')
    .replace(/\\\\/g, '\u0001').replace(/\\\{/g, '\u0002').replace(/\\\}/g, '\u0003')
    .replace(/\\U\+([0-9A-F]{4})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\\S([^;]*);/g, (_, x) => x.replace(/[#^]/g, '/'))
    .replace(/\\[ACcfFHpQTW][^;\\{}]*;/g, '')
    .replace(/\\P/g, '\n').replace(/\\~/g, ' ').replace(/\\[LlOoKkNX]/g, '')
    .replace(/[{}]/g, ''))
    .replace(/\u0001/g, '\\').replace(/\u0002/g, '{').replace(/\u0003/g, '}');
}

const arcSteps = (sweep) => Math.max(4, Math.ceil(Math.abs(sweep) / (Math.PI / 24)));

function arcPoints(cx, cy, r, a0, a1) {
  while (a1 <= a0) a1 += Math.PI * 2;
  const n = arcSteps(a1 - a0), out = [];
  for (let i = 0; i <= n; i++) { const a = a0 + ((a1 - a0) * i) / n; out.push(cx + r * Math.cos(a), cy + r * Math.sin(a)); }
  return out;
}

function polyPoints(vertices, closed) {
  const out = [], n = vertices.length;
  for (let i = 0; i < n; i++) {
    const p = vertices[i], q = vertices[(i + 1) % n];
    out.push(p.x, p.y);
    if (!p.bulge || (i === n - 1 && !closed)) continue;
    const sweep = 4 * Math.atan(p.bulge), chord = Math.hypot(q.x - p.x, q.y - p.y);
    if (!chord) continue;
    const r = chord / 2 / Math.sin(sweep / 2), d = r * Math.cos(sweep / 2);
    const cx = (p.x + q.x) / 2 - (d * (q.y - p.y)) / chord, cy = (p.y + q.y) / 2 + (d * (q.x - p.x)) / chord;
    const a0 = Math.atan2(p.y - cy, p.x - cx), steps = arcSteps(sweep);
    for (let k = 1; k < steps; k++) { const a = a0 + (sweep * k) / steps; out.push(cx + Math.abs(r) * Math.cos(a), cy + Math.abs(r) * Math.sin(a)); }
  }
  if (closed && n) out.push(vertices[0].x, vertices[0].y);
  return out;
}

function splinePoints(e) {
  const P = e.controlPoints, k = e.knots, d = e.degree;
  if (!P?.length || !k || k.length < P.length + d + 1) return (e.fitPoints || P || []).flatMap((p) => [p.x, p.y]);
  const w = e.weights?.length === P.length ? e.weights : P.map(() => 1), out = [];
  const t0 = k[d], t1 = k[P.length], n = Math.min(400, P.length * 8);
  for (let i = 0; i <= n; i++) {
    const t = t0 + ((t1 - t0) * i) / n;
    let s = d; while (s < P.length - 1 && t >= k[s + 1]) s++;
    const q = []; for (let j = 0; j <= d; j++) { const c = s - d + j; q.push([P[c].x * w[c], P[c].y * w[c], w[c]]); }
    for (let r = 1; r <= d; r++) for (let j = d; j >= r; j--) {
      const lo = k[s - d + j], den = k[s + 1 + j - r] - lo, a = den ? (t - lo) / den : 0;
      for (let z = 0; z < 3; z++) q[j][z] = (1 - a) * q[j - 1][z] + a * q[j][z];
    }
    out.push(q[d][0] / q[d][2], q[d][1] / q[d][2]);
  }
  return out;
}

function edgeLoop(path) {
  if (path.vertices) return polyPoints(path.vertices, true);
  const out = [];
  for (const g of path.edges || []) {
    if (g.type === 1) out.push(g.start.x, g.start.y, g.end.x, g.end.y);
    else if (g.type === 2) out.push(...arcPoints(g.center.x, g.center.y, g.radius, g.startAngle, g.endAngle));
  }
  return out;
}

export function flatten(db) {
  const layers = new Map(db.tables.LAYER.entries.map((l) => [l.name, l]));
  const blocks = new Map(db.tables.BLOCK_RECORD.entries.map((b) => [b.name.toUpperCase(), b]));
  const strokes = [], fills = [], texts = [], circles = [];
  let hiddenTexts = 0;

  const visit = (e, m, parent, depth) => {
    if (e.isVisible === false) return;
    const layerName = e.layer === '0' && parent ? parent.layer : e.layer;
    const layer = layers.get(layerName);
    const hidden = layer && (layer.off || layer.frozen);
    if (hidden) { if (e.type === 'TEXT' || e.type === 'MTEXT') hiddenTexts++; return; }
    const byLayer = e.colorIndex === 256 || e.colorIndex == null;
    const color = e.colorIndex === 0 && parent ? parent.color
      : byLayer ? inkColor(aciToRgb(Math.abs(layer?.colorIndex ?? 7)))
        : inkColor(e.color != null && e.colorIndex > 256 ? e.color : aciToRgb(e.colorIndex));
    const ctx = { layer: layerName, color };
    const flip = e.extrusionDirection?.z < 0;
    const own = flip ? mul(m, MIRROR) : m;

    const stroke = (pts, mat = own, list = strokes) => {
      if (pts.length < 4) return;
      const out = new Float64Array(pts.length);
      for (let i = 0; i < pts.length; i += 2) {
        const [x, y] = apply(mat, pts[i], pts[i + 1]);
        if (!Number.isFinite(x) || !Number.isFinite(y)) return;
        out[i] = x; out[i + 1] = y;
      }
      list.push({ color, pts: out });
    };
    const text = (s, x, y, h, rot, ax, ay, mat = own, w = 1) => {
      const scale = Math.sqrt(Math.abs(mat[0] * mat[3] - mat[1] * mat[2]));
      const dx = mat[0] * Math.cos(rot) + mat[2] * Math.sin(rot), dy = mat[1] * Math.cos(rot) + mat[3] * Math.sin(rot);
      const [wx, wy] = apply(mat, x, y), wr = Math.atan2(dy, dx), wh = h * scale;
      if (!s.trim() || !(wh > 0) || !Number.isFinite(wx + wy)) return;
      const len = [...s].reduce((n, ch) => n + (ch > '\u1100' ? 1.2 : 0.8), 0) * wh * w;
      const ox = (0.5 - ax) * len, oy = (0.5 - ay) * wh;
      texts.push({
        s, x: wx, y: wy, h: wh, rot: wr, ax, ay, w, color, layer: layerName,
        cx: wx + ox * Math.cos(wr) - oy * Math.sin(wr), cy: wy + ox * Math.sin(wr) + oy * Math.cos(wr),
      });
    };
    const textBase = (t, mat) => {
      const aligned = (t.halign || t.valign) && t.halign !== 3 && t.halign !== 5;
      const p = aligned ? t.endPoint : t.startPoint;
      const ax = aligned ? [0, 0.5, 1, 0, 0.5, 0][t.halign] : 0;
      const ay = !aligned ? 0 : t.halign === 4 ? 0.5 : [0, 0, 0.5, 1][t.valign];
      text(cleanText(t.text), p.x, p.y, t.textHeight, t.rotation || 0, ax, ay, mat, t.xScale || 1);
    };

    switch (e.type) {
      case 'LINE': stroke([e.startPoint.x, e.startPoint.y, e.endPoint.x, e.endPoint.y], m); break;
      case 'LWPOLYLINE': case 'POLYLINE2D': case 'POLYLINE_2D': case 'POLYLINE3D': case 'POLYLINE':
        if (e.vertices) stroke(polyPoints(e.vertices, !!(e.flag & 1 || e.flag & 512))); break;
      case 'CIRCLE': {
        stroke(arcPoints(e.center.x, e.center.y, e.radius, 0, Math.PI * 2));
        const [x, y] = apply(own, e.center.x, e.center.y);
        circles.push({ x, y, r: e.radius * Math.sqrt(Math.abs(own[0] * own[3] - own[1] * own[2])) });
        break;
      }
      case 'ARC': stroke(arcPoints(e.center.x, e.center.y, e.radius, e.startAngle, e.endAngle)); break;
      case 'ELLIPSE': {
        const { x: mx, y: my } = e.majorAxisEndPoint, k = e.axisRatio * (flip ? -1 : 1);
        const unit = arcPoints(0, 0, 1, e.startAngle, e.endAngle), pts = [];
        for (let i = 0; i < unit.length; i += 2) pts.push(e.center.x + mx * unit[i] - my * k * unit[i + 1], e.center.y + my * unit[i] + mx * k * unit[i + 1]);
        stroke(pts, m); break;
      }
      case 'SPLINE': stroke(splinePoints(e), m); break;
      case 'LEADER': stroke((e.vertices || []).flatMap((p) => [p.x, p.y]), m); break;
      case 'SOLID': case 'TRACE': {
        const { corner1: a, corner2: b, corner3: c, corner4: d } = e;
        if (a && b && c) stroke([a, b, ...(d ? [d] : []), c].flatMap((p) => [p.x, p.y]), own, fills);
        break;
      }
      case 'HATCH': if (e.solidFill) for (const p of e.boundaryPaths || []) stroke(edgeLoop(p), own, fills); break;
      case 'TEXT': textBase(e, own); break;
      case 'ATTRIB': if (!(e.flags & 1) && e.text?.text) textBase(e.text, m); break;
      case 'MTEXT': {
        const lines = cleanMText(e.text).split('\n'), at = (e.attachmentPoint || 1) - 1;
        const rot = e.direction ? Math.atan2(e.direction.y, e.direction.x) : e.rotation || 0;
        const ax = (at % 3) / 2, row = Math.floor(at / 3), step = e.textHeight * 1.66 * (e.lineSpacing || 1);
        const total = step * (lines.length - 1);
        lines.forEach((s, i) => {
          const off = [0, total / 2, total][row] - i * step;
          text(s, e.insertionPoint.x - off * Math.sin(rot), e.insertionPoint.y + off * Math.cos(rot), e.textHeight, rot, ax, [1, 0.5, 0][row], m);
        });
        break;
      }
      case 'INSERT': case 'DIMENSION': {
        const b = blocks.get((e.name || '').toUpperCase());
        if (!b || depth > 12) break;
        const insert = e.type === 'INSERT', base = b.basePoint || { x: 0, y: 0 };
        const cos = Math.cos(insert ? e.rotation || 0 : 0), sin = Math.sin(insert ? e.rotation || 0 : 0);
        const sx = insert ? e.xScale : 1, sy = insert ? e.yScale : 1, at = insert ? e.insertionPoint : { x: 0, y: 0 };
        const cols = insert ? Math.min(e.columnCount || 1, 200) : 1, rowsN = insert ? Math.min(e.rowCount || 1, 200) : 1;
        for (let r = 0; r < rowsN; r++) for (let c = 0; c < cols; c++) {
          const gx = c * (e.columnSpacing || 0), gy = r * (e.rowSpacing || 0);
          const place = [cos * sx, sin * sx, -sin * sy, cos * sy, at.x + gx * cos - gy * sin, at.y + gx * sin + gy * cos];
          const bm = mul(mul(insert ? own : m, place), [1, 0, 0, 1, -base.x, -base.y]);
          for (const child of b.entities || []) if (child.type !== 'ATTRIB') visit(child, bm, ctx, depth + 1);
        }
        for (const a of e.attribs || []) visit(a, m, ctx, depth + 1);
        break;
      }
    }
  };

  const run = (name) => { for (const e of blocks.get(name)?.entities || []) if (e.type !== 'ATTRIB') visit(e, I, null, 0); };
  run('*MODEL_SPACE');
  if (!texts.length) run('*PAPER_SPACE');
  return { strokes, fills, texts, circles, hiddenTexts };
}
