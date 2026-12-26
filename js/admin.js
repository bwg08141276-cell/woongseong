// 관리자 화면: 방문자가 단 댓글을 최신순으로 보고 지워요.
// 진짜 보안은 firestore.rules 가 맡아요. 관리자 계정이 아니면 서버가 지우기를 거절해요.
import { FIREBASE } from './config.js';
import { POSTS } from './posts.js';

const SDK = 'https://www.gstatic.com/firebasejs/13.4.0/';
const $ = id => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const say = t => { $('msg').textContent = t; $('msg').hidden = !t; };

async function start() {
  if (!FIREBASE) return say('Firebase를 연결하면 여기서 댓글을 관리할 수 있어요.');
  const [{ initializeApp }, F, A] = await Promise.all(
    ['app', 'firestore-lite', 'auth'].map(n => import(`${SDK}firebase-${n}.js`)));
  const app = initializeApp(FIREBASE), db = F.getFirestore(app), auth = A.getAuth(app);
  if (globalThis.__EMULATOR__) {
    F.connectFirestoreEmulator(db, '127.0.0.1', 8080);
    A.connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  }

  async function load() {
    say('불러오는 중이에요.'); $('all').replaceChildren();
    const lists = await Promise.all(POSTS.map(async p =>
      (await F.getDocs(F.query(F.collection(db, 'posts', p.id, 'comments'), F.orderBy('createdAt', 'desc'), F.limit(30))))
        .docs.map(d => ({ p, ref: d.ref, ...d.data() }))));
    const all = lists.flat().sort((a, b) => b.createdAt.toMillis() - a.createdAt.toMillis());
    say(all.length ? '' : '아직 방문자 댓글이 없어요.');
    $('all').replaceChildren(...all.map(row));
  }
  function row(c) {
    const del = el('button', { type: 'button', textContent: '삭제' });
    let sure = false;
    del.onclick = async () => {
      if (!sure) { sure = true; del.textContent = '정말 지울까요? 한 번 더 누르기'; del.className = 'danger'; return; }
      del.disabled = true;
      try {
        const b = F.writeBatch(db);
        b.delete(c.ref);
        b.set(F.doc(db, 'posts', c.p.id), { n: F.increment(-1), last: 'n' }, { merge: true });
        await b.commit(); li.remove();
        if (!$('all').children.length) say('방문자 댓글이 없어요.');
      } catch { del.disabled = false; del.textContent = '못 지웠어요. 다시 누르기'; }
    };
    const li = el('li', {},
      el('div', { className: 'who' }, el('b', { textContent: c.p.제목 }), c.createdAt.toDate().toLocaleString('ko-KR', { dateStyle: 'short', timeStyle: 'short' })),
      el('p', { textContent: c.text }),
      el('div', { className: 'act' }, `추천 ${c.up} · 비추천 ${c.down}`, del));
    li.querySelector('.act').style.alignItems = 'center';
    return li;
  }

  $('login').onsubmit = async e => {
    e.preventDefault(); say('');
    try { await A.signInWithEmailAndPassword(auth, $('email').value.trim(), $('pw').value); $('pw').value = ''; }
    catch { say('로그인하지 못했어요. 이메일과 비밀번호를 확인해 주세요.'); }
  };
  $('out').onclick = () => A.signOut(auth);
  A.onAuthStateChanged(auth, user => {
    $('login').hidden = !!user; $('panel').hidden = !user; say('');
    if (user) load().catch(() => say('댓글을 못 불러왔어요. 새로고침해 주세요.'));
  });
}
start().catch(() => say('Firebase에 연결하지 못했어요. 새로고침해 주세요.'));
