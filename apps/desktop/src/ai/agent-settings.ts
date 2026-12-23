// Settings › Agents (DTD-1796, DTD-1826): what a new chat or terminal starts with, and what Flowie does for the agents
// on this computer. `each` holds only what differs per agent; Claude Code starts on Sonnet with medium effort.
// VI: Settings › Agent (DTD-1796, DTD-1826): chat hay terminal mới bắt đầu với gì, và Flowie làm gì cho các agent trên
// VI: máy này. `each` chỉ giữ phần khác biệt của từng agent; Claude Code bắt đầu với Sonnet, effort medium.
import type { AgentId, ChatPermissionMode, Settings } from './types';

export type OpensIn = 'chat' | 'terminal';
// Full access is never a default: it is chosen in one chat at a time. VI: Full access không bao giờ là mặc định: chỉ chọn trong từng chat.
export type StartPermission = Exclude<ChatPermissionMode, 'bypassPermissions'>;
export type AgentChoice = { off?: boolean; opens?: OpensIn; permission?: StartPermission; model?: string; effort?: string };
export type AgentsSettings = {
   opens: OpensIn;
   permission: StartPermission;
   each: Partial<Record<AgentId, AgentChoice>>;
   updates: 'off' | 'remind' | 'auto';
   deleteChats: boolean;
   awake: 'off' | 'agents' | 'always';
   screen: boolean;
   hooks: boolean;
   nameTabs: boolean;
   cacheTimer: boolean;
};

export const OPENS: OpensIn[] = ['chat', 'terminal'];
export const START_PERMISSIONS: StartPermission[] = ['default', 'acceptEdits', 'auto', 'plan'];
export const CLI_UPDATES: AgentsSettings['updates'][] = ['off', 'remind', 'auto'];
export const AWAKE: AgentsSettings['awake'][] = ['off', 'agents', 'always'];

export const AGENTS_DEFAULTS: AgentsSettings = {
   opens: 'chat',
   permission: 'default',
   each: { claude: { model: 'sonnet', effort: 'medium' } },
   updates: 'remind',
   deleteChats: false,
   awake: 'agents',
   screen: false,
   hooks: true,
   nameTabs: true,
   cacheTimer: false,
};

export const agentsOf = (settings: Pick<Settings, 'agents'> | undefined): AgentsSettings => ({ ...AGENTS_DEFAULTS, ...settings?.agents });

// What a new chat of this agent starts with. Only Claude Code has Auto; the others ask instead.
// VI: Chat mới của agent này bắt đầu với gì. Chỉ Claude Code có Auto; agent khác thì hỏi.
export function chatStart(settings: AgentsSettings, agent: AgentId) {
   const { model, effort, permission = settings.permission } = settings.each[agent] ?? {};
   return { model, effort, permissionMode: permission === 'auto' && agent !== 'claude' ? ('default' as const) : permission };
}

export function isNewer(latest: string | undefined, installed: string | undefined) {
   if (!latest || !installed) return false;
   const parts = (version: string) => version.split('.').map((part) => parseInt(part, 10) || 0);
   const [a, b] = [parts(latest), parts(installed)];
   for (let at = 0; at < 3; at++) if ((a[at] ?? 0) !== (b[at] ?? 0)) return (a[at] ?? 0) > (b[at] ?? 0);
   return false;
}
