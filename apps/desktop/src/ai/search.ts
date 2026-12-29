// Search in files (DTD-2013): `git grep` over the worktree, tracked and new files, without what git ignores and binary files.
// VI: Tìm trong file (DTD-2013): `git grep` trong worktree, cả file đã theo dõi và file mới, bỏ file git ignore và file nhị phân.
import { spawn } from 'node:child_process';
import { git, gitCommand, Problem } from './git';
import type { FoundLines } from './types';

const MOST_LINES = 1000;
const MOST_TEXT = 300;

// `shown` leaves files out before they count or are kept, such as those a phone may not see.
// VI: `shown` bỏ file ra trước khi được đếm hay giữ lại, như những file điện thoại không được xem.
export async function searchFiles(root: string, query: string, most = MOST_LINES, shown: (path: string) => boolean = () => true): Promise<FoundLines> {
   if (!query.trim()) return { lines: [], more: false };
   const inGit = await git(root, 'rev-parse', '--is-inside-work-tree').then((answer) => answer === 'true', () => false);
   const where = inGit ? ['--untracked'] : ['--no-index', '--exclude-standard'];
   const { program, args, options } = gitCommand(root, ['--no-pager', 'grep', ...where, '-n', '-I', '-i', '-F', '-z', '--no-color', '-e', query]);
   return new Promise((done, fail) => {
      const child = spawn(program, args, { ...options, stdio: ['ignore', 'pipe', 'pipe'] });
      const lines: FoundLines['lines'] = [];
      let rest = '';
      let errors = '';
      child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
         const parts = (rest + chunk).split('\n');
         rest = parts.pop()!;
         for (const part of parts) {
            const [path, line, ...found] = part.split('\0');
            if (!found.length || !shown(path)) continue;
            if (lines.length === most) {
               child.kill();
               return done({ lines, more: true });
            }
            const whole = found.join('\0').replace(/\r$/, '');
            const at = Math.max(0, whole.toLowerCase().indexOf(query.toLowerCase()));
            // A minified file is one long line: the part around the find is enough. VI: File minify là một dòng dài: phần quanh chỗ tìm thấy là đủ.
            const from = whole.length > MOST_TEXT ? Math.max(0, at - 60) : 0;
            lines.push({ path, line: Number(line), column: at + 1, text: whole.slice(from, from + MOST_TEXT) });
         }
      });
      child.stderr.setEncoding('utf8').on('data', (chunk: string) => (errors = (errors + chunk).slice(-2000)));
      child.on('error', (cause: NodeJS.ErrnoException) =>
         fail(cause.code === 'ENOENT' ? new Problem('Máy này chưa cài Git.', 'Git is not installed on this computer.') : cause)
      );
      // 1 means nothing was found. VI: 1 nghĩa là không tìm thấy gì.
      child.on('close', (code) => (code === 0 || code === 1 ? done({ lines, more: false }) : fail(new Error(errors.trim() || `git grep: ${code}`))));
   });
}
