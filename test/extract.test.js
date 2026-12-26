import test from 'node:test';
import assert from 'node:assert/strict';
import { extractTags, parseLine } from '../js/extract.js';

const T = (s, cx = 0, cy = 0, h = 2, rot = 0) => ({ s, cx, cy, h, rot, layer: '0' });
const tags = (rows, c) => rows.filter((r) => r.category === c).map((r) => r.tag);

test('라인넘버를 구성 요소로 나눈다', () => {
  assert.deepEqual(parseLine('40A-SW-2002-AB1'), { tag: '40A-SW-2002-AB1', size: '40A', service: 'SW', number: '2002', spec: 'AB1' });
  assert.equal(parseLine('2"-CO2-1001-A1A-H').spec, 'A1A-H');
  assert.equal(parseLine('1-1/2"-P-1001-A1A').size, '1-1/2"');
  assert.equal(parseLine('P-1001-2"-A1A').size, '2"');
});

test('날짜, 도면번호, 치수는 라인넘버가 아니다', () => {
  for (const s of ['2022-04-14', 'PID-ABC-001', '40A x 25A', '1 OF 1', 'P-100']) assert.equal(parseLine(s), null, s);
});

test('위아래로 나뉜 계기 글자를 가장 가까운 짝끼리 합친다', () => {
  const rows = extractTags([T('PT', 0, 4), T('1001', 0, 0), T('PI', 8, 4), T('1002', 8, 0), T('XV', 0, -20), T('1003', 0, -24)]);
  assert.deepEqual(tags(rows, 'instrument'), ['PI-1002', 'PT-1001']);
  assert.deepEqual(tags(rows, 'valve'), ['XV-1003']);
});

test('분석계 기호 ORP, PHE도 계기로 본다', () => {
  const rows = extractTags([T('ORP', 0, 4), T('1001', 0, 0), T('PHE', 20, 4), T('1001', 20, 0)]);
  assert.deepEqual(tags(rows, 'instrument'), ['ORP-1001', 'PHE-1001']);
});

test('90도 돌아간 계기 글자도 합친다', () => {
  const rows = extractTags([T('PT', 0, 0, 2, Math.PI / 2), T('1001', 4, 0, 2, Math.PI / 2)]);
  assert.deepEqual(tags(rows, 'instrument'), ['PT-1001']);
});

test('번호 없는 계기는 원 안에 있을 때만 확인 필요로 남긴다', () => {
  const rows = extractTags([T('LG', 0, 0), T('IA', 50, 0)], [{ x: 0, y: 0, r: 4 }]);
  assert.deepEqual(tags(rows, 'instrument'), ['LG']);
  assert.ok(rows.find((r) => r.tag === 'LG').note);
  assert.deepEqual(tags(rows, 'other'), ['IA']);
});

test('같은 장비 태그는 합치고 옆의 이름을 붙인다', () => {
  const rows = extractTags([T('P-100', 0, 0, 4), T('P-100', 0, 100, 4), T('<FEED PUMP>', 30, 100, 3)]);
  const [p] = rows.filter((r) => r.category === 'equipment');
  assert.equal(p.locs.length, 2);
  assert.equal(p.name, 'FEED PUMP');
});

test('한 글자로 된 계기 태그도 분류한다', () => {
  const rows = extractTags([T('PT-101'), T('PSV-203A'), T('TK-10')]);
  assert.deepEqual([tags(rows, 'instrument'), tags(rows, 'valve'), tags(rows, 'equipment')], [['PT-101'], ['PSV-203A'], ['TK-10']]);
});

test('번호가 다른 유체와 겹치면 표시하되, 흔한 경우에는 표시하지 않는다', () => {
  const lines = ['A', 'B', 'C', 'D', 'E'].map((s, i) => T(`25A-${s}-100${i}-X1`));
  const rare = extractTags([...lines, T('25A-Z-1004-X1')]);
  assert.deepEqual(rare.filter((r) => r.note).map((r) => r.tag), ['25A-E-1004-X1', '25A-Z-1004-X1']);
  const common = extractTags(['A', 'B'].flatMap((s) => [1, 2].map((n) => T(`25A-${s}-100${n}-X1`))));
  assert.equal(common.filter((r) => r.note).length, 0);
});

test('분류되지 않은 글자도 버리지 않는다', () => {
  assert.deepEqual(tags(extractTags([T('AIR INLET'), T('  ')]), 'other'), ['AIR INLET']);
});
