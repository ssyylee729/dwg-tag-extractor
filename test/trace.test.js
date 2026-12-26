import test from 'node:test';
import assert from 'node:assert/strict';
import { extractTags } from '../js/extract.js';
import { findArrows, traceLines } from '../js/trace.js';

const PIPE = 'green', BODY = 'black';
const L = (color, ...pts) => ({ color, pts });
const box = (x0, y0, x1, y1) => L(BODY, x0, y0, x1, y0, x1, y1, x0, y1, x0, y0);
const T = (s, cx, cy, h = 2) => ({ s, cx, cy, h, rot: 0, layer: '0' });
const right = (x, y) => ({ pts: [x - 3, y - 1, x, y, x - 3, y + 1, x - 3, y - 1] });

function run(texts, strokes, fills = []) {
  const rows = extractTags(texts);
  traceLines(rows, { texts, strokes, fills });
  return Object.fromEntries(rows.filter((r) => r.category === 'line').map((r) => [r.tag, r]));
}
const tanks = [box(-20, -10, 0, 10), box(100, -10, 120, 10)];
const tankTags = [T('T-101', -10, 14, 3), T('T-102', 110, 14, 3)];
const A = '50A-P-2001-X1', B = '50A-P-2002-X1';

test('화살표 방향으로 소스와 타겟을 정하고 밸브 빈칸을 건넌다', () => {
  const r = run([...tankTags, T(A, 30, 2)], [...tanks, L(PIPE, 0, 0, 60, 0), L(PIPE, 66, 0, 100, 0)], [right(90, 0)])[A];
  assert.deepEqual([r.source, r.target, r.note], ['T-101', 'T-102', '']);
  assert.ok(r.path.length > 0);
});

test('화살표가 반대면 소스와 타겟도 반대다', () => {
  const left = { pts: [53, -1, 50, 0, 53, 1, 53, -1] };
  const r = run([...tankTags, T(A, 30, 2)], [...tanks, L(PIPE, 0, 0, 100, 0)], [left])[A];
  assert.deepEqual([r.source, r.target], ['T-102', 'T-101']);
});

test('방향의 근거가 없으면 채우지 않고 확인 필요로 남긴다', () => {
  const r = run([...tankTags, T(A, 30, 2)], [...tanks, L(PIPE, 0, 0, 100, 0)])[A];
  assert.deepEqual([r.source, r.target], ['', '']);
  assert.match(r.note, /방향을 알 수 없음/);
});

test('넓은 빈칸은 다른 배관이 가로지를 때만 건넌다', () => {
  const broken = [...tanks, L(PIPE, 0, 0, 50, 0), L(PIPE, 62, 0, 100, 0)];
  const texts = [...tankTags, T(A, 30, 2)];
  assert.equal(run(texts, broken, [right(20, 0)])[A].target, '');
  assert.equal(run(texts, [...broken, L(PIPE, 56, -30, 56, 30)], [right(20, 0)])[A].target, 'T-102');
});

test('다른 라인에서 갈라진 라인은 그 라인을 소스로 적는다', () => {
  const r = run([...tankTags, T('T-103', 50, 74, 3), T(A, 20, 2), { ...T(B, 48, 30), rot: Math.PI / 2 }],
    [...tanks, box(40, 60, 60, 70), L(PIPE, 0, 0, 100, 0), L(PIPE, 50, 0, 50, 60)],
    [right(90, 0), { pts: [49, 50, 50, 53, 51, 50, 49, 50] }]);
  assert.deepEqual([r[A].source, r[A].target], ['T-101', 'T-102']);
  assert.deepEqual([r[B].source, r[B].target], [A, 'T-103']);
});

test('도면 밖 연결 표시는 뾰족한 쪽으로 들어오는지 나가는지 구분한다', () => {
  const incoming = L(BODY, -40, -3, -6, -3, 0, 0, -6, 3, -40, 3, -40, -3);
  const outgoing = L(BODY, 0, -3, 0, 3, -34, 3, -40, 0, -34, -3, 0, -3);
  const go = (flag) => run([tankTags[1], T('CITY WATER', -20, 0), T(A, 30, 2)], [tanks[1], flag, L(PIPE, 0, 0, 100, 0)])[A];
  assert.deepEqual([go(incoming).source, go(incoming).target], ['CITY WATER', 'T-102']);
  assert.deepEqual([go(outgoing).source, go(outgoing).target], ['T-102', 'CITY WATER']);
});

test('배관 선이 없는 라인넘버도 오류 없이 표시한다', () => {
  assert.match(run([T(A, 0, 0)], [])[A].note, /배관 선을 찾지 못함/);
});

test('화살표 꼭짓점은 가장 짧은 변의 맞은편이다', () => {
  const [a] = findArrows([right(10, 5)]);
  assert.deepEqual([a.x1, a.y1], [10, 5]);
});
