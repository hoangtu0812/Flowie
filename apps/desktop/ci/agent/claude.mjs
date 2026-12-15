// Stands in for Claude Code. `missing` beside it says which of its checks fails.
// VI: Đóng vai Claude Code. File `missing` cạnh nó cho biết lần kiểm tra nào phải hỏng.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const args = process.argv.slice(2);
const file = join(import.meta.dirname, 'missing');
const missing = existsSync(file) ? readFileSync(file, 'utf8') : '';
const check = { '--version': 'program', 'auth': 'sign-in', 'mcp': 'flowie' }[args[0]];
if (check) process.exit(missing === check ? 1 : 0);

const say = (state) => process.stdout.write(`\x1b]7501;state=${state}:app=claude-code\x1b\\`);
process.stdin.setRawMode(true);
process.stdout.write(`asked <${args.join('|')}>\r\n\x1b]7501;?\x1b\\`);
process.stdin.setEncoding('utf8');
// Keys pressed right after each other may arrive together.
// VI: Các phím nhấn liền nhau có thể tới cùng một lúc.
process.stdin.on('data', (text) => (/^[wbdc123]+$/.test(text) ? [...text] : [text]).forEach(take));

function take(text) {
   if (text.includes('7501;?:states=')) process.stdout.write('supported\r\n');
   const state = { w: 'working', b: 'blocked', d: 'done', c: 'clear' }[text];
   const title = { 1: '✳ Claude Code', 2: '◐ Task', 3: '✳ Task' }[text];
   if (state) say(state);
   else if (title) process.stdout.write(`\x1b]0;${title}\x07`);
   else if (text === 'q') {
      say('clear');
      process.stdout.write('\x1b]0;\x07');
      process.exit();
   } else process.stdout.write(`key ${JSON.stringify(text)}\r\n`);
}
