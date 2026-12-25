// What the sidebar, the New group chat dialog and the room's page share (DTD-1874).
// VI: Những phần sidebar, hộp thoại Group chat mới và trang của phòng dùng chung (DTD-1874).
import { Check } from 'lucide-react';
import type { BotView, RoomAnswers, RoomView } from '../ai/bot-types';
import { useBots } from './bot-store';
import { BotTile } from './BotTile';
import { useSay } from './store';
import { cn } from './ui';

export type TalkView = RoomView['talks'][number];

export const membersOf = (room: Pick<RoomView, 'members'>, bots: BotView[]) => room.members.flatMap((id) => bots.find((bot) => bot.id === id) ?? []);

// Up to three members' pictures, one over the other. VI: Ảnh của tối đa ba thành viên, chồng lên nhau.
export function RoomTiles({ room, size = 'size-5' }: { room: RoomView; size?: string }) {
   const all = useBots((state) => state.all);
   return (
      <span aria-hidden="true" className="flex shrink-0 -space-x-2">
         {membersOf(room, all)
            .slice(0, 3)
            .map((bot) => (
               <span key={bot.id} className="inline-flex rounded-md ring-2 ring-background">
                  <BotTile name={bot.name} picture={bot.picture} url={bot.pictureUrl} size={size} />
               </span>
            ))}
      </span>
   );
}

export function TalkTitle({ talk }: { talk: TalkView }) {
   const say = useSay();
   return <>{talk.title || say({ vi: 'Cuộc trò chuyện mới', en: 'New conversation' })}</>;
}

// A room's line in the sidebar: who needs the owner, who is at work, else the last post.
// VI: Dòng của phòng ở sidebar: ai cần owner, ai đang làm, không thì bài cuối cùng.
export function roomLine(talks: TalkView[], bots: BotView[], say: ReturnType<typeof useSay>) {
   const names = (ids: string[]) => [...new Set(ids)].map((id) => bots.find((bot) => bot.id === id)?.name ?? '?').join(', ');
   const busy = talks.flatMap((talk) => talk.busy);
   const asking = names(busy.filter(({ waiting }) => waiting).map(({ botId }) => botId));
   if (asking) return say({ vi: `${asking} chờ bạn duyệt`, en: `${asking} needs your approval` });
   if (busy.length) return say({ vi: `${names(busy.map(({ botId }) => botId))} đang làm`, en: `${names(busy.map(({ botId }) => botId))} working` });
   // The latest post of them all, closed ones too; one without posts says nothing. VI: Bài mới nhất trong tất cả, kể cả cuộc đã đóng; cuộc chưa có bài thì không tính.
   const last = talks.filter((talk) => talk.last).toSorted((one, other) => other.at - one.at)[0]?.last;
   if (!last) return say({ vi: 'Chưa có gì', en: 'Nothing yet' });
   return `${last.name ?? say({ vi: 'Bạn', en: 'You' })}: ${last.text}`;
}

// The short name of who answers, for the message box. VI: Tên ngắn của lựa chọn ai trả lời, cho ô nhập tin.
export const answersLabel = (answers: RoomAnswers, one: string | undefined, say: ReturnType<typeof useSay>) =>
   answers === 'all' ? say({ vi: 'Tất cả thành viên', en: 'Every member' }) : answers === 'one' ? (one ?? '?') : say({ vi: 'Bot được @', en: 'The bot you @' });

// Who answers the owner's posts: three choices, and with "One chosen bot" which one.
// VI: Ai trả lời bài của owner: ba lựa chọn, và với "Một bot cố định" là bot nào.
export function AnswerChoices({
   members,
   answers,
   one,
   onPick,
}: {
   members: BotView[];
   answers: RoomAnswers;
   one?: string;
   onPick: (answers: RoomAnswers, one?: string) => void;
}) {
   const say = useSay();
   const first = members[0]?.name;
   const choice = (id: RoomAnswers, title: string, hint: string) => (
      <button
         type="button"
         role="radio"
         aria-checked={answers === id}
         data-room-answers={id}
         onClick={() => onPick(id, id === 'one' ? (one ?? members[0]?.id) : undefined)}
         className={cn('flex flex-col rounded-lg border px-3 py-2 text-left text-[13px]', answers === id ? 'border-foreground' : 'border-border hover:bg-foreground/5')}
      >
         {title}
         <span className="text-xs text-muted-foreground">{hint}</span>
      </button>
   );
   return (
      <div role="radiogroup" aria-label={say({ vi: 'Ai trả lời bài của bạn', en: 'Who answers your posts' })} className="flex flex-col gap-1.5">
         {choice(
            'mentioned',
            say({ vi: 'Bot được @', en: 'The bot you @' }),
            first ? say({ vi: `Không @ ai thì ${first} trả lời`, en: `Without an @, ${first} answers` }) : say({ vi: 'Không @ ai thì bot đầu tiên trả lời', en: 'Without an @, the first bot answers' })
         )}
         {choice('one', say({ vi: 'Một bot cố định', en: 'One chosen bot' }), say({ vi: 'Bot khác chỉ trả lời khi được @', en: 'Others answer only when you @ them' }))}
         {answers === 'one' && (
            <div className="flex flex-wrap gap-1 pl-3">
               {members.map((bot) => (
                  <button
                     key={bot.id}
                     type="button"
                     data-room-one={bot.name}
                     aria-pressed={one === bot.id}
                     onClick={() => onPick('one', bot.id)}
                     className={cn('flex h-7 items-center gap-1.5 rounded-full border px-2 text-[12.5px]', one === bot.id ? 'border-foreground' : 'border-border hover:bg-foreground/5')}
                  >
                     <BotTile name={bot.name} picture={bot.picture} url={bot.pictureUrl} size="size-4" />
                     {bot.name}
                     {one === bot.id && <Check className="size-3" />}
                  </button>
               ))}
            </div>
         )}
         {choice('all', say({ vi: 'Tất cả thành viên', en: 'Every member' }), say({ vi: 'Mỗi bài dùng token của mọi bot', en: 'Each post uses every bot’s tokens' }))}
      </div>
   );
}
