// What the drawing board of Desktop needs of its window, for a phone (DTD-2284): flow-setup.generated.ts is Desktop's own file, and gets the store,
// the calls and the language from here. A place is the computer and the worktree in one word, as one phone sets up flows on several computers.
// VI: Những gì bảng vẽ của Desktop cần ở cửa sổ của nó, dành cho điện thoại (DTD-2284): flow-setup.generated.ts chính là file của Desktop, và lấy kho dữ
// VI: liệu, các lệnh và ngôn ngữ từ đây. Một nơi gồm cả máy tính và worktree trong một chuỗi, vì một điện thoại thiết lập quy trình trên nhiều máy tính.
import { useSyncExternalStore } from 'react';
import type { Flow, Words } from './flow.generated';
import { LostAnswer } from './link';
import { call, callOnce, getState, newOnce } from './store';
import { language } from './words';

export type AgentId = string;
export type Builder = 'claude' | 'codex' | 'antigravity';
export type ChatModel = { value: string; label: string; efforts?: string[] };
// As `Proposal` of Desktop's ai/flow-propose.ts. VI: Giống `Proposal` trong ai/flow-propose.ts của Desktop.
export type Proposal = { by: AgentId; flow?: Flow; fresh: boolean; text: string; list: string[]; ask?: string; reads: string[]; notes: Words[] };

// As `Pm` of Desktop's ai/flow-saved.ts. VI: Giống `Pm` trong ai/flow-saved.ts của Desktop.
export type Pm = { agent: AgentId; model?: string; permission: string };

export const placeOn = (hostId: string, of: string) => `${hostId}\n${of}`;
const split = (place: string) => [place.slice(0, place.indexOf('\n')), place.slice(place.indexOf('\n') + 1)] as const;

// As much of zustand as the board and the chat between people use. VI: Đúng phần của zustand mà bảng vẽ và chat giữa người với người dùng tới.
export function create<T extends object>(first: () => T) {
   let now = first();
   const watchers = new Set<() => void>();
   const watch = (told: () => void) => {
      watchers.add(told);
      return () => void watchers.delete(told);
   };
   const use = <U>(pick: (now: T) => U) => useSyncExternalStore(watch, () => pick(now));
   const setState = (more: Partial<T> | ((now: T) => Partial<T>), whole?: true) => {
      now = { ...(whole ? ({} as T) : now), ...(typeof more === 'function' ? more(now) : more) };
      watchers.forEach((told) => told());
   };
   return Object.assign(use, { getState: () => now, setState, subscribe: watch });
}

export const useApp = { getState: () => ({ lang: language() }) };
export const crypto = { randomUUID: newOnce };
// The computer's words already come in the app's language. VI: Lời của máy tính tới đây đã theo ngôn ngữ của app.
export class RequestFailed extends Error {
   failure: { vi?: string; en?: string; detail: string } = { detail: this.message };
}

// A call whose answer got lost is asked for again as the same one, once the computer is back: it was done, or goes on there. An agent has five
// minutes to answer, so past this nothing is to come. VI: Lệnh bị mất câu trả lời thì được hỏi lại vẫn là chính nó, khi máy tính có lại: nó đã làm xong,
// VI: hoặc đang làm tiếp ở đó. Agent có năm phút để trả lời, nên quá mức này thì không còn gì để chờ.
const PATIENCE = 6 * 60_000;
async function surely<T>(hostId: string, method: string, ...args: unknown[]) {
   const [once, until] = [newOnce(), Date.now() + PATIENCE];
   for (;;) {
      try {
         return await callOnce<T>(hostId, once, method, ...args);
      } catch (cause) {
         const online = () => getState().status[hostId] === 'online';
         if (!(cause instanceof LostAnswer) && online()) throw cause;
         do {
            if (Date.now() > until) throw cause;
            await new Promise((resolve) => setTimeout(resolve, 1000));
         } while (!online());
      }
   }
}

type Wish = { agent: Builder; words: string; guides: boolean; lang: keyof Words; talk: string[]; flow?: Flow; draft?: Flow };
const asked = new Map<string, string>();
export const api = {
   flows: {
      saved: (place: string, lang: keyof Words) => {
         const [hostId, worktreeId] = split(place);
         return call<{ flows: Flow[]; rev: number; note?: Words; pm?: Pm }>(hostId, 'mobile.flows', worktreeId, lang);
      },
      // The PM is set on the computer only: a phone never sends it, and the computer keeps the one it has. VI: PM chỉ đặt trên máy tính: điện thoại
      // VI: không bao giờ gửi, và máy tính giữ cái đang có.
      save: (place: string, flows: Flow[], rev: number, _pm?: Pm) => {
         const [hostId, worktreeId] = split(place);
         return surely<{ rev: number }>(hostId, 'mobile.saveFlows', worktreeId, flows, rev);
      },
      build: (id: string, place: string, wish: Wish) => {
         const [hostId, worktreeId] = split(place);
         asked.set(id, hostId);
         return surely<Proposal>(hostId, 'mobile.buildFlow', id, worktreeId, wish).finally(() => asked.delete(id));
      },
      stopBuild: (id: string) => call<void>(asked.get(id) ?? '', 'mobile.stopFlowBuild', id),
   },
   // Computers differ in what their agents offer. VI: Mỗi máy tính có thể có danh sách model khác nhau.
   models: async (agent: AgentId) => {
      const [hostId, id] = split(agent);
      const found = await call<{ models: ChatModel[]; tiers?: Partial<Record<'cheap' | 'good' | 'strong' | 'strongest', string>> } | null>(hostId, 'mobile.flowModels', id);
      return found ? [found] : [];
   },
};
