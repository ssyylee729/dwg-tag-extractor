// 라인넘버 옆의 배관 선을 양 끝까지 따라가 소스와 타겟을 찾는다.
// 길이 기준은 모두 라인넘버 글자 높이(h)의 배수라 도면 축척과 무관하다.
const TOUCH = 0.12;        // 이 거리 안이면 맞닿은 것으로 본다
const SYMBOL_GAP = 3.6;    // 밸브, 레듀서, 플렉시블이 차지하는 빈칸
const CROSS_GAP = 8;       // 다른 배관과 교차해서 끊어 그린 빈칸
const LABEL_REACH = 3;     // 라인넘버와 배관 선 사이의 최대 거리
const BODY_REACH = 1.5;    // 배관 끝과 장비 외형 사이의 최대 거리
const NAME_REACH = 14;     // 장비 외형과 장비 태그 사이의 최대 거리

const WORD = /[A-Z가-힣]{3}/i;

const median = (a) => [...a].sort((x, y) => x - y)[a.length >> 1];

function segDistance(s, x, y) {
  const dx = s.x1 - s.x0, dy = s.y1 - s.y0, q = dx * dx + dy * dy;
  const u = q ? Math.max(0, Math.min(1, ((x - s.x0) * dx + (y - s.y0) * dy) / q)) : 0;
  return Math.hypot(s.x0 + u * dx - x, s.y0 + u * dy - y);
}

function crosses(a, b) {
  const side = (s, x, y) => Math.sign((s.x1 - s.x0) * (y - s.y0) - (s.y1 - s.y0) * (x - s.x0));
  return side(a, b.x0, b.y0) * side(a, b.x1, b.y1) < 0 && side(b, a.x0, a.y0) * side(b, a.x1, a.y1) < 0;
}

class Grid {
  constructor(cell) { this.cell = cell; this.map = new Map(); }
  *cells(x0, y0, x1, y1) {
    const c = this.cell;
    for (let i = Math.floor(x0 / c); i <= Math.floor(x1 / c); i++) for (let j = Math.floor(y0 / c); j <= Math.floor(y1 / c); j++) yield `${i},${j}`;
  }
  add(s) {
    const n = Math.max(1, Math.ceil(Math.hypot(s.x1 - s.x0, s.y1 - s.y0) / this.cell)), seen = new Set();
    for (let k = 0; k < n; k++) {
      const p = (t) => [s.x0 + (s.x1 - s.x0) * t, s.y0 + (s.y1 - s.y0) * t], [ax, ay] = p(k / n), [bx, by] = p((k + 1) / n);
      for (const key of this.cells(Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by))) {
        if (seen.has(key)) continue;
        seen.add(key);
        if (!this.map.has(key)) this.map.set(key, []);
        this.map.get(key).push(s);
      }
    }
  }
  near(x, y, r) {
    const out = new Set();
    for (const key of this.cells(x - r, y - r, x + r, y + r)) for (const s of this.map.get(key) || []) out.add(s);
    return out;
  }
}

const segment = (x0, y0, x1, y1) => { const len = Math.hypot(x1 - x0, y1 - y0); return { x0, y0, x1, y1, len, ux: (x1 - x0) / len, uy: (y1 - y0) / len }; };

function segmentsOf(stroke) {
  const out = [], p = stroke.pts;
  for (let i = 2; i < p.length; i += 2) if (p[i] !== p[i - 2] || p[i + 1] !== p[i - 1]) out.push(segment(p[i - 2], p[i - 1], p[i], p[i + 1]));
  return out;
}

