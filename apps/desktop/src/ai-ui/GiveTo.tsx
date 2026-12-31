// A colleague's message put in the box of an agent's chat (DTD-2422): which chat, and what is taken from the message. Nothing is sent from here.
// VI: Tin của đồng nghiệp được đặt vào ô soạn của một chat agent (DTD-2422): chat nào, và lấy những gì từ tin. Ở đây không gửi gì cả.
import { Plus } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { clock, quoteOf, type Message } from '../ai/people-text';
import { DESK, type Tab } from '../ai/types';
import { usePmChats } from './flows';
import { briefOf, readWords, useGiven, whyNot } from './people';
import { isWords } from './PeopleMessage';
import { placeName } from './share';
import { addToBox, newChatTab, placeOf, preferredAgent, selectWorktree, useApp, useSay } from './store';
import { TabIcon, tabTitle } from './Tile';
import { MenuItem, menuKeys, MenuLabel } from './ui';
import { showTab } from './workers';

async function give(message: Message, brief: string, tab?: Tab) {
   // The words of small text files go along; of anything else only the name. VI: Chữ của tệp chữ nhỏ đi cùng; thứ khác thì chỉ có tên.
   const files = await Promise.all(message.attachments.map(async (file) => (isWords(file) ? `${file.filename}:\n${await readWords(file.id)}` : `[${file.filename}]`)));
   const place = placeOf(useApp.getState());
   if (!tab) selectWorktree(place);
   const to = tab ?? newChatTab(place, { agent: preferredAgent() });
   useGiven.setState({ [to.chatId!]: { who: message.author.name, at: clock(message.createdAt), content: [message.content, ...files].filter(Boolean).join('\n\n'), brief } });
   if (tab) showTab(tab);
   // Adds no words: it brings the keys to the box. VI: Không thêm chữ nào: chỉ đưa bàn phím tới ô soạn.
   requestAnimationFrame(() => addToBox(to.chatId!, ''));
}

export function GiveTo({ message, close }: { message: Message; close: () => void }) {
   const say = useSay();
   const tabs = useApp((state) => state.tabsByWorktree);
   const place = useApp(placeOf);
   const ofPm = usePmChats();
   const list = useRef<HTMLDivElement>(null);
   useEffect(() => list.current?.querySelector<HTMLElement>('[role=menuitem]')?.focus({ preventScroll: true }), []);
   // Those of the project in front come first; a PM and its bots are left out, as what they are told is only for the person to say in the room.
   // VI: Chat của dự án đang ở trước đứng đầu; bỏ PM và bot của nó, vì lời nói với chúng chỉ do người dùng tự viết trong phòng.
   const chats = Object.values(tabs).flat().filter(({ chatId }) => chatId && !ofPm.has(chatId)).sort((one, other) => Number(other.worktreeId === place) - Number(one.worktreeId === place));
   const brief = briefOf(quoteOf(message), say);
   const pick = (tab?: Tab) => () => (close(), void give(message, brief, tab).catch(whyNot));
   const row = (name: string, where: string) => <span className="min-w-0 flex-1"><span className="block truncate">{name}</span><small className="block truncate text-xs text-muted-foreground">{where}</small></span>;
   const home = say({ vi: 'Thư mục nhà', en: 'Home folder' });
   return (
      <div ref={list} role="menu" data-give onKeyDown={menuKeys(list)}>
         <MenuLabel>{say({ vi: 'Đưa tin này vào ô soạn của', en: 'Put this message in the box of' })}</MenuLabel>
         <div className="max-h-64 overflow-auto">
            {chats.map((tab) => <MenuItem key={tab.id} role="menuitem" onClick={pick(tab)}><TabIcon tab={tab} />{row(tabTitle(tab), placeName(tab.worktreeId) || home)}</MenuItem>)}
         </div>
         {!!chats.length && <div className="m-1 h-px bg-border" />}
         <MenuItem role="menuitem" onClick={pick()}><Plus />{row(say({ vi: 'Chat agent mới', en: 'New agent chat' }), place === DESK ? home : placeName(place))}</MenuItem>
         <MenuLabel>{say({ vi: 'Chưa gửi gì. Bạn đọc lại rồi tự bấm gửi.', en: 'Nothing is sent. You read it, then press send.' })}</MenuLabel>
      </div>
   );
}
