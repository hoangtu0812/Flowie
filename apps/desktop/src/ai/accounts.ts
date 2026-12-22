// What `flowie account list` tells a bot before it hands out work: which agents this computer has, the plan each is
// signed in on, the models and efforts it offers, how much of its plan is used and when that resets, and which model
// stands for each of four tiers. Built from what the usage bar and the model menu already read, field by field, so
// nothing of a sign-in beyond the plan's name (no email, token or key) can reach the output.
// VI: Những gì `flowie account list` cho bot biết trước khi chia việc: máy này có agent nào, mỗi agent đăng nhập gói gì,
// VI: model và effort nào chọn được, đã dùng bao nhiêu phần gói và khi nào hồi, và model nào ứng với mỗi bậc trong bốn bậc.
// VI: Dựng từ những gì thanh usage và menu model đã đọc, từng trường một, nên không gì của đăng nhập ngoài tên gói (email,
// VI: token hay khoá) có thể ra tới đầu ra.
import { readFileSync } from 'node:fs';
import type { AgentId, AgentInfo, ChatModel, ProviderUsage } from './types';

export const TIERS = ['cheap', 'good', 'strong', 'strongest'] as const;
export type Tier = (typeof TIERS)[number];

// Names that mark each tier, tried on the agent's own list in its order, newest first. OpenCode's models come from
// whatever providers the person set up, so it has none.
// shortcut: a guess from names, wrong when a maker renames its models; the person's file below settles it.
// VI: Tên đánh dấu mỗi bậc, thử trên danh sách của chính agent theo thứ tự của nó, mới nhất trước. Model của OpenCode đến từ
// VI: bất kỳ nhà cung cấp nào người dùng đã cài, nên không có bậc.
const NAMES: Partial<Record<AgentId, Record<Tier, RegExp>>> = {
   claude: { cheap: /haiku/i, good: /sonnet/i, strong: /opus/i, strongest: /fable/i },
   codex: { cheap: /luna/i, good: /terra/i, strong: /sol/i, strongest: /astra/i },
   antigravity: { cheap: /^gemini-(?!pro).*(hydrogen|lite)/i, good: /^gemini-(?!pro).*(helium|flash)/i, strong: /^gemini-(?!pro).*carbon/i, strongest: /^gemini-(?!pro).*neon/i },
};

// The model of each tier: the person's choice when the agent offers it, else the first name that fits, else the tier
// below (or, under the lowest one found, that one).
// VI: Model của mỗi bậc: lựa chọn của người dùng khi agent có nó, không thì tên đầu tiên khớp, không thì bậc bên dưới
// VI: (hoặc, dưới bậc thấp nhất tìm được, chính bậc đó).
export function tiersOf(agent: AgentId, models: ChatModel[], chosen: unknown): Partial<Record<Tier, string>> | undefined {
   const own = (chosen && typeof chosen === 'object' ? (chosen as Record<string, unknown>)[agent] : undefined) as Record<string, unknown> | undefined;
   const listed = models.filter(({ value }) => value !== 'default');
   const found = TIERS.map((tier) =>
      listed.find(({ value }) => value === own?.[tier])?.value ??
      listed.find(({ value, label }) => NAMES[agent]?.[tier].test(value) || NAMES[agent]?.[tier].test(label))?.value
   );
   let below = found.find(Boolean);
   if (!below) return undefined;
   return Object.fromEntries(TIERS.map((tier, index) => [tier, (below = found[index] ?? below)]));
}

export function readTiers(file: string): unknown {
   try {
      return JSON.parse(readFileSync(file, 'utf8'));
   } catch {
      // No file, or one that is not JSON: the names decide. VI: Không có file, hoặc file không phải JSON: tên quyết định.
      return undefined;
   }
}

export type Account = {
   agent: AgentId;
   name: string;
   installed: boolean;
   // null: it cannot be told without running the agent. VI: null: không biết được nếu không chạy agent.
   signedIn: boolean | null;
   plan?: string;
   models: { id: string; label: string; efforts?: string[] }[];
   tiers?: Partial<Record<Tier, string>>;
   usage: { window: string; usedPercent: number; resetsAt?: string }[];
   usageReadAt?: string;
   // Why the numbers are missing or old. VI: Vì sao số liệu thiếu hoặc cũ.
   usageProblem?: ProviderUsage['problem'] | 'off-in-settings' | 'not-reported';
};

export function accountOf(info: AgentInfo, models: ChatModel[], usage: ProviderUsage | undefined, tiers: unknown): Account {
   const { id: agent, name, installed } = info;
   if (!installed) return { agent, name, installed, signedIn: null, models: [], usage: [] };
   const problem = usage?.problem;
   return {
      agent,
      name,
      installed,
      signedIn: problem === 'not-signed-in' || problem === 'expired' ? false : usage?.windows.length ? true : null,
      plan: usage?.plan,
      models: models.map(({ value, label, efforts }) => ({ id: value, label, efforts })),
      tiers: tiersOf(agent, models, tiers),
      usage: (usage?.windows ?? []).map(({ label, usedPercent, resetsAt }) => ({
         window: label,
         usedPercent: Math.round(usedPercent),
         resetsAt: resetsAt ? new Date(resetsAt).toISOString() : undefined,
      })),
      usageReadAt: usage?.checkedAt ? new Date(usage.checkedAt).toISOString() : undefined,
      usageProblem: problem ?? (usage ? undefined : agent === 'opencode' ? 'not-reported' : 'off-in-settings'),
   };
}
