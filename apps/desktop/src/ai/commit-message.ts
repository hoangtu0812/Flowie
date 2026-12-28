// "Generate" in Source Control, after Orca's commit message generation: the default agent (Claude Code or
// Codex), run once with no tools, writes a commit message from the diff that would be committed (staged
// changes, or every change when nothing is staged). The diff goes through stdin or a prompt, never a shell.
// VI: "Generate" trong Source Control, theo tính năng sinh commit message của Orca: agent mặc định (Claude Code hoặc
// VI: Codex), chạy một lần không có tool, viết commit message từ diff sẽ được commit (phần đã stage, hoặc mọi thay
// VI: đổi khi chưa stage gì). Diff đi qua stdin hoặc prompt, không bao giờ qua shell.
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { findClaude, findCodex } from './agent-path';
import { git, Problem } from './git';
import { nodeOn } from './node-path';
import { stopTree } from './process-tree';

const MOST_DIFF = 30_000;
const ASK =
   'Write a git commit message for the diff below. First line: an imperative summary under 72 characters. ' +
   'Then, only if useful, an empty line and up to five short lines starting with "- ". ' +
   'Reply with the message only, without code fences or quotes.';

// The changes the commit would take. VI: Những thay đổi mà commit sẽ lấy.
export async function diffToCommit(root: string) {
   const staged = await git(root, 'diff', '--cached', '--stat', '--patch');
   const diff = staged.trim() ? staged : await git(root, 'diff', '--stat', '--patch');
   const untracked = (await git(root, 'ls-files', '--others', '--exclude-standard')).trim();
   const text = `${diff}${untracked && !staged.trim() ? `\nNew files:\n${untracked}` : ''}`.trim();
   if (!text) throw new Problem('Không có thay đổi nào để viết commit.', 'There are no changes to describe.');
   return text.length > MOST_DIFF ? `${text.slice(0, MOST_DIFF)}\n… (diff cut)` : text;
}

// Runs an agent for one answer, stopped after `limit` or by `signal`. VI: Chạy agent lấy một câu trả lời, dừng sau `limit` hoặc theo `signal`.
export function runOnce(program: string, args: string[], cwd: string, input: string, { limit = 120_000, signal }: { limit?: number; signal?: AbortSignal } = {}) {
   const js = /\.[cm]?js$/i.test(program);
   return new Promise<string>((resolve, reject) => {
      const child = spawn(js ? nodeOn() : program, js ? [program, ...args] : args, {
         cwd,
         windowsHide: true,
         env: { ...process.env, CLAUDECODE: '' },
      });
      let out = '';
      let err = '';
      const stop = () => stopTree(child);
      const timer = setTimeout(stop, limit);
      signal?.addEventListener('abort', stop, { once: true });
      if (signal?.aborted) stop();
      // Decoded as a stream, so a letter cut between two chunks stays whole. VI: Giải mã theo luồng, nên chữ bị cắt giữa hai phần vẫn nguyên.
      child.stdout.setEncoding('utf8').on('data', (chunk: string) => (out += chunk));
      child.stderr.setEncoding('utf8').on('data', (chunk: string) => (err += chunk));
      child.on('error', reject);
      // Gone before it read everything: its exit says why. VI: Thoát trước khi đọc hết: mã thoát cho biết lý do.
      child.stdin.on('error', () => {});
      child.on('close', (code) => {
         clearTimeout(timer);
         signal?.removeEventListener('abort', stop);
         if (code === 0) resolve(out);
         else {
            // The line that names the error, when there is one: a usage text may follow it. VI: Dòng nêu lỗi, nếu có: sau nó có thể là đoạn hướng dẫn dùng lệnh.
            const lines = err.trim().split(/\r?\n/);
            reject(new Error(lines.find((one) => /^error:/i.test(one)) ?? (lines.slice(-2).join(' ') || `exit ${code}`)));
         }
      });
      child.stdin.end(input);
   });
}

const clean = (text: string) =>
   text
      .replace(/^```[a-z]*\n?|```\s*$/gm, '')
      .replace(/^["']|["']$/g, '')
      .trim();

export async function commitMessage(root: string, agent: 'claude' | 'codex' | string) {
   const diff = await diffToCommit(root);
   try {
      if (agent === 'codex') {
         const folder = mkdtempSync(join(tmpdir(), 'flowie-commit-'));
         try {
            const file = join(folder, 'message.txt');
            await runOnce(
               await findCodex(),
               ['exec', '--skip-git-repo-check', '--sandbox', 'read-only', '--output-last-message', file, '-'],
               root,
               `${ASK}\n\n${diff}`
            );
            return clean(readFileSync(file, 'utf8'));
         } finally {
            rmSync(folder, { recursive: true, force: true });
         }
      }
      return clean(await runOnce(await findClaude(), ['-p', ASK, '--output-format', 'text', '--tools', ''], root, diff));
   } catch (cause) {
      if (cause instanceof Problem) throw cause;
      throw new Problem(
         `Không viết được commit message: ${(cause as Error).message}`,
         `Could not write a commit message: ${(cause as Error).message}`
      );
   }
}
