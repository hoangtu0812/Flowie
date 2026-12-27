// The tiles of a desk as rows, each with the newest line of what is in it: what a chat said last, the last line of a terminal, what Git
// lists, where a file is, the address of a page. A chat that gives work to others has them under it.
// VI: Các ô của một bàn thành từng dòng, mỗi dòng kèm nội dung mới nhất: câu cuối của chat, dòng cuối của terminal, những gì Git liệt kê, nơi
// VI: chứa file, địa chỉ của trang web. Chat giao việc cho chat khác thì có chúng ở bên dưới.
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { AppState, View } from 'react-native';
import { growFrom } from './motion';
import { groupOf, problemText, type Row } from './places';
import type { PhoneChanges } from './protocol';
import { call, listen, show, useStore, watch } from './store';
import { TabRow } from './tab-row';
import { many, t } from './words';

const EVERY = 30_000;

type Shown = { hostId: string; row: Row; live: boolean; front?: boolean; here?: string; working?: boolean };

// What Git lists, asked again now and then while the list is looked at. VI: Những gì Git liệt kê, thỉnh thoảng hỏi lại trong lúc danh sách đang được xem.
function useGit(hostId: string, tree: string | undefined, live: boolean) {
   const online = useStore((state) => state.status[hostId] === 'online');
   const [say, setSay] = useState('');
   useEffect(() => {
      if (!live || !online || !tree) return;
      let mine = true;
      const ask = () =>
         call<PhoneChanges>(hostId, 'mobile.changes', tree).then(
            ({ staged, unstaged }) => {
               if (!mine) return;
               const files = [...new Map([...staged, ...unstaged].map((file) => [file.path, file])).values()];
               const sum = (pick: 'added' | 'removed') => files.reduce((all, file) => all + file[pick], 0);
               const [added, removed] = [sum('added'), sum('removed')];
               setSay(files.length ? t('{0} changed', many(files.length, 'file')) + (added || removed ? `, +${added} −${removed}` : '') : t('No changes'));
            },
            (cause) => mine && setSay(problemText(cause))
         );
      void ask();
      const timer = setInterval(() => AppState.currentState === 'active' && void ask(), EVERY);
      return () => {
         mine = false;
         clearInterval(timer);
      };
   }, [live, online, hostId, tree]);
   return say;
}

// The last line of each terminal, kept because the computer sends it again only once it changes. VI: Dòng cuối của từng terminal, được giữ lại vì máy tính chỉ gửi lại khi nó đổi.
const tails = new Map<string, string>();
function useTail(hostId: string, ptyId: string | undefined, live: boolean) {
   const asked = useStore((state) => live && !!state.homes[hostId]?.desks) && !!ptyId;
   const [line, setLine] = useState(tails.get(ptyId ?? '') ?? '');
   useEffect(() => {
      if (!asked) return;
      const end = listen(hostId, (channel, values) => {
         if (channel !== 'mobile:tail' || values[0] !== ptyId || !Array.isArray(values[1])) return;
         const last = (values[1] as string[]).findLast((one) => /[\p{L}\p{N}]/u.test(one))?.trim() ?? '';
         tails.set(ptyId, last);
         setLine(last);
      });
      const stop = watch(hostId, 'tail', ptyId);
      return () => {
         stop();
         end();
      };
   }, [asked, hostId, ptyId]);
   return line;
}

export function DeskRow({ hostId, row, live, front, here, working }: Shown) {
   const box = useRef<ComponentRef<typeof View>>(null);
   const git = useGit(hostId, row.kind === 'git' ? row.tree : undefined, live);
   const tail = useTail(hostId, row.kind === 'terminal' ? row.tab?.ptyId : undefined, live);
   const path = row.tab?.path ?? '';
   const say =
      row.kind === 'git' ? git
      : row.kind === 'terminal' ? tail
      : row.kind === 'file' ? path.split('/').slice(0, -1).join('/')
      : row.kind === 'browser' ? path.replace(/^https?:\/\//, '').replace(/\/$/, '')
      : row.kind === 'diff' ? path
      : row.kind === 'chat' ? undefined
      : t('Shown on the computer only');
   const open = () => {
      if (!box.current) return show(row.route);
      box.current.measureInWindow((x, y, width, height) => {
         growFrom({ x, y, width, height });
         show(row.route);
      });
   };
   return (
      <View>
         <View ref={box} collapsable={false}>
            <TabRow hostId={hostId} row={row} say={say} front={front} here={here === row.key} onPress={open} />
         </View>
         {row.crew.filter((worker) => !working || groupOf(worker.state) === 'working').map((worker) => (
            <TabRow key={worker.key} hostId={hostId} row={worker} small here={here === worker.key} onPress={() => show(worker.route)} />
         ))}
      </View>
   );
}
