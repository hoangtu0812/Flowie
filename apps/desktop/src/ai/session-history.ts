// Agent session history, after Orca's Agent Session History (AiVaultPanel): the Claude Code and Codex
// sessions this computer keeps, read from their own files (~/.claude/projects/*/<id>.jsonl and
// ~/.codex/sessions/**/rollout-*.jsonl) and never written. Session files only grow, so each one is read
// from where the last reading stopped; a session of thousands of messages is read once. Only the lines
// that carry what the panel shows (the person's prompts, the agent's text, the model, the folder and
// branch, a title) are parsed. Antigravity keeps its conversations in SQLite and is not read yet.
// VI: Lịch sử phiên agent, theo Agent Session History (AiVaultPanel) của Orca: các phiên Claude Code và Codex máy này
// VI: giữ, đọc từ chính file của chúng (~/.claude/projects/*/<id>.jsonl và ~/.codex/sessions/**/rollout-*.jsonl), không bao
// VI: giờ ghi. File phiên chỉ dài thêm, nên mỗi file được đọc tiếp từ chỗ lần trước dừng; phiên hàng nghìn tin nhắn chỉ
// VI: đọc một lần. Chỉ parse các dòng chứa thứ panel hiện (prompt của người dùng, chữ của agent, model, thư mục và nhánh,
// VI: tiêu đề). Antigravity giữ cuộc trò chuyện trong SQLite nên chưa đọc.
import { closeSync, existsSync, openSync, readdirSync, readSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import type { ChatRecord } from './types';

export type HistoryAgent = 'claude' | 'codex';
export type HistorySession = {
   key: string;
   agent: HistoryAgent;
   sessionId: string;
   file: string;
   cwd?: string;
   branch?: string;
   model?: string;
   title: string;
   firstPrompt: string;
   lastText: string;
   latest: string[];
   messages: number;
   subagents: number;
   startedAt: number;
   updatedAt: number;
};

// How much of each is kept. VI: Giữ lại bao nhiêu cho mỗi thứ.
const MOST_SESSIONS = 400;
const MOST_TURN = 600;
const MOST_PROMPT = 2000;
const CHUNK = 4 * 1024 * 1024;

type Reading = HistorySession & { offset: number; size: number; mtime: number; rest: string; prompts: string };
const readings = new Map<string, Reading>();

const homeOf = () => process.env.FLOWIE_HISTORY_HOME || homedir();

// What a person typed, without the wrappers agents add around it. VI: Những gì người dùng gõ, bỏ phần agent bọc quanh.
export const plainPrompt = (text: string) => {
   const trimmed = text.trim();
   if (!trimmed || trimmed.startsWith('<') || trimmed.startsWith('# AGENTS.md') || trimmed.startsWith('Caveat:')) return '';
   return trimmed;
};

const textOf = (content: unknown): string =>
   typeof content === 'string'
      ? content
      : Array.isArray(content)
        ? content
             .filter((block) => block && (block.type === 'text' || block.type === 'input_text' || block.type === 'output_text') && typeof block.text === 'string')
             .map((block) => block.text as string)
             .join('\n')
        : '';

function said(reading: Reading, who: 'user' | 'agent', text: string, at?: number) {
   const words = text.trim();
   if (!words) return;
   reading.messages += 1;
   if (at && !reading.startedAt) reading.startedAt = at;
   if (who === 'user') {
      if (!reading.firstPrompt) {
         reading.firstPrompt = words.slice(0, MOST_PROMPT);
         if (!reading.title) reading.title = words.replace(/\s+/g, ' ').slice(0, 120);
      }
      if (reading.prompts.length < 20_000) reading.prompts += `\n${words.slice(0, 2000)}`;
   } else {
      reading.lastText = words.replace(/\s+/g, ' ').slice(0, 300);
      reading.latest = [...reading.latest, words.slice(0, MOST_TURN)].slice(-3);
   }
}

function claudeLine(reading: Reading, line: string) {
   if (!/"type":"(user|assistant|custom-title|summary)"/.test(line)) return;
   let entry: Record<string, any>;
   try {
      entry = JSON.parse(line);
   } catch {
      return;
   }
   if (entry.type === 'custom-title' && typeof entry.customTitle === 'string') return void (reading.title = entry.customTitle.slice(0, 120));
   if (entry.type === 'summary' && typeof entry.summary === 'string') return void (reading.title ||= entry.summary.slice(0, 120));
   if (entry.isMeta || entry.isSidechain) return;
   if (typeof entry.cwd === 'string') reading.cwd = entry.cwd;
   if (typeof entry.gitBranch === 'string' && entry.gitBranch) reading.branch = entry.gitBranch;
   const at = Date.parse(entry.timestamp ?? '') || undefined;
   if (entry.type === 'user') said(reading, 'user', plainPrompt(textOf(entry.message?.content)), at);
   else if (entry.type === 'assistant') {
      if (typeof entry.message?.model === 'string' && !entry.message.model.startsWith('<')) reading.model = entry.message.model;
      said(reading, 'agent', textOf(entry.message?.content), at);
   }
}

function codexLine(reading: Reading, line: string) {
   if (!/"type":"(session_meta|turn_context|response_item)"/.test(line)) return;
   let entry: Record<string, any>;
   try {
      entry = JSON.parse(line);
   } catch {
      return;
   }
   const payload = entry.payload ?? {};
   const at = Date.parse(entry.timestamp ?? '') || undefined;
   if (entry.type === 'session_meta') {
      if (typeof payload.id === 'string') reading.sessionId = payload.id;
      if (typeof payload.cwd === 'string') reading.cwd = payload.cwd;
      if (typeof payload.git?.branch === 'string') reading.branch = payload.git.branch;
      reading.startedAt ||= Date.parse(payload.timestamp ?? '') || 0;
   } else if (entry.type === 'turn_context') {
      if (typeof payload.model === 'string') reading.model = payload.model;
      if (typeof payload.cwd === 'string') reading.cwd = payload.cwd;
   } else if (payload.type === 'message') {
      if (payload.role === 'user') said(reading, 'user', plainPrompt(textOf(payload.content)), at);
      else if (payload.role === 'assistant') said(reading, 'agent', textOf(payload.content), at);
   }
}

// Reads what was added to a session file since last time. VI: Đọc phần mới ghi thêm vào file phiên kể từ lần trước.
function read(file: string, agent: HistoryAgent, sessionId: string, size: number, mtime: number) {
   let reading = readings.get(file);
   if (reading && reading.size === size && reading.mtime === mtime) return reading;
   if (!reading || size < reading.offset) {
      reading = {
         key: `${agent}:${sessionId}`,
         agent,
         sessionId,
         file,
         title: '',
         firstPrompt: '',
         lastText: '',
         latest: [],
         messages: 0,
         subagents: 0,
         startedAt: 0,
         updatedAt: mtime,
         offset: 0,
         size: 0,
         mtime: 0,
         rest: '',
         prompts: '',
      };
      readings.set(file, reading);
   }
   const handle = openSync(file, 'r');
   try {
      const buffer = Buffer.alloc(CHUNK);
      while (reading.offset < size) {
         const got = readSync(handle, buffer, 0, Math.min(CHUNK, size - reading.offset), reading.offset);
         if (!got) break;
         reading.offset += got;
         const lines = (reading.rest + buffer.subarray(0, got).toString('utf8')).split('\n');
         reading.rest = lines.pop() ?? '';
         // A line too long to be a message (a request blob) is dropped. VI: Dòng quá dài để là tin nhắn (blob request) bị bỏ.
         if (reading.rest.length > 8 * 1024 * 1024) reading.rest = '';
         for (const line of lines) (agent === 'claude' ? claudeLine : codexLine)(reading, line);
      }
   } finally {
      closeSync(handle);
   }
   reading.size = size;
   reading.mtime = mtime;
   reading.updatedAt = mtime;
   if (agent === 'claude') {
      const folder = join(file.slice(0, -'.jsonl'.length), 'subagents');
      try {
         reading.subagents = readdirSync(folder).filter((name) => name.endsWith('.jsonl')).length;
      } catch {
         reading.subagents = 0;
      }
   }
   return reading;
}

// Every session file, newest first. VI: Mọi file phiên, mới nhất trước.
function files() {
   const found: { file: string; agent: HistoryAgent; sessionId: string; size: number; mtime: number }[] = [];
   const add = (file: string, agent: HistoryAgent, sessionId: string) => {
      try {
         const stat = statSync(file);
         found.push({ file, agent, sessionId, size: stat.size, mtime: stat.mtimeMs });
      } catch {
         // Gone meanwhile. VI: Đã mất trong lúc đó.
      }
   };
   const claude = join(homeOf(), '.claude', 'projects');
   if (existsSync(claude)) {
      for (const project of readdirSync(claude, { withFileTypes: true })) {
         if (!project.isDirectory()) continue;
         for (const name of readdirSync(join(claude, project.name))) {
            if (/^[0-9a-f-]{36}\.jsonl$/i.test(name)) add(join(claude, project.name, name), 'claude', name.slice(0, -6));
         }
      }
   }
   const walk = (folder: string, depth: number) => {
      let entries;
      try {
         entries = readdirSync(folder, { withFileTypes: true });
      } catch {
         return;
      }
      for (const entry of entries) {
         const path = join(folder, entry.name);
         if (entry.isDirectory() && depth < 4) walk(path, depth + 1);
         else if (/^rollout-.*\.jsonl$/.test(entry.name)) {
            add(path, 'codex', /([0-9a-f]{8}-[0-9a-f-]{27,})\.jsonl$/i.exec(entry.name)?.[1] ?? basename(entry.name, '.jsonl'));
         }
      }
   };
   walk(join(homeOf(), '.codex', 'sessions'), 0);
   return found.sort((a, b) => b.mtime - a.mtime).slice(0, MOST_SESSIONS);
}

// The sessions, newest first; those with nothing said are left out. VI: Các phiên, mới nhất trước; phiên chưa nói gì bị bỏ.
export function listSessions(): (HistorySession & { search: string })[] {
   return files()
      .map(({ file, agent, sessionId, size, mtime }) => {
         try {
            return read(file, agent, sessionId, size, mtime);
         } catch {
            return undefined;
         }
      })
      .filter((one): one is Reading => !!one && one.messages > 0)
      .map(({ offset: _o, size: _s, mtime: _m, rest: _r, prompts, ...session }) => ({
         ...session,
         title: session.title || session.lastText.slice(0, 120) || session.sessionId,
         search: `${session.title}\n${prompts}\n${session.latest.join('\n')}`.toLowerCase(),
      }));
}

export function sessionByKey(key: string) {
   return [...readings.values()].find((one) => one.key === key);
}

// What was said in a session, as chat records for a chat that takes it over (at most the last 200).
// VI: Những gì đã nói trong phiên, thành bản ghi chat cho chat nhận nó (tối đa 200 cái cuối).
export function transcriptOf(session: HistorySession): ChatRecord[] {
   const records: ChatRecord[] = [];
   const keep = (who: 'user' | 'agent', text: string, at?: number) => {
      if (!text.trim()) return;
      records.push(
         who === 'user'
            ? { kind: 'user', id: randomUUID(), text: text.trim(), at: at ?? Date.now() }
            : { kind: 'text', id: randomUUID(), text: text.trim(), done: true }
      );
   };
   const handle = openSync(session.file, 'r');
   try {
      const size = statSync(session.file).size;
      const start = Math.max(0, size - 16 * CHUNK);
      const buffer = Buffer.alloc(size - start);
      readSync(handle, buffer, 0, buffer.length, start);
      const lines = buffer.toString('utf8').split('\n').slice(start ? 1 : 0);
      for (const line of lines) {
         if (session.agent === 'claude') {
            if (!/"type":"(user|assistant)"/.test(line)) continue;
            try {
               const entry = JSON.parse(line);
               if (entry.isMeta || entry.isSidechain) continue;
               if (entry.type === 'user') keep('user', plainPrompt(textOf(entry.message?.content)), Date.parse(entry.timestamp ?? '') || undefined);
               else keep('agent', textOf(entry.message?.content));
            } catch {
               // A cut line. VI: Dòng bị cắt.
            }
         } else {
            if (!/"type":"response_item"/.test(line)) continue;
            try {
               const payload = JSON.parse(line).payload ?? {};
               if (payload.type !== 'message') continue;
               if (payload.role === 'user') keep('user', plainPrompt(textOf(payload.content)));
               else if (payload.role === 'assistant') keep('agent', textOf(payload.content));
            } catch {
               // A cut line. VI: Dòng bị cắt.
            }
         }
      }
   } finally {
      closeSync(handle);
   }
   return records.slice(-200);
}
