// What Flowie does for the agents on this computer (Settings › Agents, DTD-1796): keeps the computer awake while they
// work, and looks for newer versions of their CLIs, which it installs by itself only when told to and nothing runs.
// VI: Những gì Flowie làm cho các agent trên máy này (Settings › Agent, DTD-1796): giữ máy thức khi chúng làm việc, và tìm
// VI: bản mới của các CLI, chỉ tự cài khi được bật và không có gì đang chạy.
import { app, net, powerSaveBlocker } from 'electron';
import { isNewer, type AgentsSettings } from './ai/agent-settings';
import { latestVersions } from './ai/agent-updates';
import { detectAgents, updateAgent } from './ai/agents';
import { Problem } from './ai/git';
import type { BuiltInAgent, AgentVersions } from './ai/types';

const LOOK_EVERY = 6 * 60 * 60_000;
// A copy run from source, tests included, asks no registry unless one is named. VI: Bản chạy từ mã nguồn, kể cả test, không hỏi registry nào trừ khi được chỉ định.
const REGISTRY = process.env.FLOWIE_NPM_REGISTRY;

export function awakeKind({ awake, screen }: Pick<AgentsSettings, 'awake' | 'screen'>, busy: boolean) {
   if (awake === 'off' || (awake === 'agents' && !busy)) return undefined;
   return screen ? ('prevent-display-sleep' as const) : ('prevent-app-suspension' as const);
}

export class AgentCare {
   versions: AgentVersions = {};
   private lookedAt = 0;
   private updating = false;
   // A version that would not install is not tried again by itself. VI: Bản cài không được thì không tự thử lại.
   private readonly tried = new Map<BuiltInAgent, string>();
   private blocker?: { id: number; kind: ReturnType<typeof awakeKind> };

   constructor(
      private readonly settings: () => AgentsSettings,
      private readonly busy: () => boolean,
      private readonly changed: (what: 'versions' | 'agents') => void
   ) {
      setInterval(() => this.stayAwake(), 15_000);
      setInterval(() => void this.look().catch(() => {}), 10 * 60_000);
      setTimeout(() => void this.look().catch(() => {}), 60_000);
      this.stayAwake();
   }

   stayAwake() {
      const kind = awakeKind(this.settings(), this.busy());
      if (kind === this.blocker?.kind) return;
      if (this.blocker) powerSaveBlocker.stop(this.blocker.id);
      this.blocker = kind && { id: powerSaveBlocker.start(kind), kind };
   }

   async check() {
      if (!app.isPackaged && !REGISTRY) return this.versions;
      this.lookedAt = Date.now();
      this.versions = await latestVersions((url, init) => net.fetch(url as string, init), REGISTRY);
      this.changed('versions');
      return this.versions;
   }

   private async look() {
      const { updates, each } = this.settings();
      if (updates === 'off') return;
      if (Date.now() - this.lookedAt > LOOK_EVERY) await this.check();
      if (updates !== 'auto' || this.busy()) return;
      const wanted = (Object.keys(this.versions) as BuiltInAgent[]).filter((id) => !each[id]?.off && this.tried.get(id) !== this.versions[id]);
      if (!wanted.length) return;
      for (const { id, installed, version } of await detectAgents()) {
         if (!wanted.includes(id)) continue;
         this.tried.set(id, this.versions[id]!);
         if (installed && isNewer(this.versions[id], version)) await this.update(id).catch((cause) => console.error('[agents]', cause));
      }
   }

   async update(agent: BuiltInAgent) {
      if (this.updating || this.busy()) {
         throw new Problem('Đợi các agent làm xong rồi cập nhật.', 'Wait until no agent is working, then update.');
      }
      this.updating = true;
      try {
         await updateAgent(agent);
      } finally {
         this.updating = false;
         this.changed('agents');
      }
   }
}
