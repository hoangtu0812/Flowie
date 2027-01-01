// A task made from a message between people (DTD-2420). VI: Task tạo từ một tin nhắn giữa người với người (DTD-2420).
import { Info } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { clock, oneLine, quoteOf, type Message, type TaskPlace } from '../ai/people-text';
import { briefOf, createTask, findTasks, linkTask, Refused, taskPlaces, usePeople } from './people';
import { FIELD } from './PeopleDetails';
import { useWrong } from './PeopleMessage';
import { useSay } from './store';
import { Button, cn } from './ui';

const LABEL = 'flex min-w-0 flex-col gap-1.5 text-[12.5px] font-medium';

export function TaskFrom({ message, onClose }: { message: Message; onClose: () => void }) {
   const say = useSay();
   const me = usePeople(({ state }) => state.me?.id);
   const words = message.content || briefOf(quoteOf(message), say);
   const [title, setTitle] = useState(() => oneLine(words).split(/(?<=[.?!])\s/)[0]!.slice(0, 200));
   const [description, setDescription] = useState(`${message.author.name}, ${clock(message.createdAt)}:\n${words}`);
   const [places, setPlaces] = useState<TaskPlace[]>();
   const [projectId, setProjectId] = useState('');
   const [assigneeId, setAssigneeId] = useState('');
   const [dueDate, setDueDate] = useState('');
   const [busy, setBusy] = useState(false);
   const [wrong, setWrong] = useWrong();
   // The task that is there already and only wants its link: made here, or found by its title after an answer was lost (`sure` is false then).
   // VI: Task đã có và chỉ còn thiếu liên kết: vừa tạo ở đây, hoặc tìm thấy theo tiêu đề sau khi mất câu trả lời (khi đó `sure` là false).
   const [made, setMade] = useState<{ id: string; identifier: string; sure: boolean }>();
   useEffect(() => void taskPlaces(message.conversationId).then(setPlaces, setWrong), []);
   const project = places?.find(({ id }) => id === projectId);
   const link = async (task: { id: string }) => {
      await linkTask(message, task.id);
      onClose();
   };
   const run = async (work: () => Promise<void>) => {
      setBusy(true);
      setWrong(undefined);
      try {
         await work();
      } catch (cause) {
         setWrong(cause);
      } finally {
         setBusy(false);
      }
   };
   const create = async () => {
      let task;
      try {
         task = await createTask(message.conversationId, { projectId, teamId: project!.teamId, title: title.trim(), description, assigneeId, dueDate });
      } catch (cause) {
         // The task may be there all the same: look before anyone makes it twice. VI: Task vẫn có thể đã được tạo: tìm trước khi có ai tạo lần nữa.
         if ((cause as Refused).status === 0) {
            const same = (await findTasks(title.trim(), message.conversationId).catch(() => [])).find((one) => one.title === title.trim());
            if (same) return setMade({ ...same, sure: false });
            throw new Refused(0, say({ vi: 'Máy chủ không trả lời, nên chưa rõ task đã được tạo chưa. Tìm task này trước khi tạo lại.', en: 'The server did not answer, so the task may or may not be there. Look for it before you create it again.' }));
         }
         throw cause;
      }
      setMade({ ...task, sure: true });
      await link(task);
   };
   const ready = !busy && !!project && title.trim().length > 1;
   const submit = (event: FormEvent) => {
      event.preventDefault();
      if (ready && !made?.sure) void run(create);
   };
   return (
      <form data-people-task className="flex min-h-0 flex-col gap-3.5 overflow-y-auto" onSubmit={submit}>
         <h2 className="m-0 text-[17px] leading-6 font-semibold">{say({ vi: 'Tạo task từ tin nhắn', en: 'Create task from message' })}</h2>
         <label className={LABEL}>{say({ vi: 'Tiêu đề', en: 'Title' })}<input autoFocus value={title} maxLength={500} onChange={({ target }) => setTitle(target.value)} className={FIELD} /></label>
         <label className={LABEL}>{say({ vi: 'Mô tả', en: 'Description' })}<textarea rows={4} value={description} maxLength={20_000} onChange={({ target }) => setDescription(target.value)} className={cn(FIELD, 'h-auto resize-y py-1.5')} /></label>
         <div className="grid grid-cols-[repeat(auto-fit,minmax(140px,1fr))] gap-3">
            <label className={LABEL}>
               {say({ vi: 'Dự án', en: 'Project' })}
               <select
                  value={projectId}
                  disabled={!places}
                  onChange={({ target }) => {
                     setProjectId(target.value);
                     setAssigneeId(places?.find(({ id }) => id === target.value)?.people.some(({ id }) => id === me) ? me! : '');
                  }}
                  className={FIELD}
               >
                  <option value="" disabled>{say({ vi: 'Chọn dự án', en: 'Choose a project' })}</option>
                  {places?.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
               </select>
            </label>
            <label className={LABEL}>
               {say({ vi: 'Người làm', en: 'Assignee' })}
               <select value={assigneeId} disabled={!project} onChange={({ target }) => setAssigneeId(target.value)} className={FIELD}>
                  <option value="">{say({ vi: 'Chưa giao', en: 'Unassigned' })}</option>
                  {project?.people.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
               </select>
            </label>
            <label className={LABEL}>{say({ vi: 'Hạn', en: 'Due' })}<input type="date" value={dueDate} onChange={({ target }) => setDueDate(target.value)} className={FIELD} /></label>
         </div>
         <p className="m-0 flex gap-2 text-[12.5px] text-muted-foreground"><Info aria-hidden className="mt-0.5 size-3.5 shrink-0" />{say({ vi: 'Mọi người xem được dự án đều đọc được nội dung đã chép, kể cả người ngoài cuộc trò chuyện này.', en: 'Everyone who can see the project can read the copied text, also people outside this chat.' })}</p>
         {made && (
            <p role="status" className="m-0 text-[13px]">
               {made.sure ? say({ vi: `Đã tạo ${made.identifier}, nhưng chưa gắn được vào tin.`, en: `${made.identifier} is created, but not linked to the message yet.` }) : say({ vi: `Máy chủ không trả lời, nhưng ${made.identifier} có đúng tiêu đề này. Có thể đó là task vừa tạo.`, en: `The server did not answer, but ${made.identifier} has this title. It may be the one just created.` })}
            </p>
         )}
         {wrong && <p role="alert" className="m-0 text-[13px] text-removed">{wrong}</p>}
         <div className="flex flex-wrap justify-end gap-2">
            <Button onClick={onClose}>{say({ vi: 'Huỷ', en: 'Cancel' })}</Button>
            {!made?.sure && <Button type="submit" primary={!made} disabled={!ready}>{made ? say({ vi: 'Vẫn tạo mới', en: 'Create another' }) : say({ vi: 'Tạo task', en: 'Create task' })}</Button>}
            {made && <Button primary disabled={busy} onClick={() => void run(() => link(made))}>{say({ vi: `Gắn ${made.identifier} vào tin`, en: `Link ${made.identifier}` })}</Button>}
         </div>
      </form>
   );
}
