// Newer versions of the agent CLIs (DTD-1796): the npm registry is asked for each agent's latest version, and an update
// runs that agent's own update command, never an installer of Flowie's. Antigravity publishes no version to compare.
// VI: Bản mới của các CLI agent (DTD-1796): hỏi npm registry bản mới nhất của từng agent, và cập nhật thì chạy lệnh cập
// VI: nhật của chính agent, không bao giờ là bộ cài của Flowie. Antigravity không công bố phiên bản để so.
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { AGENT_CATALOG } from './agents';
import type { BuiltInAgent, AgentVersions } from './types';

// Someone on Claude Code's stable channel is not told about a version `claude update` would not install.
// VI: Người dùng kênh stable của Claude Code không bị nhắc về bản mà `claude update` sẽ không cài.
function channelOf(agent: BuiltInAgent) {
   if (agent !== 'claude') return 'latest';
   try {
      const saved = JSON.parse(readFileSync(join(homedir(), '.claude', 'settings.json'), 'utf8')) as { autoUpdatesChannel?: string };
      return saved.autoUpdatesChannel === 'stable' ? 'stable' : 'latest';
   } catch {
      return 'latest';
   }
}

// An agent whose version could not be read is left out. VI: Agent không đọc được phiên bản thì bỏ qua.
export async function latestVersions(ask: typeof fetch, registry = 'https://registry.npmjs.org'): Promise<AgentVersions> {
   const found: AgentVersions = {};
   await Promise.all(
      (Object.keys(AGENT_CATALOG) as BuiltInAgent[]).map(async (agent) => {
         const { npm } = AGENT_CATALOG[agent];
         if (!npm) return;
         const tags = await ask(`${registry}/-/package/${npm}/dist-tags`, { signal: AbortSignal.timeout(15_000) })
            .then((answer) => (answer.ok ? (answer.json() as Promise<Record<string, unknown>>) : undefined))
            .catch(() => undefined);
         const version = tags?.[channelOf(agent)];
         if (typeof version === 'string' && /^\d+\.\d+\.\d+$/.test(version)) found[agent] = version;
      })
   );
   return found;
}
