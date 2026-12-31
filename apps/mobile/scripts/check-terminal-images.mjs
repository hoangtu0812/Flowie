// Checks src/images.ts for a terminal with a stand-in for the computer: the paths go in as the images were picked, also after one
// failed or the connection dropped, each only once, and a removed image goes nowhere.
// VI: Kiểm tra src/images.ts cho terminal với bản giả của máy tính: đường dẫn vào đúng thứ tự đã chọn, kể cả sau khi một ảnh lỗi hoặc
// VI: rớt kết nối, mỗi ảnh chỉ một lần, và ảnh đã bỏ thì không đi đâu.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

// The app's store and the phone's own parts are not here; this is what images.ts uses of them. VI: Store của app và các phần của điện thoại không có ở đây; đây là những gì images.ts dùng.
const state = { drafts: {}, status: { pc: 'online' } };
const computer = { inTerminal: [], answered: new Set(), fails: () => undefined };
globalThis.standIn = {
   getState: () => state,
   changeDraft(host, chat, change) {
      const key = `${host}:${chat}`;
      const now = state.drafts[key] ?? { text: '', images: [] };
      state.drafts[key] = { ...now, ...change(now) };
   },
   toast: () => {},
   call: async (_, method, ptyId, upload, part, last) => {
      assert.equal(method, 'pty.attach');
      assert.equal(last, false, 'only the last part puts the path in, so it must carry an id');
      const problem = computer.fails(part[0], 'part');
      if (problem) throw new Error(problem);
      return null;
   },
   callOnce: async (_, once, method, ptyId, upload, part) => {
      const problem = computer.fails(part[0], 'last');
      if (problem === 'refused') throw new Error(problem);
      if (!computer.answered.has(once)) computer.inTerminal.push(part[0]);
      computer.answered.add(once);
      if (problem) throw new Error(problem);
      return null;
   },
   picked: [],
   leaving: Promise.resolve(),
   opened: 0,
   // An image is its letter, many times: two parts. VI: Ảnh là chữ cái của nó, lặp nhiều lần: hai phần.
   manipulate: (uri) => ({ renderAsync: async () => ({ saveAsync: async () => ({ base64: uri === 'bad' ? '' : uri.repeat(100_000) }), release() {} }), release() {} }),
};
const STAND_INS = {
   './store': 'export const { getState, changeDraft, toast, call, callOnce } = globalThis.standIn;',
   './overlay': 'export const panelsGone = () => globalThis.standIn.leaving;',
   './words': 'export const t = (words) => words;',
   'expo-image-manipulator': "export const ImageManipulator = globalThis.standIn; export const SaveFormat = { JPEG: 'jpeg' };",
   'expo-image-picker': 'export const launchImageLibraryAsync = async () => (globalThis.standIn.opened++, { assets: globalThis.standIn.picked.map((uri) => ({ uri })) });',
   './question': 'export const question = () => {};',
   'react-native': 'export const Linking = {};',
};
registerHooks({
   resolve: (name, context, next) => (STAND_INS[name] ? { url: `data:text/javascript,${encodeURIComponent(STAND_INS[name])}`, shortCircuit: true } : next(name, context)),
});
const { addImages, retry, retryLost, upload } = await import('../src/images.ts');

const images = () => state.drafts['pc:pty'].images;
const settled = async () => {
   for (let turn = 0; turn < 50; turn++) await new Promise(setImmediate);
};
async function pick(...uris) {
   standIn.picked = uris;
   await addImages('pc', 'pty', 'library', true);
   await settled();
}
// Another computer each time: two picks in one millisecond carry the same ids. VI: Mỗi lần là một máy tính khác: hai lần chọn trong cùng một mili giây mang id giống nhau.
function again() {
   Object.assign(computer, { inTerminal: [], answered: new Set(), fails: () => undefined });
   delete state.drafts['pc:pty'];
}

await pick('a', 'b', 'c');
assert.deepEqual([computer.inTerminal.join(''), images()], ['abc', []]);

// One that fails holds back those after it, and a retry of any sends all, in order. VI: Ảnh lỗi giữ các ảnh sau nó lại, và thử lại ảnh nào cũng gửi tất cả, đúng thứ tự.
again();
computer.fails = (image, at) => image === 'b' && at === 'last' && 'refused';
await pick('a', 'b', 'c');
assert.deepEqual([computer.inTerminal.join(''), images().map(({ uri, state: now, problem }) => [uri, now, problem])], ['a', [['b', 'failed', 'refused'], ['c', 'failed', 'refused']]]);
computer.fails = () => undefined;
retry('pc', 'pty', images()[1]);
await settled();
assert.deepEqual([computer.inTerminal.join(''), images()], ['abc', []]);

// The answer to the last part got lost: the path is in, and does not go in again. VI: Mất câu trả lời của phần cuối: đường dẫn đã vào, và không vào lần nữa.
again();
computer.fails = (image, at) => image === 'a' && at === 'last' && ((state.status.pc = 'offline'), 'dropped');
await pick('a', 'b');
assert.ok(images().every(({ lost }) => lost));
[computer.fails, state.status.pc] = [() => undefined, 'online'];
retryLost('pc', 'pty');
await settled();
assert.deepEqual([computer.inTerminal.join(''), images()], ['ab', []]);

// An image waiting while the one before it is sent again still goes after it. VI: Ảnh đang chờ trong lúc ảnh trước nó được gửi lại vẫn đi sau ảnh đó.
again();
standIn.changeDraft('pc', 'pty', () => ({ images: ['a', 'b'].map((uri) => ({ id: uri, uri, name: uri, state: 'failed', lost: true, terminal: true })) }));
const [a, b] = images();
for (const image of [b, a]) upload('pc', 'pty', image);
await settled();
assert.deepEqual([computer.inTerminal.join(''), images()], ['ab', []]);

// Removed on its way, it stops; one that cannot be read stops no other. VI: Bị bỏ giữa đường thì nó dừng; ảnh không đọc được không chặn ảnh khác.
again();
computer.fails = (image) => void (image === 'a' && standIn.changeDraft('pc', 'pty', (now) => ({ images: now.images.filter(({ uri }) => uri !== 'a') })));
await pick('a', 'bad', 'c');
assert.deepEqual([computer.inTerminal.join(''), images().map(({ uri, unreadable }) => [uri, unreadable])], ['c', [['bad', true]]]);

// The library opens once the panel it was chosen in is gone; opened over it, iOS takes both away and the app hangs (DTD-2331).
// VI: Thư viện chỉ mở khi bảng đã chọn nó đi hẳn; mở đè lên bảng thì iOS đóng cả hai và app bị đơ (DTD-2331).
again();
let left;
Object.assign(standIn, { leaving: new Promise((done) => (left = done)), opened: 0 });
const picking = pick('a');
await settled();
assert.equal(standIn.opened, 0);
left();
await picking;
assert.deepEqual([standIn.opened, computer.inTerminal.join('')], [1, 'a']);
console.log('ok check-terminal-images');
