// Settings › Bots (DTD-1797), after Orca's page: bots on or off, asking before a bot's agent changes, whether messages
// wait for a working bot, deleting finished bot workspaces, the bots here, the notes they share, and the connectors to
// come. VI: Settings › Bot (DTD-1797), theo trang của Orca: bật tắt bot, hỏi trước khi đổi agent của bot, tin có chờ bot
// VI: đang làm không, xóa workspace bot đã xong, các bot trên máy, ghi chú chúng dùng chung, và các kết nối sắp có.
import { BookOpen, ChevronRight, Eye, Pencil, Plug, Trash2, TriangleAlert, UserRound } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { SharedNote } from '../ai/shared-notes';
import { api } from './api';
import { botsSettings, refreshBots, setBotsSettings, showBot, useBots } from './bot-store';
import { BotTile } from './BotTile';
import { CARD, Heading, Row, ROW, Switch, type Words } from './settings-ui';
import { AGENT_NAMES, showProblem, useApp, useSay } from './store';
import { Button, cn, IconButton } from './ui';

export const BOTS_TEXT = {
   enable: { vi: 'Bật bot', en: 'Enable bots' },
   enableAbout: { vi: 'Tắt thì ẩn bot và dừng lịch của chúng; file, trí nhớ và chat vẫn giữ.', en: 'Off hides the bots and stops their schedules; their files, memory and chats are kept.' },
   ask: { vi: 'Hỏi trước khi đổi agent của bot', en: 'Ask before switching a bot’s agent' },
   askAbout: { vi: 'Đổi agent trong Home Chat cũng đổi agent của bot.', en: 'Switching the agent in Home Chat also switches the bot’s agent.' },
   queue: { vi: 'Xếp hàng tin gửi khi bot đang làm', en: 'Queue messages while a bot works' },
   queueAbout: {
      vi: 'Bật: tin chờ tới khi bot xong. Tắt: bot đọc tin ở bước kế tiếp (Claude Code và Codex; với Antigravity tin vẫn chờ).',
      en: 'On: a message waits until the bot is done. Off: the bot reads it at its next step (Claude Code and Codex; with Antigravity it still waits).',
   },
   cleanup: { vi: 'Tự dọn', en: 'Automatic cleanup' },
   deleteFinished: { vi: 'Xóa workspace bot đã xong', en: 'Delete finished bot workspaces' },
   deleteFinishedAbout: {
      vi: 'Xóa worktree tạo cho worker của bot sau khi việc được merge, hoặc sau 7 ngày không dùng nếu chưa có commit. Giữ lại khi còn thay đổi chưa commit hay nhánh chưa merge.',
      en: 'Deletes worktrees made for a bot’s workers once their work is merged, or after 7 unused days when nothing was committed. Uncommitted changes and unmerged branches are kept.',
   },
   here: { vi: 'Bot trên máy này', en: 'Bots on this computer' },
   hereAbout: { vi: 'Bấm một bot để mở cài đặt riêng của nó.', en: 'Click a bot to open its own settings.' },
   noBots: { vi: 'Chưa có bot nào. Tạo bot bằng nút + cạnh Bots ở sidebar.', en: 'No bots yet. Make one with + beside Bots in the sidebar.' },
   on: { vi: 'Đang bật', en: 'On' },
   off: { vi: 'Đã tắt', en: 'Off' },
   notes: { vi: 'Ghi chú dùng chung', en: 'Shared notes' },
   notesAbout: { vi: 'Mọi bot trên máy này đọc được. Dòng giống mật khẩu hay khóa được che đi.', en: 'Every bot on this computer reads these. Lines that look like a password or key are hidden.' },
   owner: { vi: 'Bạn thích gì', en: 'What you like' },
   ownerAbout: { vi: 'owner.md · chỉ bạn viết, bot chỉ đọc.', en: 'owner.md · only you write it; bots only read it.' },
   edit: { vi: 'Mở để sửa', en: 'Open to edit' },
   lesson: { vi: 'Bài học', en: 'Lesson' },
   error: { vi: 'Lỗi đã gặp', en: 'Error met' },
   view: { vi: 'Xem', en: 'View' },
   delete: { vi: 'Xóa', en: 'Delete' },
   connect: { vi: 'Kết nối', en: 'Connectors' },
   connectAbout: { vi: 'Nơi người khác nhắn được cho bot. Hiện chưa kết nối được.', en: 'Where others can reach a bot. None can be connected yet.' },
   soon: { vi: 'Sắp có', en: 'Coming soon' },
} satisfies Record<string, Words>;
const T = BOTS_TEXT;

const CONNECTORS = ['Slack', 'Discord', 'Telegram', 'Feishu / Lark', 'Google', 'Linear', 'GitHub'];

