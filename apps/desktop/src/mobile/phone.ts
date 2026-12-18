// What a paired phone may do beyond the app's own methods, each narrowed to what the phone's screens need:
// list and read the files of a worktree or a bot's home without leaving it, start a bot's chat with the bot's
// agent, and create or switch an automation without reading or rewriting its prompt.
// VI: Những gì điện thoại đã ghép đôi được làm ngoài các method của app, mỗi việc thu hẹp đúng mức màn điện thoại cần:
// VI: liệt kê và đọc file của worktree hay nhà của bot mà không ra ngoài, mở chat của bot bằng agent của bot, và tạo hoặc
// VI: bật tắt automation mà không đọc hay viết lại prompt của nó.
import type { Dirent } from 'node:fs';
import { readdir, realpath } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { git, Problem } from '../ai/git';
import type { Bots } from '../ai/bots';
import { readWorktreeFile } from '../ai/source';

// A folder that is not a git repository is walked at most this far, so a huge home never stalls the daemon.
// VI: Thư mục không phải git repository chỉ được duyệt tới mức này, để thư mục nhà quá lớn không làm daemon đứng.
const MOST_WALKED = 5000;
const DEEPEST = 8;

// Files that usually hold secrets are never listed or read on a phone: .env files (their .example, .sample and
// .template stay), keys and certificate stores, SSH keys, and the npm and netrc login files.
// VI: File thường chứa bí mật không bao giờ được liệt kê hay đọc trên điện thoại: file .env (giữ lại .example, .sample và
// VI: .template), khoá và kho chứng thư, khoá SSH, và file đăng nhập npm, netrc.
const SECRET = /(^|\/)(\.env(\.(?!example$|sample$|template$)[^/]*)?|[^/]*\.(pem|key|p12|pfx|jks|keystore)|id_(rsa|dsa|ecdsa|ed25519)[^/]*|\.npmrc|\.netrc|_netrc)$/i;
export const isSecret = (file: string) => SECRET.test(file.replaceAll('\\', '/'));

// The files of a root a phone may name: git's tracked and untracked ones (ignored left out), or in a folder that
// is not a repository a bounded walk that skips hidden entries and never follows a link out of it. The first 50
// whose path contains `query`, any case.
// VI: Các file của một thư mục gốc mà điện thoại được nêu: file git theo dõi và chưa theo dõi (bỏ file ignore), hoặc với
// VI: thư mục không phải repository là một lượt duyệt có giới hạn, bỏ mục ẩn và không theo liên kết ra ngoài. 50 file đầu
// VI: có đường dẫn chứa `query`, không phân biệt hoa thường.
export async function phoneFiles(root: string, query: string) {
   const words = query.toLowerCase();
   const listed = await git(root, 'ls-files', '-co', '--exclude-standard', '-z')
      .then((out) => out.split('\0').filter(Boolean))
      .catch(() => walk(root));
   return listed.filter((file) => !isSecret(file) && file.toLowerCase().includes(words)).slice(0, 50);
}

async function walk(root: string) {
   const found: string[] = [];
   let seen = 0;
   const visit = async (folder: string, depth: number) => {
      let entries: Dirent[];
      try {
         entries = await readdir(join(root, folder), { withFileTypes: true });
      } catch {
         return;
      }
      for (const entry of entries) {
         if (++seen > MOST_WALKED) return;
         if (entry.name.startsWith('.') || entry.isSymbolicLink()) continue;
         const path = folder ? `${folder}/${entry.name}` : entry.name;
         if (entry.isFile()) found.push(path);
         else if (entry.isDirectory() && depth < DEEPEST) await visit(path, depth + 1);
      }
   };
   await visit('', 0);
   return found;
}

// A file's text, only when the file and whatever links lead to stay inside the root (a symlink or junction out
// of it is refused); Desktop's reader then refuses binary files and files over 1 MB.
// VI: Nội dung file, chỉ khi file và mọi liên kết dẫn tới đều nằm trong thư mục gốc (symlink hay junction ra ngoài bị từ
// VI: chối); trình đọc của Desktop sau đó từ chối file nhị phân và file lớn hơn 1 MB.
export async function phoneRead(root: string, file: string) {
   const outside = () => new Problem('File này nằm ngoài worktree.', 'This file is outside the worktree.');
   const full = resolve(root, file);
   const away = relative(root, full);
   if (!file || away.startsWith('..') || isAbsolute(away)) throw outside();
   if (isSecret(away)) throw new Problem('File này có thể chứa bí mật, không mở trên điện thoại.', 'This file may hold secrets and is not opened on a phone.');
   const [realRoot, realFile] = await Promise.all([realpath(root), realpath(full).catch(() => full)]);
   const really = relative(realRoot, realFile);
   if (really.startsWith('..') || isAbsolute(really)) throw outside();
   // A link with a harmless name may lead to a secret inside the root. VI: Liên kết có tên vô hại có thể dẫn tới file bí mật trong thư mục gốc.
   if (isSecret(really)) throw new Problem('File này có thể chứa bí mật, không mở trên điện thoại.', 'This file may hold secrets and is not opened on a phone.');
   return readWorktreeFile(root, file);
}

// A new chat of a bot, opened on the computer with the bot's agent, model and effort before the phone opens it.
// VI: Chat mới của bot, được mở trên máy với agent, model và effort của bot trước khi điện thoại mở nó.
export async function phoneNewChat(bots: Pick<Bots, 'startChat'>, botId: unknown) {
   const chat = await bots.startChat(String(botId), 'Chat');
   return { chatId: chat.chatId };
}

const EVERY = new Set(['daily', 'weekdays', 'hourly']);

// An automation made from the phone's form: a name, a prompt and one of three schedules, nothing else; the answer
// carries only its id.
// VI: Automation tạo từ form của điện thoại: tên, prompt và một trong ba lịch, không gì khác; câu trả lời chỉ có id.
export function phoneCreateAutomation(bots: Pick<Bots, 'createAutomation'>, botId: unknown, given: unknown) {
   const form = (given ?? {}) as Record<string, unknown>;
   const every = String(form.every ?? '');
   if (!EVERY.has(every)) throw new Problem('Lịch không hợp lệ.', 'The schedule is not valid.');
   const { id } = bots.createAutomation(String(botId), {
      name: form.name,
      prompt: form.prompt,
      every,
      time: typeof form.time === 'string' ? form.time : undefined,
      minute: 0,
   });
   return { id };
}

// Turns an automation on or off, and nothing else; the answer has no prompt.
// VI: Bật hoặc tắt một automation, không làm gì khác; câu trả lời không có prompt.
export function phoneSetAutomation(bots: Pick<Bots, 'updateAutomation'>, id: unknown, enabled: unknown) {
   if (typeof enabled !== 'boolean') throw new Problem('Giá trị bật tắt không hợp lệ.', 'On or off must be true or false.');
   const automation = bots.updateAutomation(String(id), { enabled });
   return { id: automation.id, enabled: automation.enabled, nextRunAt: automation.nextRunAt };
}
