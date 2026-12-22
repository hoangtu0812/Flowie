// A new bot another bot offers (DTD-1814): the whole card in the chat, one line of it in the Home column and
// Activity. Approve makes the bot with the permissions named on the button, Edit opens New bot filled in, Decline
// closes the offer; once decided the card is one line.
// VI: Bot mới do bot khác đề xuất (DTD-1814): cả thẻ trong chat, một dòng ở cột Home và Activity. Duyệt tạo bot với đúng
// VI: quyền ghi trên nút, Sửa mở New bot đã điền sẵn, Bỏ đóng đề xuất; quyết định xong thì thẻ còn một dòng.
import { ShieldAlert } from 'lucide-react';
import { useRef, useState } from 'react';
import { boundRepo, identityOf, type BotOffer } from '../ai/bot-types';
import type { ChatPermissionMode } from '../ai/types';
import { api } from './api';
import { refreshBots, showBot, useBots } from './bot-store';
import { BotTile } from './BotTile';
import { EFFORT_NAMES, openNewBot } from './NewBot';
import { AGENT_NAMES, showProblem, useApp, useSay } from './store';
import { AgentLogo, Button, Dialog } from './ui';

function Lines({ rows }: { rows: [string, React.ReactNode][] }) {
   return (
      <dl className="m-0 grid grid-cols-[5.5rem_minmax(0,1fr)] gap-x-2.5 gap-y-1">
         {rows.map(([label, value]) => (
            <div key={label} className="contents">
               <dt className="text-muted-foreground">{label}</dt>
               <dd className="m-0 min-w-0 break-words whitespace-pre-wrap select-text">{value}</dd>
            </div>
         ))}
      </dl>
   );
}

