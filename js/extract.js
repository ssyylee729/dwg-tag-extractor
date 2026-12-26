// 도면 글자 목록에서 태그를 찾아 분류한다. 화면과 무관한 순수 함수만 둔다.
// text: { s, cx, cy, h, rot, layer }   circle: { x, y, r }

export const CATEGORIES = ['line', 'instrument', 'valve', 'equipment', 'other'];

const SIZE = String.raw`\d+(?:[-.]\d+)?(?:\/\d+)?`;
// 50A-CW-2001-A1, 2"-CO2-1001-A1A, 100-P-1001-A1
const LINE_SIZE_FIRST = new RegExp(
  String.raw`^(${SIZE}(?:A|B|"|''|MM)?)-([A-Z][A-Z0-9]{0,5})-(\d{2,7}[A-Z]?)((?:-[A-Z0-9.]+)*)$`, 'i');
// P-1001-2"-A1A
const LINE_SERVICE_FIRST = new RegExp(
  String.raw`^([A-Z][A-Z0-9]{0,5})-(\d{2,7}[A-Z]?)-(${SIZE}(?:A|B|"|''|MM))((?:-[A-Z0-9.]+)*)$`, 'i');

const SINGLE_TAG = /^([A-Z]{1,5})-?(\d{2,5}[A-Z]?(?:\/[A-Z])*)$/;
const HYPHEN_TAG = /^([A-Z]{1,5})-(\d{2,5}[A-Z]?(?:\/[A-Z])*)$/;
const CODE = /^[A-Z]{2,5}$/;
const NUMBER = /^\d{2,6}[A-Z]{0,2}$/;

const EQUIPMENT_PREFIX = new Set(('TK HE HX EX VP AG CT FD BL CP DR RX SC ST MX CV WT').split(' '));
const NOT_A_CODE = new Set(('DN NPS NO REV DWG SHT EL ID OD DATE TYPE SIZE').split(' '));
// ISA 5.1 식별문자: 측정 변수 + 기능 문자
const ISA = /^(?:ORP|(?:ORP|PH|[A-Z])[DFQSKJ]?[AEGILRSTCVYHZO]{1,3})$/;

export function normalize(s) {
  return s.trim().replace(/[“”″]/g, '"').replace(/[–—−]/g, '-').replace(/\s*-\s*/g, '-').toUpperCase();
}

