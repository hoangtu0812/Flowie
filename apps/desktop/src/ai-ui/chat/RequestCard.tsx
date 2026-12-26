// What bots ask each other, in both chats (DTD-1873): who asked whom, what, and where it stands, read live from the
// daemon's record of the request; the line above the message box that says whom this chat waits for; and the item an
// owner gave from one bot to another.
// VI: Những gì các bot nhờ nhau, ở cả hai chat (DTD-1873): ai nhờ ai, việc gì, và đang tới đâu, đọc trực tiếp từ bản ghi
// VI: của daemon; dòng phía trên ô nhập nói chat này đang chờ ai; và item chủ giao từ bot này sang bot khác.
import { ArrowUpRight, Ban, CircleCheck, CircleMinus, LoaderCircle } from 'lucide-react';
import type { RequestView } from '../../ai/orchestration';
import type { ChatRecord } from '../../ai/types';
import { showBot, useBots } from '../bot-store';
import { BotTile } from '../BotTile';
import { showWorkerChat, useSay } from '../store';
import { useWorkers } from '../workers';
import { cn, IconButton, useTicking } from '../ui';
import { Markdown } from './Markdown';

type Asked = NonNullable<Extract<ChatRecord, { kind: 'bot' }>['asked']>;
type Received = Extract<ChatRecord, { kind: 'orchestration' }>;
type Given = NonNullable<Extract<ChatRecord, { kind: 'bot' }>['given']>;

const clock = (at: number) => new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

// "a few seconds", then whole minutes and hours. VI: "vài giây", rồi phút và giờ tròn.
function useWaited(at: number) {
   const say = useSay();
   const minutes = Math.floor((Date.now() - at) / 60_000);
   if (minutes < 1) return say({ vi: 'vài giây', en: 'a few seconds' });
   if (minutes < 60) return say({ vi: `${minutes} phút`, en: `${minutes} min` });
   const hours = Math.floor(minutes / 60);
   return say({ vi: `${hours} giờ`, en: `${hours} h` });
}

function Tile({ id, name, size }: { id?: string; name: string; size: string }) {
   const bot = useBots(({ all }) => all.find((one) => one.id === id));
   return <BotTile name={bot?.name ?? name} picture={bot?.picture} url={bot?.pictureUrl} size={size} />;
}

const spinner = <LoaderCircle className="mt-[3px] size-3.5 shrink-0 motion-safe:animate-spin" />;

function State({ request, name, received }: { request: RequestView; name: string; received?: boolean }) {
   const say = useSay();
   useTicking(request.status === 'open');
   const waited = useWaited(request.at);
   const at = clock(request.closedAt ?? request.at);
   const why = {
      ended: { vi: `${name} dừng lượt mà chưa trả lời`, en: `${name} ended its turn without answering` },
      failed: { vi: `lượt của ${name} bị lỗi`, en: `${name}'s turn failed` },
      paused: { vi: `${name} đã bị tạm dừng`, en: `${name} was paused` },
      removed: { vi: `${name} đã bị gỡ`, en: `${name} was removed` },
   };
   const [icon, tone, words] =
      request.status === 'open'
         ? [spinner, 'text-agent-working', received ? say({ vi: 'Chưa trả lời', en: 'Not answered yet' }) : say({ vi: `Đang chờ trả lời · ${waited}`, en: `Waiting for an answer · ${waited}` })]
         : request.status === 'answered'
           ? [<CircleCheck className="mt-[3px] size-3.5 shrink-0" />, 'text-agent-done', say({ vi: `Đã trả lời lúc ${at}`, en: `Answered at ${at}` })]
           : [
                <CircleMinus className="mt-[3px] size-3.5 shrink-0" />,
                'text-muted-foreground',
                received
                   ? say({ vi: 'Lượt đã dừng, chưa trả lời', en: 'The turn ended without an answer' })
                   : say({ vi: 'Không có trả lời', en: 'No answer' }) + (request.reason ? ` · ${say(why[request.reason])}` : ''),
             ];
   return (
      <div className={cn('flex items-start gap-1.5 text-[13px]', tone)} data-request-state={request.status}>
         {icon}
         <span className="min-w-0 break-words">{words}</span>
      </div>
   );
}

