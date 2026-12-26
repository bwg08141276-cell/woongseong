import { BOARDS, POSTS } from './posts.js';
import { COMMENT_MAX, WAIT_SECONDS } from './config.js';
import { store, isPreview } from './store.js';

const $ = id => document.getElementById(id);
const num = n => n.toLocaleString('ko-KR');
const two = n => String(n).padStart(2, '0');
const el = (tag, props = {}, ...kids) => {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...kids.filter(k => k != null));
  return e;
};

/* ---------- 이 기기가 기억하는 것: 누른 추천, 쓰다 만 댓글 ---------- */
const KEY = 'woongseong-me';
let me = { votes: {}, seen: {}, drafts: {}, sort: 'old', lastAt: 0 };
try { me = { ...me, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch {}
const remember = () => { try { localStorage.setItem(KEY, JSON.stringify(me)); } catch {} };

/* ---------- posts.js 의 댓글 글자를 읽기 ---------- */
function readComments(post) {
  const out = [];
  let last = null, root = null;
  for (const raw of post.댓글.trim().split('\n')) {
    const line = raw.trim();
    const m = line.match(/^(ㄴ\s*)?(익명\s*\d+|글쓴이)((?:\s+[+-]\d+)*)\s+(.*)$/);
    if (m) {
      const n = sign => +(m[3].match(new RegExp('\\' + sign + '(\\d+)'))?.[1] || 0);
      last = { id: 's' + (out.length + 1), seed: true, name: m[2], up: n('+'), down: n('-'), text: m[4], to: null };
      if (m[1] && root) last.to = root.id; else root = last;
      out.push(last);
    } else if (last && line) last.text += '\n' + line;
  }
  const [h, mi] = post.시각.split(':').map(Number);
  const [mon, day] = post.날짜.split('.').map(Number);
  out.forEach((c, k) => {
    const i = (parseInt(c.name.slice(2)) || k + 1) - 1;   // 익명 번호 순서대로 시간이 흘러요
    const d = new Date(2026, mon - 1, day, h, mi + 2 + Math.floor(i * 1.4));
    c.when = stamp(d);
  });
  return out;
}
const stamp = d => `${two(d.getMonth() + 1)}.${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`;
for (const p of POSTS) p.list = readComments(p);

/* ---------- 상태 ---------- */
let counts = {};            // 방문자들이 더한 숫자 { 글id: {up, down, n, v, s1u, s1d…} }
let view = { post: null, visitors: [], next: null, state: 'loading', to: null };
let busy = false;
const added = (id, key) => Math.max(0, counts[id]?.[key] || 0);
const total = p => p.댓글수 + added(p.id, 'n');

let toastTimer;
function toast(text) {
  $('toast').textContent = text; $('toast').hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { $('toast').hidden = true; }, 2600);
}

/* ---------- 추천·비추천: 한 번 더 누르면 취소, 반대쪽을 누르면 옮겨가기 ---------- */
const voting = new Set();
async function vote(key, side, change, redraw) {
  if (voting.has(key)) return;
  voting.add(key);
  const steps = [];
  const now = me.votes[key];
  if (now) steps.push([now, -1]);
  if (now !== side) steps.push([side, 1]);
  try {
    const db = await store;
    for (const [s, by] of steps) {
      await change(db, s, by);
      if (by > 0) me.votes[key] = s; else delete me.votes[key];
      remember(); redraw();
    }
  } catch { toast('연결이 잘 안 돼요. 잠시 뒤에 다시 눌러 주세요.'); }
  voting.delete(key); redraw();
}
const votePost = (p, side) => vote(p.id, side, async (db, s, by) => {
  await db.bump(p.id, s, by);
  (counts[p.id] ??= {})[s] = (counts[p.id][s] || 0) + by;
}, drawVotes);
const voteComment = (p, c, side) => vote(p.id + '/' + c.id, side, async (db, s, by) => {
  if (c.seed) {
    const k = c.id + s[0];
    await db.bump(p.id, k, by);
    (counts[p.id] ??= {})[k] = (counts[p.id][k] || 0) + by;
  } else { await db.voteComment(p.id, c.id, s, by); c[s] += by; }
}, drawComments);

/* ---------- 목록 화면 ---------- */
function drawTabs(cur) {
  $('tabs').replaceChildren(...[['hot', '인기글'], ...Object.entries(BOARDS)].map(([id, name]) => {
    const a = el('a', { href: '#' + id, textContent: name });
    if (id === cur) a.setAttribute('aria-current', 'page');
    return a;
  }));
}
function postRow(p, showBoard) {
  return el('li', {}, el('a', { href: '#' + p.id },
    el('span', { className: 'row-title' }, p.제목, p.사진 ? el('i', { textContent: '사진' }) : null, el('b', { textContent: num(total(p)) })),
    el('span', { className: 'row-meta' },
      showBoard ? el('span', { textContent: BOARDS[p.게시판] }) : null,
      el('span', { textContent: p.날짜 + ' ' + p.시각 }),
      el('span', { textContent: '조회 ' + num(p.조회 + added(p.id, 'v')) }),
      el('span', { textContent: '추천 ' + num(p.추천 + added(p.id, 'up')) }))));
}
const pick = board => board === 'hot'
  ? POSTS.filter(p => p.인기글).sort((a, b) => b.조회 + added(b.id, 'v') - a.조회 - added(a.id, 'v'))
  : POSTS.filter(p => p.게시판 === board);
function drawList(board) {
  const items = pick(board);
  $('rows').replaceChildren(...(items.length ? items.map(p => postRow(p, board === 'hot'))
    : [el('li', { className: 'empty', textContent: '아직 올라온 글이 없어요.' })]));
}

/* ---------- 글 화면 ---------- */
function drawPost(p) {
  $('cat').textContent = BOARDS[p.게시판]; $('cat').href = '#' + p.게시판;
  $('title').replaceChildren(...(p.인기글 ? [el('em', { textContent: '[HOT]' })] : []), p.제목);
  $('body').replaceChildren(...p.본문.trim().split(/\n\s*\n/).map(part =>
    part.trim() === '[사진]' && p.사진 ? el('img', { src: p.사진, alt: '본문에 첨부된 사진' }) : el('p', { textContent: part.trim() })));
  $('more').replaceChildren(...POSTS.filter(x => x !== p && x.게시판 === p.게시판)
    .concat(POSTS.filter(x => x !== p && x.게시판 !== p.게시판 && x.인기글)).slice(0, 5).map(x => postRow(x, true)));
}
function drawVotes() {
  const p = view.post; if (!p) return;
  $('meta').replaceChildren(...[p.글쓴이, p.날짜 + ' ' + p.시각, '조회 ' + num(p.조회 + added(p.id, 'v'))].map(t => el('span', { textContent: t })));
  for (const [id, base] of [['up', p.추천], ['down', p.비추천]]) {
    $(id).setAttribute('aria-pressed', me.votes[p.id] === id);
    $(id).querySelector('b').textContent = num(base + added(p.id, id));
  }
}
function commentRow(p, c, root) {
  const mine = me.votes[p.id + '/' + c.id];
  const plus = (s, k) => c.seed ? c[s] + added(p.id, c.id + k) : Math.max(0, c[s]);
  const btn = (side, label, n) => {
    const b = el('button', { type: 'button', textContent: `${label} ${num(n)}`, onclick: () => voteComment(p, c, side) });
    b.setAttribute('aria-pressed', mine === side); return b;
  };
  return el('li', { className: root ? 're' : '' },
    el('div', { className: 'who' }, el('b', { textContent: c.name }), c.when),
    el('p', { textContent: c.text }),
    el('div', { className: 'act' }, btn('up', '추천', plus('up', 'u')), btn('down', '비추천', plus('down', 'd')),
      el('button', { type: 'button', textContent: '답글', onclick: () => {
        view.to = { id: (root || c).id, name: c.name }; drawForm(); $('text').focus();
      } })));
}
function drawComments() {
  const p = view.post; if (!p) return;
  $('count').textContent = num(total(p));
  // 방문자 댓글은 원래 댓글 수 다음 번호부터 이어져요
  view.visitors.forEach((c, i) => { c.name = '익명 ' + (p.댓글수 + i + 1); c.when = stamp(new Date(c.at)); });
  const all = [...p.list, ...view.visitors];
  const ids = new Set(all.map(c => c.id));
  const roots = all.filter(c => !c.to || !ids.has(c.to));
  const score = c => (c.seed ? c.up + added(p.id, c.id + 'u') - c.down - added(p.id, c.id + 'd') : c.up - c.down);
  if (me.sort === 'best') roots.sort((a, b) => score(b) - score(a));
  $('list').replaceChildren(...roots.flatMap(c => [commentRow(p, c), ...all.filter(r => r.to === c.id).map(r => commentRow(p, r, c))]));
  for (const s of ['old', 'best']) $(s).setAttribute('aria-pressed', me.sort === s);
  $('load').hidden = !(view.next || view.state === 'error');
  $('load').textContent = view.state === 'error' ? '새 댓글을 못 불러왔어요. 다시 시도' : '댓글 더 보기';
}
function drawForm() {
  $('to').textContent = view.to ? view.to.name + '에게 답글' : '익명으로 댓글 쓰기';
  $('cancel').hidden = !view.to;
  $('left').textContent = `${$('text').value.length}/${COMMENT_MAX}`;
}
async function loadComments() {
  const p = view.post, v = view;
  try {
    const db = await store;
    const r = await db.comments(p.id, v.next ?? undefined);
    if (v !== view) return;
    const have = new Set(v.visitors.map(c => c.id));
    v.visitors.push(...r.items.filter(c => !have.has(c.id)));
    v.visitors.sort((a, b) => a.at - b.at);
    v.next = r.next; v.state = 'ok';
  } catch { if (v !== view) return; v.state = 'error'; }
  drawComments();
}

/* ---------- 화면 이동: 주소 뒤의 #글이름, #게시판이름 ---------- */
let shown = null;
const at = {};
function route() {
  const id = location.hash.slice(1);
  const p = POSTS.find(x => x.id === id);
  const board = p ? null : (BOARDS[id] ? id : 'hot');
  const key = p ? p.id : board;
  if (key === shown) return;
  if (shown) at[shown] = scrollY;
  shown = key;
  $('listView').hidden = !!p; $('postView').hidden = !p;
  drawTabs(p ? p.게시판 : board);
  document.title = p ? p.제목 + ' - 웅성웅성' : '웅성웅성';
  if (!p) { view = { post: null }; drawList(board); scrollTo(0, at[key] || 0); refresh(); return; }
  view = { post: p, visitors: [], next: null, state: 'loading', to: null };
  $('text').value = me.drafts[p.id] || '';
  drawPost(p); drawVotes(); drawComments(); drawForm(); scrollTo(0, 0);
  loadComments(); refresh(); see(p);
}
async function see(p) {
  if (me.seen[p.id]) return;
  me.seen[p.id] = 1; remember();
  try { await (await store).bump(p.id, 'v', 1); (counts[p.id] ??= {}).v = (counts[p.id].v || 0) + 1; drawVotes(); }
  catch { delete me.seen[p.id]; remember(); }
}
let freshAt = 0;
async function refresh() {
  if (Date.now() - freshAt < 30000) return;   // 무료 사용량을 아끼려고 30초에 한 번만
  freshAt = Date.now();
  try {
    const got = await (await store).counts();
    if (voting.size || busy) return;
    counts = got;
    if (view.post) { drawVotes(); drawComments(); drawPost(view.post); } else drawList(shown);
  } catch { freshAt = 0; }
}

/* ---------- 누르기 ---------- */
for (const s of ['up', 'down']) $(s).onclick = () => votePost(view.post, s);
for (const s of ['old', 'best']) $(s).onclick = () => { me.sort = s; remember(); drawComments(); };
$('load').onclick = loadComments;
$('cancel').onclick = () => { view.to = null; drawForm(); };
$('text').maxLength = COMMENT_MAX;
$('text').oninput = () => { me.drafts[view.post.id] = $('text').value; remember(); drawForm(); };
$('form').onsubmit = async e => {
  e.preventDefault();
  const v = view, p = v.post, text = $('text').value.trim();
  if (!text || busy) return;
  const wait = Math.ceil(WAIT_SECONDS - (Date.now() - me.lastAt) / 1000);
  if (wait > 0) return toast(`${wait}초 뒤에 또 쓸 수 있어요.`);
  busy = true; $('send').disabled = true;
  try {
    const c = await (await store).add(p.id, text, v.to?.id ?? null);
    (counts[p.id] ??= {}).n = (counts[p.id].n || 0) + 1;
    me.lastAt = Date.now(); delete me.drafts[p.id]; remember();
    if (v === view) {
      v.visitors.push(c); v.to = null; $('text').value = '';
      drawComments(); drawForm();
    }
    toast('댓글을 달았어요.');
  } catch { toast('댓글을 못 달았어요. 쓴 글은 그대로 있으니 다시 눌러 주세요.'); }
  busy = false; $('send').disabled = false;
};

$('preview').hidden = !isPreview;
addEventListener('hashchange', route);
route();
