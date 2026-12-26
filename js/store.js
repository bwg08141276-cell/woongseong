// 댓글과 추천을 저장하고 불러오는 곳.
// config.js 에 Firebase 설정이 있으면 모두가 함께 보고, 없으면 이 기기에만 저장해요.
import { FIREBASE } from './config.js';

const PAGE = 50;

/* 내 댓글만 고칠 수 있게 하는 열쇠.
   비밀값을 100번 섞은 결과(자물쇠)만 댓글에 저장하고, 고칠 때마다 한 단계 앞의 값을 보여 줘요.
   앞의 값은 비밀값을 가진 기기만 알 수 있어서, 저장된 값을 남이 봐도 고칠 수 없어요 */
const EDITS = 100;
const hex = bytes => Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join('');
const newSecret = () => hex(crypto.getRandomValues(new Uint8Array(32)));
async function chain(secret) {
  const out = [secret];
  for (let i = 0; i < EDITS; i++) out.push(hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(out[i]))));
  return out;
}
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
      all(id).push(c); await this.bump(id, 'n', 1); return { ...c, secret: 'preview' };
    },
    async edit(id, cid, text) { const c = all(id).find(x => x.id === cid); if (!c) throw 0; c.text = text; c.edited = true; save(); },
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
        items: docs.map(d => { const v = d.data(); return { id: d.id, text: v.text, to: v.to, who: v.who, edited: v.edited, up: v.up, down: v.down, at: v.createdAt.toMillis() }; }),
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
      let secret = newSecret();
      const key = (await chain(secret)).at(-1);
      // 콘솔에 옛 규칙이 있으면 그 규칙이 받아 주는 만큼만 저장
      const tries = [{ who, key }, { who }, {}];
      for (let i = 0; ; i++) {
        try { await write(tries[i]); ({ who } = tries[i]); if (i) secret = undefined; break; }
        catch (e) { if (e.code !== 'permission-denied' || i === tries.length - 1) throw e; }
      }
      return { id: ref.id, secret, text, to, who, up: 0, down: 0, at: Date.now() };
    },
    async edit(id, cid, text, secret) {
      const ref = F.doc(list(id), cid);
      const keys = await chain(secret);
      const at = keys.indexOf((await F.getDoc(ref)).data()?.key);
      if (at < 1) throw new Error('no key');
      await F.updateDoc(ref, { text, key: keys[at - 1], edited: true });
    },
    async voteComment(id, cid, key, by) { await F.updateDoc(F.doc(list(id), cid), { [key]: F.increment(by) }); },
  };
}

export const store = isPreview ? Promise.resolve(localStore()) : fireStore();
store.catch(() => {});
