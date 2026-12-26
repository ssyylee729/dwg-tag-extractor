// 도면을 캔버스에 그린다. 확대/이동과 형광펜 표시를 맡는다.
const FONT = '"Arial Narrow", "Apple SD Gothic Neo", "Malgun Gothic", sans-serif';
const PATH = '#ffc24d'; // 선택한 라인의 추적 경로
const CAP = 0.72; // CAD 글자 높이는 대문자 높이라서 글꼴 크기로 환산한다

export class Viewer {
  constructor(canvas, { onPick }) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.onPick = onPick;
    this.marks = [];
    this.selected = null;
    this.path = [];
    this.view = { x: 0, y: 0, k: 1 };
    new ResizeObserver(() => this.resize()).observe(canvas);
    this.bindPointer();
  }

  load(drawing) {
    this.texts = drawing.texts;
    this.bounds = mainBounds(drawing);
    this.path = [];
    this.origin = { x: this.bounds.x0, y: this.bounds.y0 };
    this.strokes = groupPaths(drawing.strokes, this.origin, false);
    this.fills = groupPaths(drawing.fills, this.origin, true);
    this.ctx.font = `100px ${FONT}`;
    for (const t of this.texts) t.len = (this.ctx.measureText(t.s).width / 100) * (t.h / CAP) * t.w;
    this.fit();
  }

  // marks: [{ rowId, members: [글자 번호], color }]
  setMarks(marks) {
    this.marks = marks.map((m) => ({ ...m, box: this.boxOf(m.members) }));
    this.marked = new Set(marks.flatMap((m) => m.members));
    this.draw();
  }

  // 표지와 본도면이 한 파일에 있을 때 태그가 있는 쪽을 먼저 보여준다.
  fitMarks() {
    if (!this.marks.length) return this.fit();
    const b = this.marks.map((m) => m.box);
    this.show({ x0: Math.min(...b.map((v) => v.x0)), y0: Math.min(...b.map((v) => v.y0)), x1: Math.max(...b.map((v) => v.x1)), y1: Math.max(...b.map((v) => v.y1)) }, 0.9);
  }

  boxOf(members) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const i of members) {
      const t = this.texts[i], cos = Math.cos(t.rot), sin = Math.sin(t.rot), pad = t.h * 0.3;
      for (const [u, v] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
        const a = (u - t.ax) * t.len + (u ? pad : -pad), b = (v - t.ay) * t.h + (v ? pad : -pad);
        const x = t.x + a * cos - b * sin, y = t.y + a * sin + b * cos;
        x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      }
    }
    return { x0, y0, x1, y1 };
  }

  resize() {
    const { clientWidth: w, clientHeight: h } = this.canvas, dpr = devicePixelRatio || 1;
    if (!w || !h) return;
    const first = !this.w;
    if (!first) { this.view.x -= (w - this.w) / 2 / this.view.k; this.view.y += (h - this.h) / 2 / this.view.k; }
    this.w = w; this.h = h; this.dpr = dpr;
    this.canvas.width = Math.round(w * dpr); this.canvas.height = Math.round(h * dpr);
    if (first && this.bounds) this.fit(); else this.draw();
  }

  // view.x, view.y는 화면 왼쪽 위 모서리의 도면 좌표
  fit() { if (this.w) this.show(this.bounds, 0.95); }

  show(b, fill) {
    const bw = Math.max(b.x1 - b.x0, 1e-6), bh = Math.max(b.y1 - b.y0, 1e-6);
    const k = Math.min(this.w / bw, this.h / bh) * fill;
    this.view = { k, x: (b.x0 + b.x1) / 2 - this.w / 2 / k, y: (b.y0 + b.y1) / 2 + this.h / 2 / k };
    this.draw();
  }

  select(rowId, index = 0) {
    this.selected = rowId;
    const own = this.marks.filter((m) => m.rowId === rowId);
    const mark = own[index % own.length];
    this.focus = mark || null;
    if (mark && this.path.length) {
      // 라인은 소스부터 타겟까지 한눈에 보이게 한다.
      const xs = this.path.flatMap((p) => [p[0], p[2]]), ys = this.path.flatMap((p) => [p[1], p[3]]), m = this.texts[mark.members[0]].h * 12;
      this.show({ x0: Math.min(...xs) - m, x1: Math.max(...xs) + m, y0: Math.min(...ys) - m, y1: Math.max(...ys) + m }, 1);
    } else if (mark) {
      const { box } = mark, m = Math.max(this.texts[mark.members[0]].h * 16, (box.x1 - box.x0) * 1.2);
      this.show({ x0: box.x0 - m, x1: box.x1 + m, y0: box.y0 - m * 0.6, y1: box.y1 + m * 0.6 }, 1);
    } else this.draw();
  }

  highlight(rowId) { this.selected = rowId; this.focus = null; this.draw(); }

  zoom(factor, px = this.w / 2, py = this.h / 2) {
    if (!this.bounds) return;
    const v = this.view, span = Math.max(this.bounds.x1 - this.bounds.x0, this.bounds.y1 - this.bounds.y0);
    const k = Math.min(Math.max(v.k * factor, (0.05 * this.w) / span), (2000 * this.w) / span);
    v.x += px / v.k - px / k; v.y -= py / v.k - py / k; v.k = k;
    this.draw();
  }

  draw() {
    if (this.queued) return;
    this.queued = true;
    requestAnimationFrame(() => { this.queued = false; this.render(); });
  }

  render() {
    const { ctx, view: v, dpr } = this;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    if (!this.bounds || !this.w) return;
    const sx = (x) => (x - v.x) * v.k, sy = (y) => (v.y - y) * v.k;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (this.path.length) {
      ctx.beginPath();
      for (const [x0, y0, x1, y1] of this.path) { ctx.moveTo(sx(x0), sy(y0)); ctx.lineTo(sx(x1), sy(y1)); }
      ctx.lineWidth = 11; ctx.lineCap = 'round'; ctx.strokeStyle = PATH; ctx.stroke(); ctx.lineCap = 'butt';
    }
    for (const m of this.marks) {
      const x = sx(m.box.x0), y = sy(m.box.y1), w = (m.box.x1 - m.box.x0) * v.k, h = (m.box.y1 - m.box.y0) * v.k;
      if (x > this.w || y > this.h || x + w < 0 || y + h < 0) continue;
      ctx.fillStyle = m.color;
      ctx.fillRect(x, y, w, h);
      if (m.rowId === this.selected) {
        ctx.strokeStyle = '#14303b'; ctx.lineWidth = m === this.focus ? 3 : 1.5;
        ctx.strokeRect(x - 3, y - 3, w + 6, h + 6);
      }
    }

    ctx.setTransform(v.k * dpr, 0, 0, -v.k * dpr, sx(this.origin.x) * dpr, sy(this.origin.y) * dpr);
    for (const [color, path] of this.fills) { ctx.fillStyle = color; ctx.fill(path, 'evenodd'); }
    ctx.lineWidth = 1 / v.k; ctx.lineJoin = 'round';
    for (const [color, path] of this.strokes) { ctx.strokeStyle = color; ctx.stroke(path); }

    for (const [i, t] of this.texts.entries()) {
      const size = (t.h / CAP) * v.k;
      if (size < 2.5) continue;
      const x = sx(t.x), y = sy(t.y), reach = t.len * v.k + size;
      if (x < -reach || x > this.w + reach || y < -reach || y > this.h + reach) continue;
      const cos = Math.cos(t.rot), sin = -Math.sin(t.rot);
      ctx.setTransform(cos * t.w * dpr, sin * t.w * dpr, -sin * dpr, cos * dpr, x * dpr, y * dpr);
      ctx.font = `${size}px ${FONT}`; ctx.fillStyle = this.marked?.has(i) ? '#14303b' : t.color;
      ctx.fillText(t.s, (-t.ax * t.len * v.k) / t.w, t.ay * t.h * v.k);
    }
  }

  pickAt(px, py) {
    const v = this.view, x = v.x + px / v.k, y = v.y - py / v.k, slop = 4 / v.k;
    const hit = this.marks.find(({ box: b }) => x > b.x0 - slop && x < b.x1 + slop && y > b.y0 - slop && y < b.y1 + slop);
    if (hit) this.onPick(hit.rowId);
  }

  bindPointer() {
    const c = this.canvas, down = new Map();
    let moved = 0, spread = 0;
    const at = (e) => { const r = c.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    const pair = () => { const [a, b] = [...down.values()]; return [Math.hypot(a[0] - b[0], a[1] - b[1]), (a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; };
    c.addEventListener('wheel', (e) => { e.preventDefault(); this.zoom(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0016)), ...at(e)); }, { passive: false });
    c.addEventListener('pointerdown', (e) => { c.setPointerCapture(e.pointerId); if (!down.size) moved = 0; down.set(e.pointerId, at(e)); if (down.size === 2) spread = pair()[0]; });
    c.addEventListener('pointermove', (e) => {
      if (!down.has(e.pointerId)) return;
      const p = at(e), q = down.get(e.pointerId);
      down.set(e.pointerId, p);
      if (down.size === 2) { const [d, x, y] = pair(); this.zoom(d / (spread || d), x, y); spread = d; moved = 99; return; }
      moved += Math.abs(p[0] - q[0]) + Math.abs(p[1] - q[1]);
      this.view.x -= (p[0] - q[0]) / this.view.k; this.view.y += (p[1] - q[1]) / this.view.k;
      this.draw();
    });
    c.addEventListener('pointerup', (e) => { if (down.delete(e.pointerId) && moved < 5) this.pickAt(...at(e)); });
    c.addEventListener('pointercancel', (e) => down.delete(e.pointerId));
    c.addEventListener('keydown', (e) => {
      const step = 60 / this.view.k;
      const move = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }[e.key];
      if (move) { this.view.x += move[0]; this.view.y += move[1]; this.draw(); }
      else if (e.key === '+' || e.key === '=') this.zoom(1.4);
      else if (e.key === '-') this.zoom(1 / 1.4);
      else if (e.key === '0') this.fit();
      else return;
      e.preventDefault();
    });
  }
}

