import { BOARDS, POSTS } from './posts.js?v=22';
import { COMMENT_MAX, WAIT_SECONDS } from './config.js';
import { store, isPreview } from './store.js?v=7';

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
let me = { votes: {}, seen: {}, drafts: {}, ids: {}, keys: {}, sort: 'old', lastAt: 0 };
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
  const hasWriter = out.some(c => c.name === '글쓴이');
  out.forEach((c, k) => {
    // 익명 번호 순서대로 시간이 흘러요. 글쓴이가 끼어 있으면 위에서부터 차례로
    const i = hasWriter ? k : (parseInt(c.name.slice(2)) || k + 1) - 1;
    const d = new Date(2026, mon - 1, day, h, mi + 2 + Math.floor(i * 1.4));
    c.when = stamp(d);
  });
  return out;
}
const stamp = d => `${two(d.getMonth() + 1)}.${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`;
for (const p of POSTS) p.list = readComments(p);

/* ---------- 상태 ---------- */
let counts = {};            // 방문자들이 더한 숫자 { 글id: {up, down, n, v, s1u, s1d…} }
let view = { post: null, visitors: [], last: null, more: false, state: 'loading', to: null };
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
// posts.js의 '올린때'부터 24시간 동안만 [NEW]가 붙어요.
const isNew = p => { const age = Date.now() - Date.parse(p.올린때); return age >= 0 && age < 24 * 3600000; };
const newTag = p => isNew(p) ? el('em', { className: 'new', textContent: '[NEW]' }) : null;
function postRow(p, showBoard) {
  return el('li', {}, el('a', { href: '#' + p.id },
    el('span', { className: 'row-title' }, newTag(p), p.제목, p.사진 ? el('i', { textContent: '사진' }) : null, el('b', { textContent: num(total(p)) })),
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
  $('title').replaceChildren(...[newTag(p) || (p.인기글 ? el('em', { textContent: '[HOT]' }) : null)].filter(Boolean), p.제목);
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
  return el('li', { id: 'c-' + c.id, className: root ? 're' : '' },
    el('div', { className: 'who' }, el('b', { textContent: c.name, className: c.name === '글쓴이' ? 'writer' : '' }), c.when, c.edited ? ' · 수정됨' : null),
    el('p', { textContent: c.text }),
    el('div', { className: 'act' }, btn('up', '추천', plus('up', 'u')), btn('down', '비추천', plus('down', 'd')),
      el('button', { type: 'button', textContent: '답글', onclick: () => openReply(c, root || c) }),
      me.keys[c.id] ? el('button', { type: 'button', textContent: '수정', onclick: () => openEdit(c) }) : null));
}
function drawComments() {
  const p = view.post; if (!p) return;
  $('count').textContent = num(total(p));
  // 방문자 댓글은 원래 댓글 수 다음 번호부터 이어져요
  // 같은 사람(who)은 한 글 안에서 같은 번호를 써요
  const nums = new Map();
  for (const c of view.visitors) {
    const who = c.who || c.id;
    if (!nums.has(who)) nums.set(who, p.댓글수 + nums.size + 1);
    c.name = '익명 ' + nums.get(who); c.when = stamp(new Date(c.at));
  }
  const all = [...p.list, ...view.visitors];
  const ids = new Set(all.map(c => c.id));
  const roots = all.filter(c => !c.to || !ids.has(c.to));
  const score = c => (c.seed ? c.up + added(p.id, c.id + 'u') - c.down - added(p.id, c.id + 'd') : c.up - c.down);
  if (me.sort === 'best') roots.sort((a, b) => score(b) - score(a));
  const rows = roots.flatMap(c => [commentRow(p, c), ...all.filter(r => r.to === c.id).map(r => commentRow(p, r, c))]);
  const spot = view.to ? rows.findIndex(li => li.id === 'c-' + view.to.at) : -1;
  if (spot >= 0 && reply.parentNode === $('list')) {
    // 답글을 쓰는 중이면 입력칸은 그대로 두고 앞뒤만 새로 그려요 (키보드가 내려가지 않게)
    while (reply.previousSibling) reply.previousSibling.remove();
    while (reply.nextSibling) reply.nextSibling.remove();
    reply.before(...rows.slice(0, spot + 1));
    reply.after(...rows.slice(spot + 1));
  } else {
    if (spot >= 0) rows.splice(spot + 1, 0, reply);
    $('list').replaceChildren(...rows);
  }
  for (const s of ['old', 'best']) $(s).setAttribute('aria-pressed', me.sort === s);
  $('load').hidden = !(view.more || view.state === 'error');
  $('load').textContent = view.state === 'error' ? '새 댓글을 못 불러왔어요. 다시 시도' : '댓글 더 보기';
}
function drawForm() { $('left').textContent = `${$('text').value.length}/${COMMENT_MAX}`; }

/* 답글 입력칸: 누른 댓글 바로 아래에 열려요 */
const reply = $('reply');
const inReply = id => reply.querySelector('#' + id);   // 입력칸이 화면에서 빠져 있을 때도 찾기
reply.remove();
function openReply(c, root) {
  if (view.to?.at === c.id && !view.to.edit) return closeReply();   // 한 번 더 누르면 닫기
  if (view.to?.edit) inReply('replyText').value = '';
  openBox({ id: root.id, at: c.id }, c.name + '에게 답글', '등록');
}
/* 내가 단 댓글 고치기: 답글 입력칸을 같이 써요 */
function openEdit(c) {
  if (view.to?.at === c.id && view.to.edit) return closeReply();
  inReply('replyText').value = c.text;
  openBox({ at: c.id, edit: c }, '내 댓글 수정', '저장');
}
function openBox(to, label, button) {
  view.to = to;
  reply.remove();
  inReply('replyTo').textContent = label;
  inReply('replySend').textContent = button;
  drawComments();
  inReply('replyText').focus({ preventScroll: true });
  reply.scrollIntoView({ block: 'nearest' });
}
function closeReply() {
  if (view.to?.edit) inReply('replyText').value = '';
  view.to = null; drawComments();
}
async function saveEdit() {
  const v = view, id = v.to.edit.id, box = inReply('replyText'), text = box.value.trim();
  if (!text || busy) return;
  busy = true; inReply('replySend').disabled = true;
  try {
    await (await store).edit(v.post.id, id, text, me.keys[id]);
    if (v === view) {
      const c = v.visitors.find(x => x.id === id);
      if (c) { c.text = text; c.edited = true; }
      box.blur(); closeReply(); reveal(id);
    }
    toast('댓글을 고쳤어요.');
  } catch { toast('못 고쳤어요. 잠시 뒤에 다시 눌러 주세요.'); }
  busy = false; inReply('replySend').disabled = false;
}
function reveal(id) {
  const li = $('c-' + id);
  if (!li) return;
  li.classList.add('new');
  li.scrollIntoView({ block: 'center' });
}
async function loadComments() {
  const p = view.post, v = view;
  try {
    const r = await (await store).comments(p.id, v.last);
    if (v !== view) return;
    const got = new Set(r.items.map(c => c.id));
    v.visitors = [...v.visitors.filter(c => !got.has(c.id)), ...r.items].sort((a, b) => a.at - b.at);
    v.last = r.last; v.more = r.more; v.state = 'ok';
  } catch { if (v !== view) return; v.state = 'error'; }
  drawComments();
}
/* 글을 보고 있는 동안 다른 사람이 단 댓글과 추천을 가져와요.
   무료 사용량을 아끼려고 숫자만 먼저 보고, 댓글이 늘었을 때만 새 댓글을 불러와요 */
const LIVE_SECONDS = 20;
const IDLE_MINUTES = 5;      // 이만큼 손대지 않으면 다시 만질 때까지 멈춰요
let touchedAt = Date.now();
for (const t of ['pointerdown', 'scroll', 'keydown']) addEventListener(t, () => { touchedAt = Date.now(); }, { passive: true });
async function live() {
  const v = view, p = v.post;
  if (!p || document.hidden || Date.now() - touchedAt > IDLE_MINUTES * 60000) return;
  if (busy || voting.size) return;
  try {
    const got = await (await store).count(p.id);
    if (v !== view || busy || voting.size) return;
    const before = counts[p.id]?.n || 0;
    counts[p.id] = got;
    drawVotes(); drawComments();
    if ((got.n || 0) > before && !v.more) loadComments();
  } catch {}
}
setInterval(live, LIVE_SECONDS * 1000);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  touchedAt = Date.now();
  if (view.post) live(); else refresh();
});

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
  view = { post: p, visitors: [], last: null, more: false, state: 'loading', to: null };
  $('text').value = me.drafts[p.id] || ''; inReply('replyText').value = '';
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
inReply('cancel').onclick = closeReply;
inReply('replyText').maxLength = COMMENT_MAX;
$('text').maxLength = COMMENT_MAX;
$('text').oninput = () => { me.drafts[view.post.id] = $('text').value; remember(); drawForm(); };
// 글마다 다른 무작위 이름표. 다른 글의 댓글과 같은 사람인지는 아무도 알 수 없어요
function whoAmI(id) {
  return (me.ids[id] ??= Array.from(crypto.getRandomValues(new Uint8Array(8)), b => b.toString(16).padStart(2, '0')).join(''));
}
async function send(box, button, to) {
  const v = view, p = v.post, text = box.value.trim();
  if (!text || busy) return;
  const wait = Math.ceil(WAIT_SECONDS - (Date.now() - me.lastAt) / 1000);
  if (wait > 0) return toast(`${wait}초 뒤에 또 쓸 수 있어요.`);
  busy = true; button.disabled = true;
  try {
    const c = await (await store).add(p.id, text, to, whoAmI(p.id));
    if (c.secret) me.keys[c.id] = c.secret;   // 이 기기에서만 고칠 수 있게 하는 열쇠
    (counts[p.id] ??= {}).n = (counts[p.id].n || 0) + 1;
    me.lastAt = Date.now();
    if (!to) delete me.drafts[p.id];
    remember();
    if (v === view) {
      v.visitors.push(c);
      if (to) v.to = null;
      box.value = ''; box.blur();
      drawComments(); drawForm(); reveal(c.id);
    }
    toast(to ? '답글을 달았어요.' : '댓글을 달았어요.');
  } catch { toast('못 달았어요. 쓴 글은 그대로 있으니 다시 눌러 주세요.'); }
  busy = false; button.disabled = false;
}
$('form').onsubmit = e => { e.preventDefault(); send($('text'), $('send'), null); };
inReply('replyForm').onsubmit = e => { e.preventDefault(); view.to.edit ? saveEdit() : send(inReply('replyText'), inReply('replySend'), view.to.id); };

$('preview').hidden = !isPreview;
addEventListener('hashchange', route);
route();
