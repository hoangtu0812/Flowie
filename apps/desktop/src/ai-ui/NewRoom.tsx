// The New group chat dialog (DTD-1874): a name, the bots in it and who answers.
// VI: Hộp thoại Group chat mới (DTD-1874): tên, các bot trong phòng và ai trả lời.
import { useState } from 'react';
import type { RoomAnswers } from '../ai/bot-types';
import { api } from './api';
import { refreshBots, showRoom, useBots } from './bot-store';
import { BotTile } from './BotTile';
import { AnswerChoices } from './RoomParts';
import { AGENT_NAMES, showProblem, useApp, useSay } from './store';
import { Button, Dialog } from './ui';

const close = () => useApp.setState({ newRoom: false });

export function NewRoom() {
   const open = useApp((state) => state.newRoom);
   return open ? <Form /> : null;
}

function Form() {
   const say = useSay();
   const bots = useBots((state) => state.bots);
   const [name, setName] = useState('');
   const [picked, setPicked] = useState<string[]>([]);
   const [who, setWho] = useState<{ answers: RoomAnswers; one?: string }>({ answers: 'mentioned' });
   const [busy, setBusy] = useState(false);
   const members = picked.flatMap((id) => bots.find((bot) => bot.id === id) ?? []);
   // The chosen bot may have been unticked since. VI: Bot đã chọn có thể vừa bị bỏ chọn.
   const one = picked.includes(who.one ?? '') ? who.one : picked[0];
   const create = async () => {
      setBusy(true);
      try {
         const room = await api.rooms.create({ name, members: picked, answers: who.answers, ...(who.answers === 'one' ? { one } : {}) });
         useBots.setState({ rooms: await api.rooms.list() });
         refreshBots();
         close();
         showRoom(room.id);
      } catch (cause) {
         showProblem(cause);
         setBusy(false);
      }
   };
   return (
      <Dialog open onClose={close} width="w-[460px]">
         <form
            data-new-room
            className="flex flex-col gap-4"
            onSubmit={(event) => {
               event.preventDefault();
               void create();
            }}
         >
            <div>
               <h2 className="m-0 text-[15px] font-semibold">{say({ vi: 'Group chat mới', en: 'New group chat' })}</h2>
               <p className="m-0 mt-1 text-[12.5px] text-muted-foreground">
                  {say({ vi: 'Các bot trong phòng thấy bài của bạn và gọi nhau bằng @.', en: 'The bots in a room see your posts and call each other with @.' })}
               </p>
            </div>
            <label className="flex flex-col gap-1.5 text-[13px] font-medium">
               {say({ vi: 'Tên phòng', en: 'Room name' })}
               <input
                  autoFocus
                  value={name}
                  maxLength={60}
                  data-room-name
                  onChange={(event) => setName(event.target.value)}
                  className="h-9 rounded-lg border border-border bg-transparent px-3 text-[13px] font-normal outline-none focus:border-ring"
               />
            </label>
            <fieldset className="m-0 flex min-w-0 flex-col border-0 p-0">
               <legend className="mb-1 p-0 text-[13px] font-medium">{say({ vi: 'Thành viên', en: 'Members' })}</legend>
               {bots.length < 2 && <p className="m-0 text-[12.5px] text-muted-foreground">{say({ vi: 'Cần ít nhất hai bot. Hãy tạo thêm bot trước.', en: 'A room needs two bots. Make another one first.' })}</p>}
               <div className="flex max-h-56 flex-col overflow-auto">
                  {bots.map((bot) => (
                     <label key={bot.id} data-room-pick={bot.name} className="flex cursor-pointer items-center gap-2 rounded-md px-1.5 py-1.5 text-[13px] hover:bg-foreground/5">
                        <input
                           type="checkbox"
                           checked={picked.includes(bot.id)}
                           onChange={() => setPicked((now) => (now.includes(bot.id) ? now.filter((id) => id !== bot.id) : [...now, bot.id]))}
                        />
                        <BotTile name={bot.name} picture={bot.picture} url={bot.pictureUrl} />
                        <span className="min-w-0 flex-1 truncate">{bot.name}</span>
                        <span className="text-xs text-muted-foreground">{AGENT_NAMES[bot.agent]}</span>
                     </label>
                  ))}
               </div>
            </fieldset>
            <div className="flex flex-col gap-1.5">
               <span className="text-[13px] font-medium">{say({ vi: 'Ai trả lời bài của bạn', en: 'Who answers your posts' })}</span>
               <AnswerChoices members={members} answers={who.answers} one={one} onPick={(answers, next) => setWho({ answers, one: next })} />
            </div>
            <div className="flex justify-end gap-2">
               <Button onClick={close}>{say({ vi: 'Huỷ', en: 'Cancel' })}</Button>
               <Button primary type="submit" disabled={busy || !name.trim() || picked.length < 2}>
                  {say({ vi: 'Tạo phòng', en: 'Create room' })}
               </Button>
            </div>
         </form>
      </Dialog>
   );
}