export function parseLine(raw) {
  const s = normalize(raw);
  let m = LINE_SIZE_FIRST.exec(s);
  let parts;
  if (m) parts = { size: m[1], service: m[2], number: m[3], spec: m[4].slice(1) };
  else if ((m = LINE_SERVICE_FIRST.exec(s))) parts = { service: m[1], number: m[2], size: m[3], spec: m[4].slice(1) };
  else return null;
  // 단위도 스펙도 없으면 라인넘버라고 볼 근거가 부족하다.
  if (!/[AB"'M]$/.test(parts.size) && !parts.spec) return null;
  return { tag: s, ...parts };
}

export function codeCategory(code) {
  return /V$/.test(code) ? 'valve' : 'instrument';
}

function classifySingle(s) {
  const m = HYPHEN_TAG.exec(s) || (SINGLE_TAG.exec(s)?.[1].length >= 2 ? SINGLE_TAG.exec(s) : null);
  if (!m || NOT_A_CODE.has(m[1])) return null;
  const [, code, number] = m;
  const tag = `${code}-${number}`;
  if (code.length === 1 || EQUIPMENT_PREFIX.has(code)) return s.includes('-') ? { category: 'equipment', tag, code, number } : null;
  if (ISA.test(code)) return { category: codeCategory(code), tag, code, number };
  return s.includes('-') ? { category: 'equipment', tag, code, number, note: '분류가 확실하지 않음' } : null;
}

// 계기 원 안에 위아래로 나뉜 "PT" + "1001"을 가까운 것부터 짝짓는다.
export function pairBubbles(codes, numbers) {
  const cell = Math.max(1e-9, ...codes.map((c) => c.h * 4));
  const grid = new Map();
  const key = (x, y) => `${Math.floor(x / cell)},${Math.floor(y / cell)}`;
  for (const n of numbers) {
    const k = key(n.cx, n.cy);
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push(n);
  }
  const candidates = [];
  for (const c of codes) {
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      for (const n of grid.get(key(c.cx + i * cell, c.cy + j * cell)) || []) {
        if (Math.abs(n.h - c.h) > 0.4 * c.h) continue;
        const dx = n.cx - c.cx, dy = n.cy - c.cy;
        const cos = Math.cos(c.rot), sin = Math.sin(c.rot);
        const side = Math.abs(dx * cos + dy * sin) / c.h;
        const down = (dx * sin - dy * cos) / c.h;
        if (side > 1.6 || down < 0.9 || down > 3.2) continue;
        candidates.push({ c, n, d: Math.hypot(side, down) });
      }
    }
  }
  candidates.sort((a, b) => a.d - b.d);
  const used = new Set();
  const pairs = [];
  for (const { c, n } of candidates) {
    if (used.has(c) || used.has(n)) continue;
    used.add(c).add(n);
    pairs.push([c, n]);
  }
  return pairs;
}

function insideBubble(t, circles) {
  return circles.some((c) => c.r > t.h && c.r < t.h * 6 && Math.hypot(c.x - t.cx, c.y - t.cy) < c.r);
}

// 장비 태그 옆에 <CIRCULATION PUMP>처럼 적힌 이름을 찾는다.
function findName(tagText, names) {
  let best = null, bestDx = Infinity;
  for (const n of names) {
    const dx = n.cx - tagText.cx;
    if (dx > 0 && dx < tagText.h * 18 && Math.abs(n.cy - tagText.cy) < tagText.h && dx < bestDx) {
      best = n; bestDx = dx;
    }
  }
  return best ? best.s.trim().slice(1, -1).trim() : '';
}

export function extractTags(texts, circles = []) {
  const items = texts.map((t, i) => ({ ...t, i, n: normalize(t.s) })).filter((t) => t.n);
  const rows = new Map();
  const add = (category, tag, members, extra = {}) => {
    const k = `${category}|${tag}`;
    let row = rows.get(k);
    if (!row) {
      row = { category, tag, size: '', service: '', number: '', spec: '', name: '', note: '', layer: members[0].layer, locs: [] };
      rows.set(k, row);
    }
    for (const [f, v] of Object.entries(extra)) if (v && !row[f]) row[f] = v;
    row.locs.push(members.map((m) => m.i));
  };


  const names = items.filter((t) => /^<[^<>]+>$/.test(t.n));
  const rest = [];
  for (const t of items) {
    const line = parseLine(t.n);
    if (line) {
      const { tag, ...parts } = line;
      add('line', tag, [t], parts);
      continue;
    }
    const single = classifySingle(t.n);
    if (single) {
      add(single.category, single.tag, [t], {
        service: single.code, number: single.number, note: single.note,
        name: single.category === 'equipment' ? findName(t, names) : '',
      });
      continue;
    }
    rest.push(t);
  }

  const codes = rest.filter((t) => CODE.test(t.n) && ISA.test(t.n) && !NOT_A_CODE.has(t.n));
  const done = new Set();
  for (const [c, n] of pairBubbles(codes, rest.filter((t) => NUMBER.test(t.n)))) {
    done.add(c).add(n);
    add(codeCategory(c.n), `${c.n}-${n.n}`, [c, n], { service: c.n, number: n.n });
  }
  for (const c of codes) {
    if (done.has(c) || !insideBubble(c, circles)) continue;
    done.add(c);
    add(codeCategory(c.n), c.n, [c], { service: c.n, note: '번호가 없음' });
  }
  for (const t of rest) if (!done.has(t)) add('other', t.s.trim(), [t]);

  const list = [...rows.values()];
  flagNumberConflicts(list.filter((r) => r.category === 'line'));
  list.sort((a, b) => CATEGORIES.indexOf(a.category) - CATEGORIES.indexOf(b.category)
    || sortKey(a).localeCompare(sortKey(b), 'en', { numeric: true }));
  return list.map((r, id) => ({ id, ...r }));
}

const sortKey = (r) => (r.category === 'line' ? `${r.number} ${r.tag}` : r.tag);

// 같은 번호가 서로 다른 유체에 쓰이면 오기일 수 있다. 유체별로 번호를
// 따로 매기는 도면에서는 대부분이 겹치므로, 드물 때만 표시한다.
function flagNumberConflicts(lines) {
  const byNumber = new Map();
  for (const r of lines) {
    if (!byNumber.has(r.number)) byNumber.set(r.number, []);
    byNumber.get(r.number).push(r);
  }
  const clashes = [...byNumber.values()].filter((g) => new Set(g.map((r) => r.service)).size > 1);
  if (clashes.length > byNumber.size * 0.2) return;
  for (const group of clashes) {
    const services = [...new Set(group.map((r) => r.service))].join(', ');
    for (const r of group) r.note ||= `번호 ${r.number}이 여러 유체(${services})에 쓰임`;
  }
}
