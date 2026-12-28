// Settings › Agents (DTD-1796, DTD-1826): what a new chat or terminal starts with, and what Flowie does for the agents
// on this computer. `each` holds only what differs per agent; Claude Code starts on Sonnet with medium effort.
// VI: Settings › Agent (DTD-1796, DTD-1826): chat hay terminal mới bắt đầu với gì, và Flowie làm gì cho các agent trên
// VI: máy này. `each` chỉ giữ phần khác biệt của từng agent; Claude Code bắt đầu với Sonnet, effort medium.
import { isCustom, type CustomAgent } from './custom-agent';
import type { AgentId, ChatPermissionMode, Settings } from './types';

export type OpensIn = 'chat' | 'terminal';
// Full access is never a default: it is chosen in one chat at a time. VI: Full access không bao giờ là mặc định: chỉ chọn trong từng chat.
export type StartPermission = Exclude<ChatPermissionMode, 'bypassPermissions'>;
export type AgentChoice = { off?: boolean; opens?: OpensIn; permission?: StartPermission; model?: string; effort?: string };
export type AgentsSettings = {
   opens: OpensIn;
   permission: StartPermission;
   each: Partial<Record<AgentId, AgentChoice>>;
   // Agents the person added (custom-agent.ts). VI: Agent người dùng tự thêm (custom-agent.ts).
   custom: CustomAgent[];
   updates: 'off' | 'remind' | 'auto';
   deleteChats: boolean;
   awake: 'off' | 'agents' | 'always';
   screen: boolean;
   hooks: boolean;
   nameTabs: boolean;
   cacheTimer: boolean;
   // A sound while Flowie is in front (ai-ui/sound.ts). VI: Âm báo khi Flowie đang ở phía trước (ai-ui/sound.ts).
   soundNeeds: boolean;
   soundDone: boolean;
};

export const OPENS: OpensIn[] = ['chat', 'terminal'];
export const START_PERMISSIONS: StartPermission[] = ['default', 'acceptEdits', 'auto', 'plan'];
export const CLI_UPDATES: AgentsSettings['updates'][] = ['off', 'remind', 'auto'];
export const AWAKE: AgentsSettings['awake'][] = ['off', 'agents', 'always'];

export const AGENTS_DEFAULTS: AgentsSettings = {
   opens: 'chat',
   permission: 'default',
   each: { claude: { model: 'sonnet', effort: 'medium' } },
   custom: [],
   updates: 'remind',
   deleteChats: false,
   awake: 'agents',
   screen: false,
   hooks: true,
   nameTabs: true,
   cacheTimer: false,
   soundNeeds: false,
   soundDone: false,
};

export const agentsOf = (settings: Pick<Settings, 'agents'> | undefined): AgentsSettings => ({ ...AGENTS_DEFAULTS, ...settings?.agents });

// Permission modes from the narrowest to the widest, and whether one lets an agent do more than another.
// VI: Các chế độ quyền từ hẹp nhất tới rộng nhất, và một chế độ có cho agent làm nhiều hơn chế độ kia không.
export const MODES: ChatPermissionMode[] = ['plan', 'default', 'acceptEdits', 'auto', 'bypassPermissions'];
export const wider = (one: ChatPermissionMode, other: ChatPermissionMode) => MODES.indexOf(one) > MODES.indexOf(other);

// The permission mode an agent has for the one asked: only Claude Code has Auto, and an added agent has no Plan; they ask
// instead.
// VI: Chế độ quyền agent có, ứng với chế độ được yêu cầu: chỉ Claude Code có Auto, và agent tự thêm không có Plan; khi đó agent
// VI: hỏi trước.
export const modeFor = (agent: AgentId, mode: ChatPermissionMode): ChatPermissionMode =>
   (mode === 'auto' && agent !== 'claude') || (mode === 'plan' && isCustom(agent)) ? 'default' : mode;

// What a new chat of this agent starts with. VI: Chat mới của agent này bắt đầu với gì.
export function chatStart(settings: AgentsSettings, agent: AgentId) {
   const { model, effort, permission = settings.permission } = settings.each[agent] ?? {};
   return { model, effort, permissionMode: modeFor(agent, permission) };
}

export function isNewer(latest: string | undefined, installed: string | undefined) {
   if (!latest || !installed) return false;
   const parts = (version: string) => version.split('.').map((part) => parseInt(part, 10) || 0);
   const [a, b] = [parts(latest), parts(installed)];
   for (let at = 0; at < 3; at++) if ((a[at] ?? 0) !== (b[at] ?? 0)) return (a[at] ?? 0) > (b[at] ?? 0);
   return false;
}
