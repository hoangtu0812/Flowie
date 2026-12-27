// Agents a person adds in Settings › Agents (DTD-2014): any program that speaks the Agent Client Protocol, as a name and
// the command that starts it. They run in chats only: not in terminals, not for workers.
// VI: Agent người dùng tự thêm trong Settings › Agent (DTD-2014): bất kỳ chương trình nào nói Agent Client Protocol, gồm tên
// VI: và lệnh mở nó. Chúng chỉ chạy trong chat: không chạy trong terminal, không dùng cho worker.
// This file has no Node or DOM dependency: the daemon, the main process and the interface all load it.
// VI: File này không phụ thuộc Node hay DOM: daemon, tiến trình chính và giao diện đều nạp nó.
import type { AgentId, BuiltInAgent } from './types';

export type CustomAgent = { id: `acp-${string}`; name: string; command: string };

export const MOST_CUSTOM = 20;
const ID = /^acp-[a-z0-9-]{1,40}$/;

export const isCustom = (agent: unknown): agent is CustomAgent['id'] => typeof agent === 'string' && ID.test(agent);
// The agents a chat can be with, and the effort each starts at. VI: Các agent mà chat có thể dùng, và mức effort ban đầu của mỗi agent.
export const CHAT_AGENTS: BuiltInAgent[] = ['claude', 'codex', 'antigravity', 'opencode'];
export const isChatAgent = (agent: unknown): agent is AgentId => CHAT_AGENTS.includes(agent as BuiltInAgent) || isCustom(agent);
export const defaultEffort = (agent: AgentId) => (agent === 'antigravity' ? 'high' : 'medium');
export const isBuiltIn = (agent: AgentId): agent is BuiltInAgent => !isCustom(agent);

// The command as a program and its arguments. Quotes keep a part with spaces whole; a backslash is a plain letter, as in a
// Windows path. No shell reads it, so `&`, `|` and `$NAME` are plain letters too. Undefined when a quote is left open.
// VI: Lệnh dưới dạng chương trình và các tham số. Dấu nháy giữ nguyên phần có khoảng trắng; dấu gạch ngược là chữ thường, như
// VI: trong đường dẫn Windows. Không shell nào đọc nó, nên `&`, `|` và `$TÊN` cũng là chữ thường. Undefined khi nháy chưa đóng.
export function commandWords(command: string): string[] | undefined {
   const words = command.match(/(?:"[^"]*"|'[^']*'|[^\s"'])+/g) ?? [];
   const plain = words.map((word) => word.replace(/"([^"]*)"|'([^']*)'/g, (_, double?: string, single?: string) => double ?? single ?? ''));
   return /["']/.test(command.replace(/"[^"]*"|'[^']*'/g, '')) || !plain[0] ? undefined : plain;
}

// An id from the name that no other agent has; chats keep it, so a later rename leaves it alone.
// VI: Id lấy từ tên, không trùng agent khác; chat lưu id này, nên đổi tên về sau không đổi id.
export function customId(name: string, taken: string[]): CustomAgent['id'] {
   const slug =
      name
         .normalize('NFD')
         .replace(/[\u0300-\u036f]/g, '')
         .replace(/đ/gi, 'd')
         .toLowerCase()
         .replace(/[^a-z0-9]+/g, '-')
         .slice(0, 30)
         .replace(/^-|-$/g, '') || 'agent';
   for (let count = 1; ; count++) {
      const id = `acp-${slug}${count > 1 ? `-${count}` : ''}` as const;
      if (!taken.includes(id)) return id;
   }
}

export const isCustomAgent = (one: unknown): one is CustomAgent => {
   const { id, name, command, ...rest } = (one ?? {}) as Record<string, unknown>;
   return (
      isCustom(id) &&
      typeof name === 'string' && !!name.trim() && name.length <= 40 &&
      typeof command === 'string' && command.length <= 1000 && !/[\r\n]/.test(command) && !!commandWords(command) &&
      !Object.keys(rest).length
   );
};
