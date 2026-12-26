// How the Flowie tasks given to a chat stand (DTD-2132), read from what the chat keeps anyway: each message knows its task, and the
// turn it opened says how that ended. Nothing is stored beside it, so it is right after the app or the daemon starts again.
// VI: Các task Flowie đã giao cho một chat đang ra sao (DTD-2132), đọc từ những gì chat vốn đã lưu: mỗi tin biết task của nó, và lượt
// VI: nó mở ra cho biết kết thúc thế nào. Không lưu thêm gì bên cạnh, nên app hay daemon chạy lại thì vẫn đúng.
import type { ChatRecord, ChatState, ChatTask } from './types';

// shortcut: a turn of more than 3000 records loses its first one (MOST_RECORDS), and its card then shows no state; keep that record when it happens.
export function tasksIn(records: ChatRecord[], { queued, status, turnStartedAt }: Pick<ChatState, 'queued' | 'status' | 'turnStartedAt'>): ChatTask[] | undefined {
   const tasks = new Map<string, ChatTask>();
   for (const { task } of queued) if (task) tasks.set(task, { id: task, state: 'queued' });
   let current: string | undefined;
   const end = (state: ChatTask['state'], at?: number) => {
      if (current && tasks.get(current)?.state !== 'queued') tasks.set(current, { id: current, state, at });
      current = undefined;
   };
   for (const record of records) {
      if (record.kind === 'user' && !record.joined) current = record.task;
      else if (record.kind === 'turn') end(record.stopped ? 'stopped' : record.isError ? 'failed' : 'done', record.at);
      // The error that ended a turn before the agent could end it itself. VI: Lỗi đã kết thúc lượt trước khi agent tự kết thúc được.
      else if (record.kind === 'notice' && record.tone === 'error' && record.ms !== undefined) end('failed');
   }
   // The turn that runs says more than the same task waiting in the queue. VI: Lượt đang chạy nói được nhiều hơn chính task đó đang nằm trong hàng đợi.
   if (current && status !== 'idle' && status !== 'failed') tasks.set(current, { id: current, state: status === 'waiting' ? 'asks' : 'working', at: turnStartedAt });
   else end('failed');
   return tasks.size ? [...tasks.values()] : undefined;
}
