import { Viewer } from './viewer.js';
import { buildXlsx } from './xlsx.js';
import { parseLine } from './extract.js';

const $ = (id) => document.getElementById(id);
const LABEL = { line: '라인넘버', instrument: '계기', valve: '밸브', equipment: '장비', other: '기타 글자' };
const css = getComputedStyle(document.documentElement);
const COLOR = Object.fromEntries(Object.keys(LABEL).map((c) => [c, css.getPropertyValue(`--${c}`).trim()]));

let rows = [], fileName = '', filter = 'all', selected = null, visit = 0, unsaved = false, worker = null, drawing = null;
const viewer = new Viewer($('canvas'), { onPick: (id) => pickFromDrawing(id) });

const setState = (s) => { document.body.dataset.state = s; };

function openFile(file) {
  if (!file) return;
  if (unsaved && !confirm('수정한 내용을 엑셀로 저장하지 않았습니다. 다른 도면을 열까요?')) return;
  if (!/\.dwg$/i.test(file.name)) return fail('DWG 파일만 열 수 있습니다. 확장자가 .dwg인 파일을 골라 주세요.');
  worker?.terminate();
  fileName = file.name;
  $('message').textContent = '';
  $('drop-title').textContent = '도면을 읽는 중입니다';
  $('drop-hint').textContent = file.name;
  $('file-name').textContent = '';
  setState('loading');
  worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
  worker.onmessage = ({ data }) => {
    worker.terminate(); worker = null;
    if (data.error) { console.error(data.error); return fail('이 파일을 읽지 못했습니다. AutoCAD에서 2018 이하 DWG 형식으로 다시 저장한 뒤 열어 보세요.'); }
    if (!data.drawing.texts.length) return fail('도면에서 글자를 찾지 못했습니다. 글자가 선으로 분해되었거나 외부 참조(XREF)에 들어 있는지 확인해 주세요.');
    show(data);
  };
  worker.onerror = (e) => { console.error(e.message); worker?.terminate(); worker = null; fail('추출 프로그램을 불러오지 못했습니다. 인터넷 연결을 확인하고 새로고침해 주세요.'); };
  file.arrayBuffer().then((b) => worker?.postMessage(b, [b]), () => fail('파일을 열지 못했습니다. 파일이 옮겨지거나 삭제되지 않았는지 확인해 주세요.'));
}

function fail(text) {
  rows = []; unsaved = false; drawing = null;
  $('file-name').textContent = '';
  $('drop-title').textContent = 'DWG 파일을 여기에 놓으세요';
  $('drop-hint').textContent = '눌러서 파일을 고를 수도 있습니다';
  $('message').textContent = text;
  setState('empty');
}

function show(data) {
  rows = data.rows; drawing = data.drawing;
  filter = 'all'; selected = null; unsaved = false;
  $('search').value = ''; $('only-review').checked = false;
  $('file-name').textContent = fileName;
  document.title = `${fileName} - 도면 태그 추출기`;
  setState('ready');
  viewer.resize();
  viewer.load(drawing);
  refresh();
  viewer.fitMarks();
}

function refresh() { renderFilters(); renderRows(); renderMarks(); }

function renderMarks() {
  const chosen = rows.find((r) => r.id === selected);
  viewer.path = chosen?.category === 'line' ? chosen.path || [] : [];
  viewer.setMarks(rows.filter((r) => r.category !== 'other' || r.id === selected)
    .flatMap((r) => r.locs.map((members) => ({ rowId: r.id, members, color: COLOR[r.category] }))));
}

function renderFilters() {
  const count = (c) => rows.filter((r) => (c === 'all' ? r.category !== 'other' : r.category === c)).length;
  $('filters').replaceChildren(...['all', ...Object.keys(LABEL)].map((c) => {
    const b = el('button', { type: 'button' });
    b.setAttribute('aria-pressed', filter === c);
    if (c !== 'all') b.append(el('i', { style: `background:${COLOR[c]}` }));
    b.append(`${c === 'all' ? '전체 태그' : LABEL[c]} ${count(c)}`);
    b.onclick = () => { filter = c; renderFilters(); renderRows(); };
    return b;
  }));
  $('review-count').textContent = rows.filter((r) => r.note).length;
}

function visibleRows() {
  const q = $('search').value.trim().toUpperCase(), review = $('only-review').checked;
  return rows.filter((r) => (filter === 'all' ? r.category !== 'other' : r.category === filter)
    && (!review || r.note) && (!q || `${r.tag} ${r.name} ${r.source || ''} ${r.target || ''}`.toUpperCase().includes(q)));
}

function describe(r) {
  if (r.category !== 'line') return r.name;
  const box = el('div', { className: 'flow' });
  for (const [key, label] of [['source', '소스'], ['target', '타겟']]) {
    const input = el('input', { value: r[key] || '', title: r[key] || '', placeholder: '없음', spellcheck: false });
    input.onclick = (e) => e.stopPropagation();
    input.onkeydown = (e) => { if (e.key === 'Enter') input.blur(); };
    input.onchange = () => { r[key] = input.value.trim(); unsaved = true; };
    box.append(el('label', {}, `${label} `, input));
  }
  const swap = el('button', { type: 'button', title: '소스와 타겟 맞바꾸기' }, '⇅');
  swap.setAttribute('aria-label', `${r.tag} 소스와 타겟 맞바꾸기`);
  swap.onclick = (e) => { e.stopPropagation(); [r.source, r.target] = [r.target, r.source]; unsaved = true; renderRows(); };
  box.append(swap);
  return box;
}

function renderRows() {
  const list = visibleRows();
  $('rows').replaceChildren(...list.map(renderRow));
  $('no-rows').hidden = list.length > 0;
}