// 속이 찬 이등변삼각형을 흐름 화살표로 본다. 밑변 가운데에서 꼭짓점 방향의 선분을 돌려준다.
export function findArrows(fills) {
  const arrows = [];
  for (const { pts } of fills) {
    const v = [];
    for (let i = 0; i < pts.length; i += 2) if (!v.some((q) => Math.hypot(q[0] - pts[i], q[1] - pts[i + 1]) < 1e-6)) v.push([pts[i], pts[i + 1]]);
    if (v.length !== 3) continue;
    const d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
    const tip = [0, 1, 2].sort((a, b) => d(v[(a + 1) % 3], v[(a + 2) % 3]) - d(v[(b + 1) % 3], v[(b + 2) % 3]))[0];
    const [a, b] = [v[(tip + 1) % 3], v[(tip + 2) % 3]], t = v[tip];
    if (d(a, b) > 0.95 * d(a, t) || Math.abs(d(a, t) - d(b, t)) > 0.15 * d(a, t)) continue;
    arrows.push({ ...segment((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, t[0], t[1]), arrow: true });
  }
  return arrows;
}

// 배관이 아닌 선들을 맞닿은 것끼리 묶어 장비나 도면 연결 표시의 외형으로 삼는다.
function findBodies(strokes, h) {
  const parent = strokes.map((_, i) => i);
  const root = (i) => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
  const grid = new Grid(4 * h), tol = TOUCH * h;
  const all = strokes.map((s, i) => segmentsOf(s).map((q) => Object.assign(q, { stroke: i })));
  for (const list of all) for (const s of list) grid.add(s);
  for (const list of all) for (const s of list) {
    for (const [x, y] of [[s.x0, s.y0], [s.x1, s.y1]]) {
      for (const o of grid.near(x, y, tol)) if (o.stroke !== s.stroke && segDistance(o, x, y) <= tol) parent[root(s.stroke)] = root(o.stroke);
    }
  }
  const bodies = new Map();
  all.forEach((list, i) => {
    if (!list.length) return;
    const k = root(i);
    if (!bodies.has(k)) bodies.set(k, { segs: [], x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity });
    const b = bodies.get(k);
    for (const s of list) {
      s.body = b; b.segs.push(s);
      b.x0 = Math.min(b.x0, s.x0, s.x1); b.x1 = Math.max(b.x1, s.x0, s.x1);
      b.y0 = Math.min(b.y0, s.y0, s.y1); b.y1 = Math.max(b.y1, s.y0, s.y1);
    }
  });
  return { bodies: [...bodies.values()], grid };
}

const boxDistance = (b, x, y) => Math.hypot(Math.max(b.x0 - x, 0, x - b.x1), Math.max(b.y0 - y, 0, y - b.y1));

export function traceLines(rows, { strokes, fills, texts }) {
  const lines = rows.filter((r) => r.category === 'line');
  for (const r of lines) Object.assign(r, { source: '', target: '', path: [] });
  if (!lines.length) return;
  const h = median(lines.flatMap((r) => r.locs.map((l) => texts[l[0]].h)));

  // 1. 라인넘버마다 나란한 가장 가까운 선을 찾고, 그 색을 배관 색으로 삼는다.
  const everything = new Grid(4 * h);
  for (const st of strokes) for (const s of segmentsOf(st)) if (s.len > h) everything.add(Object.assign(s, { color: st.color }));
  const labels = [];
  for (const row of lines) for (const [i] of row.locs) {
    const t = texts[i], c = Math.cos(t.rot), s = Math.sin(t.rot);
    let best = null, bestD = LABEL_REACH * t.h;
    for (const q of everything.near(t.cx, t.cy, bestD)) {
      const d = segDistance(q, t.cx, t.cy);
      if (Math.abs(q.ux * c + q.uy * s) > 0.985 && d < bestD) { best = q; bestD = d; }
    }
    labels.push({ row, t, color: best?.color, d: bestD });
  }
  const colors = new Set(labels.map((l) => l.color).filter(Boolean));

  // 2. 배관 색의 선과 화살표로 연결망을 만든다.
  const arrows = findArrows(fills);
  const pipes = strokes.filter((s) => colors.has(s.color) && s.pts.length <= 60).flatMap(segmentsOf).filter((s) => s.len > 0.05 * h);
  const net = new Grid(4 * h);
  for (const s of [...pipes, ...arrows]) net.add(s);
  for (const l of labels) {
    let bestD = l.d + TOUCH * h;
    for (const q of net.near(l.t.cx, l.t.cy, bestD)) {
      const d = segDistance(q, l.t.cx, l.t.cy);
      if (!q.arrow && d <= bestD && Math.abs(q.ux * Math.cos(l.t.rot) + q.uy * Math.sin(l.t.rot)) > 0.985) { l.seg = q; bestD = d; }
    }
    if (l.seg) l.seg.owner ??= l.row;
  }
  const { bodies, grid: bodyGrid } = findBodies(strokes.filter((s) => !colors.has(s.color)), h);

  // 끝점에서 이어지는 선. through는 직진, into는 다른 선의 중간에 붙는 경우.
  const next = (from, x, y, dx, dy) => {
    const tol = TOUCH * h, touching = [];
    for (const s of net.near(x, y, tol)) {
      if (s === from || segDistance(s, x, y) > tol) continue;
      const a = Math.hypot(s.x0 - x, s.y0 - y) <= tol, b = Math.hypot(s.x1 - x, s.y1 - y) <= tol;
      if (a) touching.push({ s, dir: 1, dot: s.ux * dx + s.uy * dy });
      if (b) touching.push({ s, dir: -1, dot: -s.ux * dx - s.uy * dy });
      if (!a && !b) touching.push({ s, dir: 1, into: true, dot: s.ux * dx + s.uy * dy }, { s, dir: -1, into: true, dot: -s.ux * dx - s.uy * dy });
    }
    const forward = touching.filter((t) => t.dot > -0.98 || t.into);
    const straight = forward.filter((t) => t.dot > 0.98);
    if (straight.length) return straight.slice(0, 1);
    if (forward.length) return forward;

    let best = null, bestGap = CROSS_GAP * h;
    const midX = x + (dx * bestGap) / 2, midY = y + (dy * bestGap) / 2;
    const around = net.near(midX, midY, bestGap / 2 + tol);
    for (const s of around) {
      if (s === from || Math.abs(s.ux * dx + s.uy * dy) < 0.98) continue;
      const dir = s.ux * dx + s.uy * dy > 0 ? 1 : -1, ex = dir > 0 ? s.x0 : s.x1, ey = dir > 0 ? s.y0 : s.y1;
      const gap = (ex - x) * dx + (ey - y) * dy, off = Math.abs((ex - x) * dy - (ey - y) * dx);
      if (gap <= 0 || gap >= bestGap || off > tol) continue;
      const bridge = segment(x, y, ex, ey);
      if (gap > SYMBOL_GAP * h && ![...around].some((o) => o !== s && o !== from && !o.arrow && crosses(bridge, o))) continue;
      best = { s, dir, bridge }; bestGap = gap;
    }
    return best ? [best] : [];
  };

  const named = nameFinder(rows, texts, h);
  const words = rows.filter((r) => r.category === 'other' && WORD.test(r.tag)).flatMap((r) => r.locs.map(([i]) => texts[i]));

  // 한쪽 끝까지 걷는다. 갈림길에서는 모두 가 보고 의미 있는 끝만 남긴다.
  const walk = (label, dir, claimOnly) => {
    const ends = [], start = label.seg, seen = new Set([start]);
    const go = (s, d, x, y, path, flow) => {
      const ex = d > 0 ? s.x1 : s.x0, ey = d > 0 ? s.y1 : s.y0, dx = s.ux * d, dy = s.uy * d;
      path = [...path, [x, y, ex, ey]];
      flow += s.arrow ? d : 0;
      // 선 위에 겹쳐 그린 화살표
      if (!s.arrow) for (const a of arrows) {
        const along = a.ux * dx + a.uy * dy;
        if (Math.abs(along) < 0.98) continue;
        const mx = (a.x0 + a.x1) / 2, my = (a.y0 + a.y1) / 2, t = (mx - x) * dx + (my - y) * dy, off = Math.abs((mx - x) * dy - (my - y) * dx);
        if (off < TOUCH * h && t > 0 && t < Math.hypot(ex - x, ey - y)) flow += Math.sign(along);
      }
      const options = next(s, ex, ey, dx, dy).filter((o) => !seen.has(o.s));
      const branching = options.length > 1 || options.some((o) => o.into);
      if (claimOnly && branching) return;
      if (!options.length) { ends.push({ ...finish(ex, ey, dx, dy), path, flow: flow + ahead(ex, ey, dx, dy), dx, dy }); return; }
      for (const o of options) {
        if (seen.has(o.s) && !o.into) continue;
        if (o.s.owner && o.s.owner !== label.row) { ends.push({ kind: 'line', row: o.s.owner, name: o.s.owner.tag, path, flow, dx, dy }); break; }
        if (o.s.owner && o.into) { ends.push({ kind: 'same', path, flow }); break; }
        seen.add(o.s);
        if (claimOnly) o.s.owner ??= label.row;
        const [sx, sy] = o.bridge ? [o.bridge.x1, o.bridge.y1] : [ex, ey];
        go(o.s, o.dir, sx, sy, o.bridge ? [...path, [ex, ey, sx, sy]] : path, flow);
      }
    };
    const t = label.t, u = Math.max(0, Math.min(start.len, (t.cx - start.x0) * start.ux + (t.cy - start.y0) * start.uy));
    go(start, dir, start.x0 + start.ux * u, start.y0 + start.uy * u, [], 0);
    const strong = ends.filter((e) => e.kind !== 'open');
    return strong.length ? strong : ends.slice(0, 1);
  };

  // 배관 끝 바로 앞(펌프 안쪽 등)에 있는 화살표도 방향의 근거가 된다.
  const ahead = (x, y, dx, dy) => {
    for (const a of arrows) {
      const along = a.ux * dx + a.uy * dy, t = (a.x0 - x) * dx + (a.y0 - y) * dy, off = Math.abs((a.x0 - x) * dy - (a.y0 - y) * dx);
      if (Math.abs(along) > 0.98 && off < TOUCH * h && t > -TOUCH * h && t < SYMBOL_GAP * h) return Math.sign(along);
    }
    return 0;
  };

  const finish = (x, y, dx, dy) => {
    const touched = new Map();
    for (const s of bodyGrid.near(x, y, BODY_REACH * h)) {
      const d = segDistance(s, x, y);
      if (d <= BODY_REACH * h && d < (touched.get(s.body) ?? Infinity)) touched.set(s.body, d);
    }
    const byDistance = [...touched].sort((a, b) => a[1] - b[1]).map(([b]) => b);
    for (const b of byDistance) {
      const label = connectorText(b, words, h);
      if (!label) continue;
      // 뾰족한 쪽이 배관을 향하면 들어오는 표시, 평평한 쪽이면 나가는 표시
      const slanted = b.segs.some((s) => Math.min(Math.hypot(s.x0 - x, s.y0 - y), Math.hypot(s.x1 - x, s.y1 - y)) < 2 * TOUCH * h
        && Math.abs(s.ux * dx + s.uy * dy) > 0.2 && Math.abs(s.ux * dx + s.uy * dy) < 0.95);
      const pointed = b.segs.some((s) => { const c = Math.abs(s.ux * dx + s.uy * dy); return c > 0.2 && c < 0.95; });
      return { kind: 'external', name: label, hint: !pointed ? 0 : slanted ? -1 : 1 };
    }
    const inside = bodies.filter((b) => boxDistance(b, x, y) === 0).sort((a, b) => (a.x1 - a.x0) * (a.y1 - a.y0) - (b.x1 - b.x0) * (b.y1 - b.y0));
    for (const b of [...byDistance, ...inside]) {
      const name = named(b);
      if (name) return { kind: 'equipment', name, body: b, y };
    }
    return { kind: 'open', name: '' };
  };

  const usable = labels.filter((l) => l.seg);
  for (const l of usable) for (const d of [1, -1]) walk(l, d, true);
  const found = new Map(lines.map((r) => [r, []]));
  for (const l of usable) {
    const sides = [1, -1].map((d) => walk(l, d, false));
    const vote = sides.map((ends) => Math.sign(ends.reduce((n, e) => n + (e.flow || e.hint || 0), 0)));
    sides.forEach((ends, i) => {
      for (const e of ends) {
        l.row.path.push(...e.path);
        if (e.kind === 'same') continue;
        // role: 1이면 타겟, -1이면 소스, 0이면 모름
        e.role = Math.sign(e.flow || e.hint || 0) || vote[i] || -vote[1 - i] || 0;
        found.get(l.row).push(e);
      }
    });
  }
  decideDirections(lines, found, h);

  for (const r of lines) {
    const ends = found.get(r), notes = [];
    const list = (role) => [...new Set(ends.filter((e) => e.role === role && e.name).map((e) => e.name))].join(', ');
    r.source = list(-1); r.target = list(1);
    const loose = [...new Set(ends.filter((e) => !e.role && e.name).map((e) => e.name))];
    if (!labels.some((l) => l.row === r && l.seg)) notes.push('옆에서 배관 선을 찾지 못함');
    else if (loose.length) notes.push(`방향을 알 수 없음(${loose.join(' - ')})`);
    else if (!r.source || !r.target) notes.push(`${[!r.source && '소스', !r.target && '타겟'].filter(Boolean).join('와 ')}를 찾지 못함`.replace('타겟를', '타겟을'));
    if (ends.some((e) => e.guess)) notes.push('화살표가 없어 방향은 추정');
    r.note = [r.note, ...notes].filter(Boolean).join(' / ');
  }
}

// 화살표가 없는 라인은 연결 상대에게서 방향을 넘겨받거나 추정한다.
function decideDirections(lines, found, h) {
  const set = (r, end, role, guess) => {
    for (const e of found.get(r)) if (!e.role) { e.role = e === end ? role : -role; if (guess) e.guess = true; }
  };
  const undecided = () => lines.filter((r) => found.get(r).some((e) => !e.role));
  for (let changed = true; changed;) {
    changed = false;
    for (const r of undecided()) for (const e of found.get(r)) {
      if (e.kind !== 'line') continue;
      const back = found.get(e.row).find((o) => o.row === r && o.role);
      if (back) { set(r, e, -back.role, false); changed = true; break; }
    }
  }
  // 같은 유체가 장비를 지나가는 경우: 들어온 장비에서 나가고, 나가는 장비로 들어간다.
  for (const r of undecided()) for (const e of found.get(r)) {
    if (e.kind !== 'equipment' || e.role) continue;
    const roles = lines.filter((o) => o !== r && o.service === r.service).flatMap((o) => found.get(o)).filter((o) => o.name === e.name && o.role && !o.guess).map((o) => o.role);
    if (roles.length && roles.every((v) => v === roles[0])) { set(r, e, -roles[0], true); break; }
  }
  // 장비 바닥에서 아래로 빠지는 배관은 그 장비가 소스일 가능성이 높다.
  for (const r of undecided()) {
    const bottom = found.get(r).filter((e) => e.body && e.dy > 0.98 && e.y - e.body.y0 < 0.25 * (e.body.y1 - e.body.y0) + h);
    if (bottom.length === 1) set(r, bottom[0], -1, true);
  }
}

// 외형 안에 글자가 들어 있는 작은 상자: SEA WATER 같은 도면 밖 연결 표시
function connectorText(b, words, h) {
  const w = b.x1 - b.x0, t = b.y1 - b.y0;
  if (Math.max(w, t) > 25 * h || Math.min(w, t) > 5 * h || Math.max(w, t) < 3 * h) return '';
  return words.filter((q) => q.cx > b.x0 && q.cx < b.x1 && q.cy > b.y0 && q.cy < b.y1).map((q) => q.s.trim()).join(' ');
}

// 장비 외형에 가장 가까운 장비 태그를, 없으면 태그만큼 크게 적힌 이름을 찾는다.
function nameFinder(rows, texts, h) {
  const tags = rows.filter((r) => r.category === 'equipment').flatMap((r) => r.locs.map(([i]) => ({ name: r.tag, t: texts[i] })));
  const minH = Math.max(h, ...tags.map((q) => q.t.h)) * 0.95;
  const titles = rows.filter((r) => r.category === 'other' && WORD.test(r.tag)).flatMap((r) => r.locs.map(([i]) => ({ name: r.tag, t: texts[i] }))).filter((q) => q.t.h >= minH);
  const all = [...tags, ...titles], cache = new Map();
  return (b) => {
    if (cache.has(b)) return cache.get(b);
    let name = '', best = NAME_REACH * h;
    // 장비 태그가 여러 개 들어 있으면 장비가 아니라 도면 테두리나 구역 표시다.
    const frame = new Set(tags.filter((q) => boxDistance(b, q.t.cx, q.t.cy) === 0).map((q) => q.name)).size > 1;
    if (!frame && Math.max(b.x1 - b.x0, b.y1 - b.y0) >= 4 * h) for (const q of all) {
      const d = boxDistance(b, q.t.cx, q.t.cy);
      if (d < best) { best = d; name = q.name; }
    }
    cache.set(b, name);
    return name;
  };
}