export function OfferCard({ id, fallback = '' }: { id: string; fallback?: string }) {
   const say = useSay();
   const bots = useBots((state) => state.bots);
   const listings = useApp((state) => state.listings);
   const by = bots.find(({ offers }) => offers.some((one) => one.id === id));
   const offer = by?.offers.find((one) => one.id === id);
   const [busy, setBusy] = useState(false);
   // Set at once, so a double click decides once. VI: Đặt ngay, để bấm đúp chỉ quyết định một lần.
   const deciding = useRef(false);
   if (!by || !offer) return <div className="text-[13px] text-muted-foreground">{fallback}</div>;
   const tile = (size: string) => <BotTile name={offer.name} picture={offer.picture} size={size} />;
   if (offer.status !== 'open') {
      const made = bots.find((one) => one.id === offer.madeBotId);
      const time = new Date(offer.decidedAt ?? 0).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
      return (
         <div className="flex items-center gap-2.5 rounded-[10px] border border-border px-3.5 py-2 text-[13px]" data-offer={offer.name} data-offer-status={offer.status}>
            {tile('size-6')}
            <span className="min-w-0 flex-1">
               <b className="font-semibold break-words">{made?.name ?? offer.name}</b>{' '}
               <span className="text-muted-foreground">
                  {offer.status === 'created'
                     ? say({ vi: `Đã tạo lúc ${time}`, en: `Created at ${time}` })
                     : say({ vi: `Đã bỏ. ${by.name} được báo và không đề xuất lại.`, en: `Declined. ${by.name} is told and will not offer it again.` })}
               </span>
            </span>
            {made && (
               <Button className="h-7" onClick={() => showBot(made.id)}>
                  {say({ vi: 'Mở chat', en: 'Open chat' })}
               </Button>
            )}
         </div>
      );
   }
   const decide = (send: () => Promise<unknown>) => {
      if (deciding.current) return;
      deciding.current = true;
      setBusy(true);
      void send()
         .catch(showProblem)
         .finally(() => {
            deciding.current = false;
            setBusy(false);
            refreshBots();
         });
   };
   const accept = (mode: ChatPermissionMode) => decide(() => api.bots.acceptOffer(offer.id, mode));
   const full = offer.permissionMode === 'bypassPermissions';
   const wider = full && by.permissionMode !== 'bypassPermissions';
   const repo = boundRepo(listings.map((one) => one.repo), offer.project, navigator.userAgent.includes('Windows'));
   const effort = offer.effort && say(EFFORT_NAMES[offer.effort] ?? { vi: offer.effort, en: offer.effort });
   const edit = () =>
      openNewBot({
         step: 'form',
         preset: {
            name: offer.name,
            identity: identityOf(offer),
            picture: offer.picture,
            agent: offer.agent,
            model: offer.model,
            effort: offer.effort,
            permission: wider ? 'default' : offer.permissionMode,
            project: offer.project,
            offer: { id: offer.id, by: by.name },
         },
      });
   return (
      <div className="flex flex-col gap-2.5 rounded-[10px] border border-border p-3.5 text-[13px]" data-offer={offer.name} data-offer-status="open">
         <div className="flex items-center gap-2.5">
            {tile('size-9')}
            <div className="min-w-0">
               <div className="text-xs text-muted-foreground">{say({ vi: 'Đề xuất bot mới', en: 'New bot offered' })}</div>
               <b className="text-sm font-semibold break-words">{offer.name}</b>
            </div>
         </div>
         <p className="m-0 select-text">{offer.purpose}</p>
         <Lines
            rows={[
               [say({ vi: 'Làm', en: 'Does' }), offer.does],
               [say({ vi: 'Không làm', en: 'Does not' }), offer.doesNot],
               ...(offer.handsOver ? [[say({ vi: 'Chuyển cho', en: 'Hands over' }), offer.handsOver] as [string, string]] : []),
            ]}
         />
         <div className="h-px bg-border" />
         <Lines
            rows={[
               [
                  'Agent',
                  <span key="agent" className="inline-flex items-center gap-1.5">
                     <AgentLogo agent={offer.agent} />
                     {[AGENT_NAMES[offer.agent], offer.model, effort].filter(Boolean).join(' · ')}
                  </span>,
               ],
               [say({ vi: 'Quyền', en: 'Permissions' }), full ? <span key="mode" className="font-medium text-agent-question">Full access</span> : 'Ask'],
               [say({ vi: 'Dự án', en: 'Project' }), typeof repo === 'object' ? repo.displayName : (offer.project ?? say({ vi: 'Không có', en: 'None' }))],
            ]}
         />
         {wider && (
            <div className="flex gap-2 rounded-lg border border-agent-question/40 bg-agent-question/8 px-3 py-2" data-offer-wider>
               <ShieldAlert className="mt-0.5 size-4 shrink-0 text-agent-question" />
               <span>
                  <b className="font-semibold">{say({ vi: `Quyền rộng hơn ${by.name}.`, en: `Wider than ${by.name}.` })}</b>{' '}
                  {say({
                     vi: `${by.name} không có Full access; bot này xin Full access. Nếu duyệt, nó chạy lệnh và sửa file không cần hỏi.`,
                     en: `${by.name} does not have Full access; this bot asks for it. It would run commands and change files without asking.`,
                  })}
               </span>
            </div>
         )}
         <div className="flex flex-wrap gap-2">
            {wider ? (
               <>
                  <Button primary disabled={busy} onClick={() => accept('default')}>
                     {say({ vi: 'Duyệt với Ask', en: 'Approve with Ask' })}
                  </Button>
                  <Button className="h-auto min-h-8 py-1" disabled={busy} onClick={() => accept('bypassPermissions')}>
                     {say({ vi: 'Duyệt với Full access', en: 'Approve with Full access' })}
                  </Button>
               </>
            ) : (
               <Button primary disabled={busy} onClick={() => accept(offer.permissionMode)}>
                  {say({ vi: 'Duyệt và tạo', en: 'Approve and create' })}
               </Button>
            )}
            <Button disabled={busy} onClick={edit}>
               {say({ vi: 'Sửa…', en: 'Edit…' })}
            </Button>
            <Button className="border-transparent text-muted-foreground" disabled={busy} onClick={() => decide(() => api.bots.dismissOffer(offer.id))}>
               {say({ vi: 'Bỏ', en: 'Decline' })}
            </Button>
         </div>
      </div>
   );
}

// An open offer in the Home column; View shows its card over the page, wherever its chat is scrolled to.
// VI: Đề xuất đang mở trong cột Home; Xem hiện thẻ của nó trên trang, dù chat đang cuộn tới đâu.
export function OfferRow({ offer }: { offer: BotOffer }) {
   const say = useSay();
   const [open, setOpen] = useState(false);
   const editing = useApp((state) => !!state.newBot);
   return (
      <div className="flex min-h-9 items-center gap-2 px-1.5 text-[13px]" data-offer-row={offer.name}>
         <BotTile name={offer.name} picture={offer.picture} size="size-5" />
         <span className="min-w-0 flex-1">
            <span className="block truncate">{offer.name}</span>
            <span className="block truncate text-xs text-muted-foreground" title={offer.purpose}>
               {offer.purpose}
            </span>
         </span>
         <Button className="h-6 rounded-full px-2.5 text-xs" onClick={() => setOpen(true)}>
            {say({ vi: 'Xem', en: 'View' })}
         </Button>
         <Dialog open={open && !editing} onClose={() => setOpen(false)} width="w-[520px] max-w-[calc(100vw-24px)] [&>[data-offer]]:border-0 [&>[data-offer]]:p-0">
            <OfferCard id={offer.id} />
         </Dialog>
      </div>
   );
}
