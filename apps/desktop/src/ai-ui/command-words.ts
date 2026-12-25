// What a terminal's command is called and how it reads to an agent. No Node or DOM here: the tests load it too.
// VI: Lệnh của terminal được gọi tên thế nào và viết cho agent ra sao. Không có Node hay DOM: test cũng nạp file này.
import { fenced } from '../ai/quote';

// The command in "C;cmdline=…" (as it is, from zsh) or "C;cmdline_url=…" (percent-encoded, from PowerShell), on one line.
// VI: Lệnh trong "C;cmdline=…" (nguyên văn, từ zsh) hoặc "C;cmdline_url=…" (mã hoá phần trăm, từ PowerShell), trên một dòng.
export function readCommand(said: string) {
   const [, coded, text = ''] = /;cmdline(_url)?=(.*)$/s.exec(said) ?? [];
   let plain = text;
   try {
      if (coded) plain = decodeURIComponent(text);
   } catch {
      // Cut in the middle of a letter: shown as it came. VI: Bị cắt giữa một chữ: hiện nguyên như nhận được.
   }
   return plain.replace(/[\s\p{Cc}]+/gu, ' ').trim();
}

// How it ended in a word: nothing when all went well, and Ctrl C, which the person pressed, is not a failure. Windows gives a
// crashed program a negative number, known by its hexadecimal form.
// VI: Kết thúc ra sao, trong một từ: êm xuôi thì không ghi gì, và Ctrl C do người dùng bấm thì không phải lỗi. Windows trả số âm
// VI: cho chương trình bị sập, vốn được biết tới ở dạng thập lục phân.
export const stopped = (code = 0) => code === 130 || code === -1073741510;
export const codeWords = (code = 0) => (!code ? '' : stopped(code) ? '^C' : code < 0 ? `0x${(code >>> 0).toString(16).toUpperCase()}` : String(code));

// The end is what tells what went wrong. VI: Phần cuối mới cho biết sai ở đâu.
const MOST_LINES = 200;
const MOST_LETTERS = 20_000;
export function commandForAgent(text: string, code: number | undefined, output: string, vietnamese: boolean) {
   const lines = output.split('\n');
   const kept = lines.slice(-MOST_LINES).join('\n').slice(-MOST_LETTERS);
   const cut = kept.length < output.length ? (vietnamese ? ', phần cuối của kết quả' : ', the end of its output') : '';
   const ended = stopped(code) ? (vietnamese ? 'bị dừng bằng Ctrl C' : 'stopped with Ctrl C') : code ? (vietnamese ? `lỗi, mã ${codeWords(code)}` : `failed with code ${codeWords(code)}`) : vietnamese ? 'chạy xong' : 'succeeded';
   return `${vietnamese ? 'Lệnh trong terminal' : 'Terminal command'} (${ended}${cut}):\n${fenced(`$ ${text}\n${kept}`.trimEnd())}\n`;
}
