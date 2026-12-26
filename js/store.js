// 댓글과 추천을 저장하고 불러오는 곳.
// config.js 에 Firebase 설정이 있으면 모두가 함께 보고, 없으면 이 기기에만 저장해요.
import { FIREBASE } from './config.js';

const PAGE = 50;
export const isPreview = !FIREBASE;

function localStore() {
  const KEY = 'woongseong-preview';
  let db = { posts: {}, comments: {} };
  try { db = { ...db, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch {}
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(db)); } catch {} };
  const all = id => (db.comments[id] ??= []);
  return {
    async counts() { return structuredClone(db.posts); },
    async count(id) { return { ...db.posts[id] }; },
    async bump(id, key, by) { const p = (db.posts[id] ??= {}); p[key] = (p[key] || 0) + by; save(); },
    async comments(id, after) {
      const from = after ?? 0, items = all(id).slice(from, from + PAGE);
      const last = from + items.length;
      return { items: structuredClone(items), last, more: last < all(id).length };
    },
    async add(id, text, to, who) {
      const c = { id: 'v' + Date.now(), text, to, who, at: Date.now(), up: 0, down: 0 };
      all(id).push(c); await this.bump(id, 'n', 1); return { ...c };
    },
    async voteComment(id, cid, key, by) { const c = all(id).find(x => x.id === cid); if (c) c[key] += by; save(); },
  };
}

const SDK = 'https://www.gstatic.com/firebasejs/13.4.0/';

// 실시간 연결이 없는 가벼운 버전(lite)을 써요. 아이폰 사파리에서 멈추는 일이 적어요.
async function fireStore() {
  const [{ initializeApp }, F] = await Promise.all([
    import(SDK + 'firebase-app.js'), import(SDK + 'firebase-firestore-lite.js')]);
  const db = F.getFirestore(initializeApp(FIREBASE));
  if (globalThis.__EMULATOR__) F.connectFirestoreEmulator(db, '127.0.0.1', 8080);
  const post = id => F.doc(db, 'posts', id);
  const list = id => F.collection(db, 'posts', id, 'comments');
  const bumpData = (key, by) => ({ [key]: F.increment(by), last: key });
  return {
    async counts() {
      const out = {};
      (await F.getDocs(F.query(F.collection(db, 'posts'), F.limit(100)))).forEach(d => { out[d.id] = d.data(); });
      return out;
    },
    async count(id) { return (await F.getDoc(post(id))).data() || {}; },
    async bump(id, key, by) { await F.setDoc(post(id), bumpData(key, by), { merge: true }); },
    async comments(id, after = null) {
      const q = [F.orderBy('createdAt'), ...(after ? [F.startAfter(after)] : []), F.limit(PAGE)];
      const { docs } = await F.getDocs(F.query(list(id), ...q));
      return {
        items: docs.map(d => { const v = d.data(); return { id: d.id, text: v.text, to: v.to, who: v.who, up: v.up, down: v.down, at: v.createdAt.toMillis() }; }),
        last: docs.at(-1) ?? after,
        more: docs.length === PAGE,
      };
    },
    async add(id, text, to, who) {
      const ref = F.doc(list(id));
      const write = extra => {
        const batch = F.writeBatch(db);
        batch.set(ref, { text, to, up: 0, down: 0, createdAt: F.serverTimestamp(), ...extra });
        batch.set(post(id), bumpData('n', 1), { merge: true });
        return batch.commit();
      };
      try { await write({ who }); } catch (e) {
        if (e.code !== 'permission-denied') throw e;
        await write({}); who = undefined;   // 콘솔에 옛 규칙이 있으면 이름표 없이 저장
      }
      return { id: ref.id, text, to, who, up: 0, down: 0, at: Date.now() };
    },
    async voteComment(id, cid, key, by) { await F.updateDoc(F.doc(list(id), cid), { [key]: F.increment(by) }); },
  };
}

export const store = isPreview ? Promise.resolve(localStore()) : fireStore();
store.catch(() => {});
