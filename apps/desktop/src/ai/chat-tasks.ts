// How the Flowie tasks given to a chat stand (DTD-2132), read from what the chat keeps anyway: each message knows its task, and the
// turn it opened says how that ended. Nothing is stored beside it, so it is right after the app or the daemon starts again.
// VI: Các task Flowie đã giao cho một chat đang ra sao (DTD-2132), đọc từ những gì chat vốn đã lưu: mỗi tin biết task của nó, và lượt
// VI: nó mở ra cho biết kết thúc thế nào. Không lưu thêm gì bên cạnh, nên app hay daemon chạy lại thì vẫn đúng.
import type { AgentStatus, ChatRecord, ChatState, ChatTask } from './types';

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

// The same for an agent in a terminal: `held` is what its tab had, and what its status now says decides. An agent at rest again without
// having ended its turn was stopped; one that never said it works has only been given the task.
// VI: Tương tự cho agent trong terminal: `held` là task tab đang có, và trạng thái mới của agent quyết định. Agent nghỉ lại mà chưa kết
// VI: thúc lượt là đã bị dừng; agent chưa từng báo đang làm thì mới chỉ được giao task.
const SAID: Partial<Record<AgentStatus['state'], ChatTask['state']>> = { working: 'working', blocked: 'asks', waiting: 'asks', done: 'done', failed: 'failed' };
export function heldBy(held: ChatTask | undefined, { task, state, stateStartedAt }: Pick<AgentStatus, 'task' | 'state' | 'stateStartedAt'>): ChatTask | undefined {
   const id = task === undefined ? held?.id : task;
   if (!id) return undefined;
   const before = held?.id === id ? held : undefined;
   const now = SAID[state] ?? (!before ? 'queued' : before.state === 'working' || before.state === 'asks' ? 'stopped' : before.state);
   return before && before.state === now ? before : { id, state: now, at: stateStartedAt };
}