// Opens the other bot's chat of a request; a worker of that bot asked from its own tab. VI: Mở chat của bot kia trong yêu
// VI: cầu; nếu bên hỏi là worker của bot đó thì mở tab của worker.
function openOther(botId: string, chatId?: string) {
   const { bots } = useBots.getState();
   const worker = useWorkers.getState().workers.find((one) => one.chatId === chatId && one.status !== 'destroyed');
   if (worker) return void showWorkerChat(worker);
   if (bots.some(({ id }) => id === botId)) showBot(botId, chatId);
}

function Head({ label, id, name, at, chatId }: { label: string; id?: string; name: string; at: number; chatId?: string }) {
   const say = useSay();
   const there = useBots(({ bots }) => bots.some((one) => one.id === id));
   return (
      // In a narrow chat the time goes under the name, and the name wraps; neither is cut. VI: Chat hẹp thì giờ xuống dưới tên, và tên xuống dòng; không cái nào bị cắt.
      <div className="flex flex-wrap items-center gap-x-2 text-[13px]">
         <Tile id={id} name={name} size="size-5" />
         <span className="min-w-0 flex-1 basis-32 text-muted-foreground">
            {label} <b className="font-semibold break-words text-foreground">{name}</b>
            {there && id && (
               <IconButton label={say({ vi: `Mở chat của ${name}`, en: `Open ${name}'s chat` })} className="ml-1 inline-flex size-5 align-middle" onClick={() => openOther(id, chatId)}>
                  <ArrowUpRight />
               </IconButton>
            )}
         </span>
         <span className="ml-auto shrink-0 text-xs text-muted-foreground">{clock(at)}</span>
      </div>
   );
}

const box = 'flex flex-col gap-1.5 rounded-[10px] border border-border px-3.5 py-2';

export function AskedCard({ asked, at }: { asked: Asked; at: number }) {
   const say = useSay();
   const request = useBots(({ requests }) => requests.find(({ id }) => id === asked.request));
   const label = asked.refused
      ? say({ vi: 'Định hỏi', en: 'Tried to ask' })
      : asked.type === 'handoff'
        ? say({ vi: 'Đã giao việc cho', en: 'Handed work to' })
        : say({ vi: 'Đã hỏi', en: 'Asked' });
   return (
      <div className={box} data-request-card="asked" data-request={asked.request}>
         <Head label={label} id={asked.bot} name={asked.name} at={at} chatId={request?.toChat} />
         <div className="text-[13px] break-words whitespace-pre-wrap text-muted-foreground select-text">{asked.text}</div>
         {request && <State request={request} name={asked.name} />}
         {asked.refused && (
            <div className="flex items-start gap-1.5 text-[13px] text-agent-question" data-request-state="refused">
               <Ban className="mt-[3px] size-3.5 shrink-0" />
               <span className="min-w-0 break-words">
                  {say({ vi: 'Không gửi được', en: 'Not sent' })} ·{' '}
                  {asked.refused === 'paused'
                     ? say({ vi: `${asked.name} đang tạm dừng`, en: `${asked.name} is paused` })
                     : say({ vi: 'các bot đã chuyển việc 5 lần liên tiếp', en: 'bots passed this on 5 times in a row' })}
               </span>
            </div>
         )}
      </div>
   );
}

