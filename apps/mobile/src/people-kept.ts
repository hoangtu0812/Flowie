// What the person wrote in Chat and has not sent (DTD-2336): drafts and the messages that wait, in the phone's safe store, so the system ending the app loses
// none. They belong to one account at one server, come back for that one only, and go when it signs out.
// VI: Những gì người dùng đã viết trong Chat mà chưa gửi (DTD-2336): bản nháp và tin đang chờ, trong kho an toàn của điện thoại, để hệ điều hành tắt app
// VI: cũng không làm mất. Chúng thuộc về một tài khoản ở một máy chủ, chỉ trở lại cho đúng tài khoản đó, và bị xoá khi đăng xuất.
import * as SecureStore from 'expo-secure-store';
import { AppState } from 'react-native';
import { usePeople, type Draft, type Outgoing } from './people.generated';
import { kept, SAFE } from './people-server';

type Written = { owner: string; outgoing: Outgoing[]; drafts: Record<string, Draft | undefined> };
// The store takes about 2 KB a value, so it lies in pieces of at most 1800 bytes. Two places take turns and `KEY` names the whole one, so an app that ends half
// way leaves the last one readable. VI: Kho nhận khoảng 2 KB mỗi giá trị, nên nội dung được chia thành các phần không quá 1800 byte. Hai chỗ thay phiên nhau và
// VI: `KEY` chỉ ra chỗ đang trọn vẹn, nên app tắt giữa chừng thì bản trước vẫn đọc được.
const KEY = 'flowie.people.written';
const PIECE = 600;
let owner: string | undefined;
let slot = 'a';
let timer: ReturnType<typeof setTimeout> | undefined;
// One change of the store at a time, in order. VI: Mỗi lúc chỉ một thay đổi trong kho, theo thứ tự.
let turn: Promise<unknown> = Promise.resolve();
const next = <T>(work: () => Promise<T>) => {
   const one = turn.then(work);
   turn = one.catch(() => {});
   return one;
};

const headOf = async () => /^([ab]) (\d+)$/.exec((await SecureStore.getItemAsync(KEY, SAFE).catch(() => null)) ?? '');
async function load(): Promise<Written | undefined> {
   const head = await headOf();
   if (!head) return;
   slot = head[1]!;
   const pieces = await Promise.all(Array.from({ length: Number(head[2]) }, (_, at) => SecureStore.getItemAsync(`${KEY}.${slot}${at}`, SAFE)));
   return JSON.parse(pieces.join('')) as Written;
}
// From the last piece to the first, so what is left when the app ends half way is still found the next time. VI: Từ phần cuối tới phần đầu, để app tắt giữa chừng thì lần sau vẫn tìm thấy phần còn lại.
async function drop(from: string) {
   let count = 0;
   while ((await SecureStore.getItemAsync(`${KEY}.${from}${count}`, SAFE).catch(() => null)) !== null) count++;
   while (count--) await SecureStore.deleteItemAsync(`${KEY}.${from}${count}`, SAFE);
}
async function write(words: string) {
   const before = await headOf();
   const to = slot === 'a' ? 'b' : 'a';
   const count = Math.ceil(words.length / PIECE);
   for (let at = 0; at < count; at++) await SecureStore.setItemAsync(`${KEY}.${to}${at}`, words.slice(at * PIECE, (at + 1) * PIECE), SAFE);
   await SecureStore.setItemAsync(KEY, `${to} ${count}`, SAFE);
   slot = to;
   if (before) await drop(before[1]!);
}

// A file still on its way is left out: it has to be chosen again. One that is there keeps its name only, since its picture was a copy of this run.
// VI: Tệp còn đang tải lên thì bỏ ra: phải chọn lại. Tệp đã lên chỉ giữ tên, vì hình của nó là bản sao của lần chạy này.
function save() {
   clearTimeout(timer);
   timer = undefined;
   if (!owner) return;
   const { outgoing, drafts } = usePeople.getState();
   const left = Object.entries(drafts).flatMap(([id, draft]) => {
      const files = draft?.files.flatMap(({ key, file: { name, type, size }, done }) => (done ? [{ key, file: { name, type, size }, done }] : [])) ?? [];
      return draft && (draft.text.trim() || files.length || draft.replyTo) ? [[id, { ...draft, files }]] : [];
   });
   // Half an emoji at the end of a piece would be lost in the store, so each half is written as its number, which JSON reads back. VI: Nửa emoji ở cuối một phần sẽ bị mất trong kho, nên mỗi nửa được ghi bằng số, và JSON đọc lại được.
   const words = JSON.stringify({ owner, outgoing, drafts: Object.fromEntries(left) }).replace(/[\ud800-\udfff]/g, (half) => `\\u${half.charCodeAt(0).toString(16)}`);
   void next(() => write(words)).catch(() => {});
}

let opening: Promise<void> | undefined;
kept.open = (who) => {
   if (owner === who) return opening ?? Promise.resolve();
   // Somebody else's, still here from before. VI: Của người khác, còn lại từ trước.
   if (owner) usePeople.setState({ outgoing: [], drafts: {} });
   owner = undefined;
   return (opening = next(load)
      .catch(() => undefined)
      .then((there) => {
         owner = who;
         if (there?.owner !== who) return save();
         const sent = new Set(usePeople.getState().outgoing.map(({ clientKey }) => clientKey));
         usePeople.setState((now) => ({ outgoing: [...there.outgoing.filter(({ clientKey }) => !sent.has(clientKey)), ...now.outgoing], drafts: { ...there.drafts, ...now.drafts } }));
      }));
};
kept.clear = async () => {
   owner = undefined;
   clearTimeout(timer);
   timer = undefined;
   await next(async () => {
      await SecureStore.deleteItemAsync(KEY, SAFE);
      await drop('a');
      await drop('b');
   });
};

let last = usePeople.getState();
usePeople.subscribe(() => {
   const now = usePeople.getState();
   const same = now.outgoing === last.outgoing && now.drafts === last.drafts;
   last = now;
   if (owner && !same) timer ??= setTimeout(save, 500);
});
AppState.addEventListener('change', (now) => now !== 'active' && timer && save());
