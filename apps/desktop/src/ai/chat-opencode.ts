// OpenCode behind a native chat: one `opencode acp` per chat, spoken to in the Agent Client Protocol as
// Antigravity is (chat-antigravity.ts holds the shared engine). OpenCode allows every tool unless its config says
// to ask, so the chat's permission mode reaches it as permission rules in OPENCODE_CONFIG_CONTENT, set when it
// starts; the rules join the person's own config and win over it. OpenCode 1.19 and 2.6 both read these
// rules (`permission`). Plan mode is OpenCode's own `plan` agent.
// VI: OpenCode phía sau một chat native: mỗi chat một `opencode acp`, nói Agent Client Protocol như Antigravity
// VI: (engine dùng chung nằm trong chat-antigravity.ts). OpenCode cho phép mọi tool trừ khi config bảo hỏi, nên chế
// VI: độ quyền của chat tới nó dưới dạng luật quyền trong OPENCODE_CONFIG_CONTENT, đặt khi nó khởi động; luật này
// VI: gộp với config riêng của người dùng và thắng nó. OpenCode 1.19 và 2.6 đều đọc luật này (`permission`). Chế
// VI: độ Plan là agent `plan` của chính OpenCode.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { findOpenCode } from './agent-path';
import { acpCommand, AntigravityEngine, type AcpDialect } from './chat-antigravity';
import type { Room } from './chat';
import type { ChatModel, ChatPermissionMode } from './types';

const run = promisify(execFile);

// What OpenCode asks about in each permission mode. Full access allows everything, only when the person picks it.
// VI: OpenCode hỏi gì trong từng chế độ quyền. Full access cho phép hết, chỉ khi người dùng chọn.
export function openCodePermission(mode: ChatPermissionMode): Record<string, 'ask' | 'allow'> {
   if (mode === 'bypassPermissions') return { edit: 'allow', bash: 'allow', webfetch: 'allow' };
   return { edit: mode === 'acceptEdits' ? 'allow' : 'ask', bash: 'ask', webfetch: 'ask' };
}

const launch = (mode: ChatPermissionMode, args: string[], extra: Record<string, string> = {}) =>
   acpCommand(findOpenCode, args, extra, {
      OPENCODE_DISABLE_AUTOUPDATE: 'true',
      OPENCODE_CONFIG_CONTENT: JSON.stringify({ permission: openCodePermission(mode) }),
   });

const OPENCODE: AcpDialect = {
   name: 'OpenCode',
   signIn: 'opencode auth login',
   launch: (_cwd, mode, extra) => launch(mode, ['acp'], extra),
   launchKey: (mode) => JSON.stringify(openCodePermission(mode)),
   modes: {
      default: 'build',
      acceptEdits: 'build',
      auto: 'build',
      plan: 'plan',
      bypassPermissions: 'build',
   },
};

export class OpenCodeEngine extends AntigravityEngine {
   constructor(room: Room) {
      super(room, OPENCODE);
   }
}

// `opencode models` prints one `provider/model` a line and opens no session.
// VI: `opencode models` in mỗi dòng một `provider/model` và không mở phiên nào.
export async function listOpenCodeModels(cwd: string): Promise<ChatModel[]> {
   const { file, args, env } = await launch('default', ['models']);
   const { stdout } = await run(file, args, { cwd, env, timeout: 20_000, windowsHide: true });
   const models = stdout
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => /^[\w.-]+\/\S+$/.test(line));
   return models.length
      ? [
           { value: 'default', label: 'Default' },
           ...models.map((value) => ({ value, label: value })),
        ]
      : [];
}