export function BotsSettingsPage() {
   const say = useSay();
   const bots = useBots((state) => state.all);
   // Drawn again when the settings change. VI: Vẽ lại khi cài đặt đổi.
   useApp((state) => state.settings?.bots);
   const settings = botsSettings();
   const change = (value: Parameters<typeof setBotsSettings>[0]) => void setBotsSettings(value).catch(showProblem);
   useEffect(refreshBots, []);
   return (
      <>
         <div className={CARD}>
            <Row title={say(T.enable)} about={say(T.enableAbout)}>
               <Switch on={settings.enabled} label={say(T.enable)} onChange={(enabled) => change({ enabled })} />
            </Row>
            <Row title={say(T.ask)} about={say(T.askAbout)}>
               <Switch on={settings.askAgent} label={say(T.ask)} disabled={!settings.enabled} onChange={(askAgent) => change({ askAgent })} />
            </Row>
            <Row title={say(T.queue)} about={say(T.queueAbout)}>
               <Switch on={settings.queue} label={say(T.queue)} disabled={!settings.enabled} onChange={(queue) => change({ queue })} />
            </Row>
         </div>
         <Heading title={say(T.cleanup)} />
         <div className={CARD}>
            <Row title={say(T.deleteFinished)} about={say(T.deleteFinishedAbout)}>
               <Switch on={settings.cleanup} label={say(T.deleteFinished)} onChange={(cleanup) => change({ cleanup })} />
            </Row>
         </div>
         <Heading title={say(T.here)} about={say(bots.length ? T.hereAbout : T.noBots)} />
         {bots.length > 0 && (
            <div className={CARD} data-setting-rows>
               {bots.map((bot) => (
                  <button
                     key={bot.id}
                     type="button"
                     data-bot-entry={bot.name}
                     disabled={!settings.enabled}
                     onClick={() => {
                        showBot(bot.id);
                        useApp.setState({ botHomeOpen: true, botSettings: true });
                     }}
                     className={cn(ROW, 'w-full text-left hover:bg-foreground/4 disabled:opacity-50')}
                  >
                     <BotTile name={bot.name} picture={bot.picture} url={bot.pictureUrl} size="size-7" />
                     <span className="min-w-0 flex-1">
                        <b>{bot.name}</b>
                        <span className="block text-[12.5px] text-muted-foreground">
                           {AGENT_NAMES[bot.agent]} · {say(bot.active === false ? T.off : T.on)}
                        </span>
                     </span>
                     <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
                  </button>
               ))}
            </div>
         )}
         <Notes />
         <Heading title={say(T.connect)} about={say(T.connectAbout)} />
         <div className={CARD} data-setting-rows>
            {CONNECTORS.map((name) => (
               <div key={name} className={ROW}>
                  <Plug className="size-4 shrink-0 text-muted-foreground" />
                  <b className="flex-1">{name}</b>
                  <span className="rounded-full bg-foreground/8 px-2 py-0.5 text-2xs text-muted-foreground">{say(T.soon)}</span>
               </div>
            ))}
         </div>
      </>
   );
}

function Notes() {
   const say = useSay();
   const lang = useApp((state) => state.lang);
   const [notes, setNotes] = useState<SharedNote[]>([]);
   const [open, setOpen] = useState<{ topic: string; text: string }>();
   const load = () => void api.notes.list().then(setNotes, showProblem);
   useEffect(load, []);
   const remove = ({ topic, title }: SharedNote) => {
      if (!confirm(say({ vi: `Xóa ghi chú "${title}"? Không khôi phục được.`, en: `Delete the note "${title}"? It cannot be brought back.` }))) return;
      void api.notes.remove(topic).then(load, showProblem);
   };
   return (
      <>
         <Heading title={say(T.notes)} about={say(T.notesAbout)} />
         <div className={CARD}>
            <Row icon={<UserRound className="size-4 shrink-0 text-muted-foreground" />} title={say(T.owner)} about={say(T.ownerAbout)}>
               <Button className="h-7" onClick={() => void api.notes.openOwner().catch(showProblem)}>
                  <Pencil className="size-3.5" />
                  {say(T.edit)}
               </Button>
            </Row>
            {notes.map((note) => {
               const lesson = note.topic.startsWith('lessons/');
               const Icon = lesson ? BookOpen : TriangleAlert;
               const day = note.day && new Date(`${note.day}T00:00`).toLocaleDateString(lang === 'vi' ? 'vi-VN' : 'en-GB', { day: 'numeric', month: 'numeric' });
               return (
                  <div key={note.topic} data-note={note.topic} data-setting-rows>
                     <Row
                        icon={<Icon className="size-4 shrink-0 text-muted-foreground" />}
                        title={note.title}
                        about={[say(lesson ? T.lesson : T.error), [note.by, day].filter(Boolean).join(' ')].filter(Boolean).join(' · ')}
                     >
                        <IconButton
                           label={say(T.view)}
                           onClick={() =>
                              open?.topic === note.topic
                                 ? setOpen(undefined)
                                 : void api.notes.read(note.topic).then((text) => setOpen({ topic: note.topic, text }), showProblem)
                           }
                        >
                           <Eye />
                        </IconButton>
                        <IconButton label={say(T.delete)} onClick={() => remove(note)}>
                           <Trash2 />
                        </IconButton>
                     </Row>
                     {open?.topic === note.topic && (
                        <pre className="m-0 max-h-80 overflow-auto border-t border-border px-3.5 py-3 font-mono text-[12.5px] whitespace-pre-wrap select-text">{open.text}</pre>
                     )}
                  </div>
               );
            })}
         </div>
      </>
   );
}
