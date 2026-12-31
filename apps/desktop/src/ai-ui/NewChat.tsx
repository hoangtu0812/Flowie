// "New chat in which project?" (DTD-2401): the + of the top bar and the Dock, and Ctrl N. One press goes to that project and opens the
// person's agent on its main branch; the chat's own box then offers a branch of its own.
// VI: "Chat mới ở dự án nào?" (DTD-2401): nút + của thanh trên và Dock, và Ctrl N. Bấm một cái là tới dự án đó và mở agent quen dùng ở nhánh
// VI: chính; ô nhập của chat khi đó cho chọn nhánh riêng.
import { FolderGit2, LayoutGrid, Plus } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { DESK } from '../ai/types';
import { projectsOf } from './project-desks';
import { detectAgents, openAgent, placeOf, preferredAgent, selectWorktree, showProblem, useApp, useSay } from './store';
import { hotkey } from './keys';
import { IconButton, menuKeys, MenuItem, MenuLabel, Popover } from './ui';

export const askNewChat = () => useApp.setState(({ newChat }) => ({ newChat: !newChat, palette: false }));

// A chat with the usual agent in that folder; with no agent on this computer, what can be opened there instead.
// VI: Một chat với agent quen dùng ở thư mục đó; máy chưa có agent nào thì hiện những gì mở được ở đấy.
export async function chatIn(worktreeId: string) {
   selectWorktree(worktreeId);
   // Right after the app opens it is not known yet which agents there are. VI: Ngay sau khi mở app thì chưa biết máy có những agent nào.
   if (!useApp.getState().agents.length) await detectAgents();
   const agent = preferredAgent();
   if (agent) void openAgent(worktreeId, { agent }).catch(showProblem);
   else useApp.setState({ palette: 'block' });
}

// `more` opens what is not a chat where the Dock has its own menu for it. VI: `more` mở thứ không phải chat, ở Dock vốn có menu riêng cho việc đó.
export function NewChatButton({ className, open, more }: { className?: string; open?: string; more?: () => void }) {
   const say = useSay();
   const asked = useApp((state) => !!state.newChat);
   const anchor = useRef<HTMLSpanElement>(null);
   const list = useRef<HTMLDivElement>(null);
   const projects = useApp((state) => projectsOf(state.listings));
   const here = useApp(placeOf);
   const close = useRef(() => useApp.setState({ newChat: false })).current;
   // The project in sight is under the keys at once, so Enter opens it. VI: Dự án đang xem nhận bàn phím ngay, nên Enter là mở.
   useEffect(() => {
      if (asked) list.current?.querySelector<HTMLElement>('[data-current] button, [role=menuitem]')?.focus();
   }, [asked]);
   const pick = (act: () => void) => () => {
      close();
      act();
   };
   const label = say({ vi: `Chat mới (${hotkey('Ctrl N')})`, en: `New chat (${hotkey('Ctrl N')})` });
   const one = (id: string, name: string, icon: React.ReactNode) => (
      <div key={id} data-new-chat-in={id} data-current={id === here || undefined}>
         <MenuItem role="menuitem" onClick={pick(() => chatIn(id))} hint={id === here ? 'Enter' : undefined}>
            {icon}
            <span className="min-w-0 truncate">{name}</span>
         </MenuItem>
      </div>
   );
   return (
      <span ref={anchor} data-new-chat className="relative inline-flex shrink-0" onKeyDown={menuKeys(list)}>
         <IconButton label={label} expanded={asked} active={asked} onClick={askNewChat} className={className}><Plus /></IconButton>
         <Popover open={asked} onClose={close} anchor={anchor} className={`${open ?? 'top-9 left-0'} w-[344px] rounded-[13px]!`}>
            <div ref={list} role="menu" aria-label={say({ vi: 'Chat mới ở dự án nào?', en: 'New chat in which project?' })} data-new-chat-menu>
               <MenuLabel>{say({ vi: 'Chat mới ở dự án nào?', en: 'New chat in which project?' })}</MenuLabel>
               {projects.map(({ id, name }) => one(id, name, <FolderGit2 />))}
               {one(DESK, say({ vi: 'Bàn chung, không thuộc dự án', en: 'Shared desk, in no project' }), <LayoutGrid />)}
               <hr className="my-1 border-border" />
               <MenuItem role="menuitem" onClick={pick(more ?? (() => useApp.setState({ palette: 'block' })))}><Plus />{say({ vi: 'Mở thứ khác…', en: 'Open something else…' })}</MenuItem>
            </div>
         </Popover>
      </span>
   );
}
