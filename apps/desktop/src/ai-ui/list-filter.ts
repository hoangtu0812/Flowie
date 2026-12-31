// What the list on the left leaves out (DTD-2401): what the person looks for, and the chats that finished a while ago.
// VI: Những gì danh sách bên trái để lại (DTD-2401): thứ người dùng đang tìm, và các chat đã xong từ lâu.
import { create } from 'zustand';
import type { AgentStatus, ChatState, Tab } from '../ai/types';
import type { Label } from './branch-label';
import { plain } from './palette-match';

// `glow`: the chats just pointed out to the person, for a moment. VI: `glow`: các chat vừa được chỉ cho người dùng, trong chốc lát.
export const useFilter = create<{ words: string; glow: string[] }>(() => ({ words: '', glow: [] }));
export const setFilter = (words: string, glow: string[] = []) => useFilter.setState({ words, glow });

export function matches(words: string, { name, label, tasks }: { name: string; label?: Label; tasks: { id: string; title?: string }[] }) {
   const wanted = plain(words.trim());
   return !wanted || [name, label?.text, ...(label?.names ?? []), ...tasks.flatMap(({ id, title }) => [id, title])].some((one) => one && plain(one).includes(wanted));
}

export const DAY = 24 * 3600_000;
// A chat at rest for a day that no tile shows. `rest` is when one not opened since the app started came to rest (chat-rest.ts). One that
// failed, waits, or gave work to a worker still shown under it stays in sight. So does one that has a message waiting, is to change its
// branch, or could not: the person still has to do something about it, or it is about to go on.
// VI: Chat đã nghỉ một ngày mà không ô nào hiện. `rest` là lúc một chat chưa mở từ khi app chạy đã nghỉ (chat-rest.ts). Chat bị lỗi, đang chờ,
// VI: hoặc đã giao việc cho worker còn nằm dưới nó thì vẫn hiện. Chat còn tin đang chờ, sắp chuyển nhánh hoặc chuyển không được cũng vậy: người dùng
// VI: còn phải xử lý, hoặc nó sắp làm tiếp.
export function isFinished(tab: Pick<Tab, 'chatId'>, { status, rest, shown, chat, leads, now }: { status?: Pick<AgentStatus, 'state'> & { stateStartedAt: number }; rest?: number; shown: boolean; chat?: Pick<ChatState, 'queued' | 'next' | 'stuck' | 'moving'>; leads: boolean; now: number }) {
   if (!tab.chatId || shown || leads || chat?.queued.length || chat?.next || chat?.stuck || chat?.moving || (status && status.state !== 'done' && status.state !== 'idle')) return false;
   const at = status?.stateStartedAt ?? rest;
   return at !== undefined && now - at > DAY;
}

// The tabs of agents at work where another agent is too, so the two can write over each other. A worker beside the one that gave it work is
// no news: that one put it there. VI: Tab của các agent đang làm ở nơi một agent khác cũng đang làm, nên có thể ghi đè lên nhau. Worker ở cùng chỗ
// VI: với nơi đã giao việc cho nó thì không cần nhắc: chính nơi đó đặt nó ở đấy.
export function crowded(busy: Pick<Tab, 'id' | 'worktreeId'>[], under: Map<string, { tab: Pick<Tab, 'id'> }[]>) {
   const gave = (one: string, other: string) => !!under.get(one)?.some(({ tab }) => tab.id === other);
   return new Set(busy.filter((one) => busy.some((other) => other !== one && other.worktreeId === one.worktreeId && !gave(one.id, other.id) && !gave(other.id, one.id))).map(({ id }) => id));
}