function renderRow(r) {
  const tr = el('tr'); tr.dataset.id = r.id;
  tr.setAttribute('aria-selected', r.id === selected);
  const tag = el('input', { className: 'tag', value: r.tag, spellcheck: false, style: `background:${COLOR[r.category]}` });
  tag.setAttribute('aria-label', '태그 (수정 가능)');
  tag.onfocus = () => { if (selected !== r.id) pickFromList(r); };
  tag.onkeydown = (e) => { if (e.key === 'Enter') tag.blur(); if (e.key === 'Escape') { tag.value = r.tag; tag.blur(); } };
  tag.onchange = () => {
    const v = tag.value.trim();
    if (!v || v === r.tag) { tag.value = r.tag; return; }
    r.tag = v; r.note = ''; edited(r);
  };
  const info = el('td', { className: 'info' }, describe(r));
  if (r.note) {
    const ok = el('button', { type: 'button' }, '확인함');
    ok.onclick = (e) => { e.stopPropagation(); r.note = ''; edited(r); };
    info.append(el('span', { className: 'note' }, `${r.note} `, ok));
  }
  const select = el('select');
  select.setAttribute('aria-label', `${r.tag} 분류`);
  select.append(...Object.entries(LABEL).map(([v, t]) => el('option', { value: v, selected: v === r.category }, t)));
  select.onclick = (e) => e.stopPropagation();
  select.onchange = () => { r.category = select.value; r.note = ''; edited(r); };
  tr.append(el('td', {}, tag), info, el('td', {}, select), el('td', { className: 'num' }, String(r.locs.length)));
  tr.onclick = (e) => { if (e.target !== tag) pickFromList(r); };
  return tr;
}

function edited(r) {
  if (r.category === 'line') {
    const p = parseLine(r.tag);
    for (const f of ['size', 'service', 'number', 'spec']) r[f] = p?.[f] || '';
  } else {
    const m = /^([A-Z]+)-?(\d.*)$/i.exec(r.tag);
    Object.assign(r, { size: '', spec: '', service: m?.[1] || '', number: m?.[2] || '' });
  }
  unsaved = true;
  refresh();
}

function mark(id) {
  selected = id;
  for (const tr of $('rows').children) tr.setAttribute('aria-selected', Number(tr.dataset.id) === id);
}

// 같은 태그를 다시 누르면 도면의 다음 위치로 넘어간다.
function pickFromList(r) {
  visit = selected === r.id ? visit + 1 : 0;
  mark(r.id);
  renderMarks();
  viewer.select(r.id, visit);
}

function pickFromDrawing(id) {
  const r = rows[rows.findIndex((x) => x.id === id)];
  mark(id);
  if (!visibleRows().includes(r)) {
    filter = 'all'; $('search').value = ''; $('only-review').checked = false;
    if (r.category === 'other') filter = 'other';
    renderFilters(); renderRows();
  }
  visit = 0;
  renderMarks();
  viewer.highlight(id);
  $('rows').querySelector(`[data-id="${id}"]`)?.scrollIntoView({ block: 'center' });
}

function exportExcel() {
  const pos = (r) => { const t = drawing.texts[r.locs[0][0]]; return [Math.round(t.x * 10) / 10, Math.round(t.y * 10) / 10]; };
  const tail = ['개수', '레이어', 'X', 'Y', '확인 필요'];
  const end = (r) => [r.locs.length, r.layer, ...pos(r), r.note];
  const sheet = (c, head, body) => ({ name: LABEL[c], rows: [[...head, ...tail], ...rows.filter((r) => r.category === c).map((r) => [...body(r), ...end(r)])] });
  const code = (r) => [r.tag, r.service, r.number];
  const blob = buildXlsx([
    sheet('line', ['라인넘버', '소스', '타겟', '구경', '유체', '번호', '스펙'], (r) => [r.tag, r.source || '', r.target || '', r.size, r.service, r.number, r.spec]),
    sheet('instrument', ['태그', '기능기호', '번호'], code),
    sheet('valve', ['태그', '기능기호', '번호'], code),
    sheet('equipment', ['태그', '구분', '번호', '이름'], (r) => [...code(r), r.name]),
  ]);
  const a = el('a', { href: URL.createObjectURL(blob), download: `${fileName.replace(/\.dwg$/i, '')}_태그목록.xlsx` });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  unsaved = false;
}

function el(name, props = {}, ...children) {
  const n = document.createElement(name);
  const { style, ...rest } = props;
  Object.assign(n, rest);
  if (style) n.style.cssText = style;
  n.append(...children);
  return n;
}

$('drop').onclick = $('open').onclick = () => { if (document.body.dataset.state !== 'loading') $('file').click(); };
$('file').onchange = (e) => { openFile(e.target.files[0]); e.target.value = ''; };
$('search').oninput = $('only-review').onchange = renderRows;
$('export').onclick = exportExcel;
$('zoom-in').onclick = () => viewer.zoom(1.4);
$('zoom-out').onclick = () => viewer.zoom(1 / 1.4);
$('zoom-fit').onclick = () => viewer.fit();

let drags = 0;
const drag = (n) => { drags = n; document.body.classList.toggle('dragging', n > 0); };
addEventListener('dragenter', () => drag(drags + 1));
addEventListener('dragleave', () => drag(Math.max(0, drags - 1)));
addEventListener('dragover', (e) => e.preventDefault());
addEventListener('drop', (e) => { e.preventDefault(); drag(0); openFile(e.dataTransfer.files[0]); });
addEventListener('beforeunload', (e) => { if (unsaved) e.preventDefault(); });