function groupPaths(items, o, close) {
  const byColor = new Map();
  for (const { color, pts } of items) {
    if (!byColor.has(color)) byColor.set(color, new Path2D());
    const p = byColor.get(color);
    p.moveTo(pts[0] - o.x, pts[1] - o.y);
    for (let i = 2; i < pts.length; i += 2) p.lineTo(pts[i] - o.x, pts[i + 1] - o.y);
    if (close) p.closePath();
  }
  return byColor;
}

// 멀리 떨어진 찌꺼기 객체 때문에 도면이 점처럼 작아지지 않도록
// 양 끝 1%를 뺀 범위를 구한 뒤, 그 근처의 객체만 포함시킨다.
function mainBounds({ strokes, texts }) {
  const boxes = texts.map((t) => [t.cx, t.cy, t.cx, t.cy]);
  for (const { pts } of strokes) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let i = 0; i < pts.length; i += 2) { x0 = Math.min(x0, pts[i]); x1 = Math.max(x1, pts[i]); y0 = Math.min(y0, pts[i + 1]); y1 = Math.max(y1, pts[i + 1]); }
    boxes.push([x0, y0, x1, y1]);
  }
  if (!boxes.length) return { x0: 0, y0: 0, x1: 1, y1: 1 };
  const range = (a, b) => {
    const mid = boxes.map((q) => (q[a] + q[b]) / 2).sort((p, q) => p - q);
    const lo = mid[Math.floor((mid.length - 1) * 0.01)], hi = mid[Math.ceil((mid.length - 1) * 0.99)], pad = (hi - lo) * 0.15 || 1;
    return [lo - pad, hi + pad];
  };
  const [ax, bx] = range(0, 2), [ay, by] = range(1, 3);
  const near = boxes.filter((b) => {
    const x = (b[0] + b[2]) / 2, y = (b[1] + b[3]) / 2;
    return x >= ax && x <= bx && y >= ay && y <= by && b[2] - b[0] <= bx - ax && b[3] - b[1] <= by - ay;
  });
  const fold = (i, f, d) => near.reduce((v, b) => f(v, b[i]), d);
  return { x0: fold(0, Math.min, Infinity), y0: fold(1, Math.min, Infinity), x1: fold(2, Math.max, -Infinity), y1: fold(3, Math.max, -Infinity) };
}
