// A chat with an agent the person added (custom-agent.ts), on the engine Antigravity and OpenCode use. Flowie knows no
// modes or flags of such an agent, so its permission modes are kept here: the agent asks, and Flowie shows the question or,
// in a mode the person picked for that, allows it.
// VI: Chat với agent người dùng tự thêm (custom-agent.ts), chạy trên engine của Antigravity và OpenCode. Flowie không biết mode
// VI: hay cờ nào của agent này, nên chế độ quyền được giữ ở đây: agent hỏi, và Flowie hiện câu hỏi hoặc, trong chế độ người
// VI: dùng đã chọn cho việc đó, cho phép luôn.
import { lstatSync, realpathSync } from 'node:fs';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { findNamed } from './agent-path';
import { acpCommand, type AcpDialect } from './chat-antigravity';
import { commandWords, type CustomAgent } from './custom-agent';
import type { AgentInfo, ChatPermissionMode } from './types';

type Json = Record<string, unknown>;

// Whether a file is in the folder, following links, and is not one of git's own, whose hooks run programs.
// VI: File có nằm trong thư mục không, có đi theo link, và không phải file của chính git, nơi hook chạy chương trình.
export function inFolder(folder: string, file: string) {
   let at = resolve(folder, file);
   let rest = '';
   for (;;) {
      try {
         const from = relative(realpathSync(folder), resolve(realpathSync(at), rest));
         return !!from && !isAbsolute(from) && from.split(sep)[0] !== '..' && !from.split(sep).some((part) => part.toLowerCase() === '.git');
      } catch {
         // Not there yet, so its folder decides; a link that leads nowhere is refused, for the write would follow it.
         // VI: Chưa có, nên xét thư mục chứa nó; link không dẫn tới đâu thì bị từ chối, vì lệnh ghi sẽ đi theo nó.
         if (lstatSync(at, { throwIfNoEntry: false })) return false;
         if (dirname(at) === at) return false;
         rest = rest ? `${relative(dirname(at), at)}${sep}${rest}` : relative(dirname(at), at);
         at = dirname(at);
      }
   }
}

// Accept edits allows a request to edit files when it names them and all are in the worktree; Full access allows all.
// VI: Accept edits cho phép yêu cầu sửa file khi nó nêu tên file và tất cả nằm trong worktree; Full access cho phép hết.
export function acpAllows(mode: ChatPermissionMode, call: Json, cwd: string) {
   if (mode === 'bypassPermissions') return true;
   if (mode !== 'acceptEdits') return false;
   const parts = Array.isArray(call.content) ? (call.content as Json[]) : [];
   const diffs = parts.filter(({ type }) => type === 'diff');
   if (call.kind !== 'edit' && !(call.kind === undefined && diffs.length)) return false;
   const files = [...diffs, ...(Array.isArray(call.locations) ? (call.locations as Json[]) : [])].map(({ path }) => path);
   return files.length > 0 && files.every((file) => typeof file === 'string' && !!file && inFolder(cwd, file));
}

export function customDialect({ name, command }: CustomAgent): AcpDialect {
   const [program, ...args] = commandWords(command) ?? [''];
   return {
      name,
      signIn: program,
      launch: (_cwd, _mode, extra) => acpCommand(() => findNamed(program, name), args, extra),
      launchKey: () => '',
      modes: { default: '', acceptEdits: '', auto: '', plan: '', bypassPermissions: '' },
      allows: acpAllows,
      forgets: true,
   };
}

// The added agents as the interface lists agents: installed when the program of their command is found. None is run to ask.
// VI: Các agent tự thêm như cách giao diện liệt kê agent: đã cài khi tìm thấy chương trình trong lệnh. Không chạy agent nào để hỏi.
export const customInfos = (agents: CustomAgent[]): Promise<AgentInfo[]> =>
   Promise.all(
      agents.map(async ({ id, name, command }) => ({
         id,
         name,
         chat: 'acp' as const,
         install: { url: '', command },
         update: '',
         installed: await findNamed(commandWords(command)?.[0] ?? '', name).then(
            () => true,
            () => false
         ),
      }))
   );
