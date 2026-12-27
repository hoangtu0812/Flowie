// A command of a terminal as it is written for an agent, as Desktop does (ai-ui/command-words.ts). Here the start of a long output stays
// too, since the person cannot scroll through all of it on a phone to see what was left out.
// VI: Một lệnh trong terminal khi viết cho agent, như Desktop (ai-ui/command-words.ts). Ở đây phần đầu của output dài cũng được giữ, vì
// VI: trên điện thoại khó cuộn hết để biết phần nào đã bị bỏ.
import { t } from './words.ts';

export type Ran = { text: string; output: string; ended: 'done' | 'failed' | 'stopped'; code: string; time: string; idle: boolean };

const MOST_LETTERS = 12_000;
// PowerShell reports only the first 300 letters of a command, and what it leaves out could change what the rest does.
// shortcut: bash and zsh report several lines as one, so those run again as one line; tell them apart when the shell can say so.
// VI: PowerShell chỉ báo 300 ký tự đầu của lệnh, và phần bị bỏ có thể làm đổi việc mà phần còn lại làm.
// VI: shortcut: bash và zsh báo nhiều dòng thành một, nên khi chạy lại sẽ là một dòng; phân biệt khi shell cho biết được.
const MOST_REPORTED = 300;
export const canRunAgain = ({ text }: Ran) => !!text && text.length < MOST_REPORTED && !/[\r\n]/.test(text);

// The fence is longer than any run of backticks inside. VI: Rào dài hơn mọi chuỗi backtick bên trong.
export function fenced(words: string) {
   const fence = '`'.repeat(Math.max(2, ...[...words.matchAll(/`+/g)].map(([run]) => run.length)) + 1);
   return `${fence}\n${words}\n${fence}\n`;
}

export function forAgent({ text, output, ended, code }: Ran) {
   const middle = output.length - MOST_LETTERS;
   const kept = middle > 0 ? `${output.slice(0, MOST_LETTERS / 4)}\n[… ${t('{0} characters left out here', middle)} …]\n${output.slice(-(MOST_LETTERS * 3) / 4)}` : output;
   const how = ended === 'stopped' ? t('stopped with Ctrl C') : ended === 'failed' ? t('failed with code {0}', code) : t('succeeded');
   return `${t('Terminal command')} (${how}):\n${fenced(`$ ${text}\n${kept}`.trimEnd())}`;
}
