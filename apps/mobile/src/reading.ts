// What a page reads from the computer again and again, only while someone looks at it: not under another page, in the background or offline. The
// next read begins `pace` after the last one ended, so a slow computer is never asked twice at once. The answer is kept for the time the app
// runs, to show at once when the page opens again; `pace` gives nothing for what no longer changes, which is then read once.
// VI: Thứ một trang đọc đi đọc lại từ máy tính, chỉ trong lúc có người xem: không đọc khi trang nằm dưới trang khác, app ở nền hay mất kết nối.
// VI: Lần đọc sau bắt đầu sau lần trước xong một khoảng `pace`, nên máy tính chậm không bao giờ bị hỏi hai lần cùng lúc. Câu trả lời được giữ
// VI: trong lúc app còn chạy, để hiện ngay khi mở lại trang; `pace` không trả gì cho thứ không còn đổi, và thứ đó chỉ được đọc một lần.
import { useContext, useEffect, useRef, useState } from 'react';
import { Covered, useFront } from './motion';
import { useStore } from './store';

const held = new Map<string, { at: number; asked: string; value: unknown }>();
const MOST_HELD = 40;
const AFTER_A_PROBLEM = 15_000;
export const heldValue = <T>(key: string) => held.get(key)?.value as T | undefined;

// `asked` is a part of the question that keeps what is shown until its answer is there, such as how many are wanted.
// VI: `asked` là phần của câu hỏi mà khi đổi vẫn giữ những gì đang hiện tới khi có câu trả lời, như số lượng cần lấy.
export function useReading<T>(hostId: string, key: string, read: () => Promise<T>, pace: (value: T) => number | undefined, { off = false, asked = '' } = {}) {
   const online = useStore((state) => state.status[hostId] === 'online');
   const covered = useContext(Covered);
   const on = useFront() && online && !covered && !off;
   const [now, setNow] = useState<{ key: string; problem?: unknown }>();
   const [turn, setTurn] = useState(0);
   const told = useRef<() => void>(undefined);
   const made = useRef({ read, pace });
   made.current = { read, pace };
   useEffect(() => {
      if (!on) return;
      let gone = false;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const later = (wait?: number) => {
         if (wait !== undefined && !gone) timer = setTimeout(go, wait);
      };
      const go = async () => {
         let problem: unknown;
         try {
            const value = await made.current.read();
            held.delete(key);
            held.set(key, { at: Date.now(), asked, value });
            if (held.size > MOST_HELD) held.delete(held.keys().next().value!);
         } catch (cause) {
            problem = cause;
         }
         if (gone) return;
         setNow({ key, problem });
         told.current?.();
         told.current = undefined;
         later(problem ? AFTER_A_PROBLEM : made.current.pace(held.get(key)!.value as T));
      };
      const last = held.get(key);
      if (!last || last.asked !== asked || told.current) void go();
      else {
         const wait = made.current.pace(last.value as T);
         later(wait && Math.max(0, last.at + wait - Date.now()));
      }
      return () => {
         gone = true;
         clearTimeout(timer);
      };
   }, [key, asked, on, turn]);
   const last = held.get(key);
   return {
      value: last?.value as T | undefined,
      at: last?.at,
      waits: !!last && last.asked !== asked,
      problem: now?.key === key ? now.problem : undefined,
      again: () =>
         new Promise<void>((done) => {
            told.current = done;
            setTurn((turn) => turn + 1);
         }),
   };
}
