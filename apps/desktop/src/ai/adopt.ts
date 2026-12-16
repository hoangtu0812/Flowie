// "Continue in chat", after Orca's native-chat conversation adoption: a Claude Code session that ran in a
// terminal shows in the native chat as it was said. Claude Code's transcript (JSON lines) gives the
// person's messages and the agent's text; tool calls, tool results and Claude Code's own command lines are
// left out. Only the end of a long transcript is read.
// VI: "Continue in chat", theo việc nhận cuộc trò chuyện vào chat native của Orca: phiên Claude Code đã chạy trong
// VI: terminal hiện trong chat native như đã nói. Transcript của Claude Code (các dòng JSON) cho tin nhắn của người
// VI: dùng và chữ của agent; lời gọi tool, kết quả tool và dòng lệnh nội bộ của Claude Code bị bỏ. Transcript dài
// VI: thì chỉ đọc phần cuối.
import { randomUUID } from 'node:crypto';
import { closeSync, openSync, readSync, statSync } from 'node:fs';
import type { ChatRecord } from './types';

const MOST_BYTES = 4 * 1024 * 1024;
const MOST_RECORDS = 200;

function tail(file: string) {
   const size = statSync(file).size;
   const start = Math.max(0, size - MOST_BYTES);
   const buffer = Buffer.alloc(size - start);
   const handle = openSync(file, 'r');
   try {
      readSync(handle, buffer, 0, buffer.length, start);
   } finally {
      closeSync(handle);
   }
   const text = buffer.toString('utf8');
   // A cut first line is not JSON. VI: Dòng đầu bị cắt không phải JSON.
   return start ? text.slice(text.indexOf('\n') + 1) : text;
}

const textOf = (content: unknown) =>
   typeof content === 'string'
      ? content
      : Array.isArray(content)
        ? content
             .filter((block) => block?.type === 'text' && typeof block.text === 'string')
             .map((block) => block.text as string)
             .join('\n')
        : '';

export function claudeTranscript(file: string): ChatRecord[] {
   if (!/\.jsonl$/i.test(file)) return [];
   let text: string;
   try {
      text = tail(file);
   } catch {
      return [];
   }
   const records: ChatRecord[] = [];
   for (const line of text.split('\n')) {
      let entry: { type?: string; isMeta?: boolean; isSidechain?: boolean; timestamp?: string; message?: { content?: unknown } };
      try {
         entry = JSON.parse(line);
      } catch {
         continue;
      }
      if (entry.isMeta || entry.isSidechain) continue;
      const said = textOf(entry.message?.content).trim();
      // Claude Code's own command and output lines start with a tag. VI: Dòng lệnh và output nội bộ của Claude Code bắt đầu bằng thẻ.
      if (!said || said.startsWith('<')) continue;
      if (entry.type === 'user') {
         const at = Date.parse(entry.timestamp ?? '') || Date.now();
         records.push({ kind: 'user', id: randomUUID(), text: said, at });
      } else if (entry.type === 'assistant') {
         records.push({ kind: 'text', id: randomUUID(), text: said, done: true });
      }
   }
   return records.slice(-MOST_RECORDS);
}