// Mail from another bot: its question or work, or the answer to this chat's own. VI: Thư từ bot khác: câu hỏi hay việc của nó, hoặc câu trả lời cho chính chat này.
export function ReceivedCard({ record }: { record: Received }) {
   const say = useSay();
   const request = useBots(({ requests }) => requests.find(({ id }) => id === record.request));
   const asks = record.mail === 'question' || record.mail === 'handoff';
   const label = say(
      {
         question: { vi: 'Câu hỏi từ', en: 'Question from' },
         handoff: { vi: 'Việc từ', en: 'Work from' },
         reply: { vi: 'Trả lời từ', en: 'Answer from' },
         unanswered: { vi: 'Không có trả lời từ', en: 'No answer from' },
      }[record.mail!]
   );
   return (
      <div className={box} data-orchestration={record.event} data-request-card={record.mail}>
         <Head label={label} id={record.bot} name={record.worker} at={record.at} chatId={asks ? request?.chat : request?.toChat} />
         {asks ? (
            <div className="text-[13px] break-words whitespace-pre-wrap text-muted-foreground select-text">{record.text}</div>
         ) : (
            <div className="text-[13px]">
               <Markdown text={record.text} />
            </div>
         )}
         {asks && request && <State request={request} name={record.worker} received />}
      </div>
   );
}

export function GivenCard({ given, at }: { given: Given; at: number }) {
   const say = useSay();
   return (
      <div className={box} data-given={given.number}>
         <div className="flex flex-wrap items-center gap-x-2 text-[13px]">
            <Tile id={given.from.id} name={given.from.name} size="size-5" />
            <span className="min-w-0 flex-1 basis-32 break-words text-muted-foreground">
               {say({ vi: 'Bạn giao item', en: 'You gave item' })} <b className="font-semibold text-foreground">#{given.number}</b> {say({ vi: 'từ', en: 'from' })} {given.from.name}
            </span>
            <span className="ml-auto shrink-0 text-xs text-muted-foreground">{clock(at)}</span>
         </div>
         <b className="text-[13px] font-semibold break-words">{given.title}</b>
         {given.note && <div className="border-t border-border pt-1.5 text-[13px] break-words whitespace-pre-wrap select-text">{given.note}</div>}
      </div>
   );
}

// Whom this chat waits for, above the message box, so it shows when the card has scrolled away; a click goes to the card.
// VI: Chat này đang chờ ai, phía trên ô nhập, để vẫn thấy khi thẻ đã cuộn khuất; bấm thì tới thẻ.
export function WaitingFor({ chatId }: { chatId: string }) {
   const requests = useBots((state) => state.requests);
   const open = requests.filter((one) => one.chat === chatId && one.status === 'open');
   useTicking(open.length > 0);
   if (!open.length) return null;
   return (
      <div className="mx-auto flex w-[calc(100%-44px)] max-w-[var(--chat-width)] flex-col items-start gap-0.5 pb-1.5" data-waiting-for>
         {open.map((request) => (
            <WaitingLine key={request.id} request={request} />
         ))}
      </div>
   );
}

function WaitingLine({ request }: { request: RequestView }) {
   const say = useSay();
   const waited = useWaited(request.at);
   return (
      <button
         type="button"
         className="flex max-w-full items-center gap-1.5 rounded-md px-1 text-left text-xs text-muted-foreground hover:text-foreground"
         onClick={(event) =>
            event.currentTarget
               .closest('[data-chat]')
               ?.querySelector(`[data-request="${request.id}"]`)
               ?.scrollIntoView({ block: 'center', behavior: 'smooth' })
         }
      >
         <LoaderCircle className="size-3.5 shrink-0 text-agent-working motion-safe:animate-spin" />
         <Tile id={request.to} name={request.toName} size="size-4" />
         {/* One line of text, so a narrow chat wraps the name and never cuts it away. VI: Một dòng chữ, nên chat hẹp cho tên xuống dòng chứ không cắt mất. */}
         <span className="min-w-0 break-words">
            {say({ vi: 'Đang chờ', en: 'Waiting for' })} <b className="font-semibold text-foreground">{request.toName}</b> · {waited}
         </span>
      </button>
   );
}
