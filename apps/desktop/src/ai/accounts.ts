// What `flowie account list` tells an agent before it hands out work: which agents this computer has, the plan each is
// signed in on, the models and efforts it offers, how much of its plan is used and when that resets, and which model
// stands for each of four tiers. Built from what the usage bar and the model menu already read, field by field, so
// nothing of a sign-in beyond the plan's name (no email, token or key) can reach the output.
// VI: Những gì `flowie account list` cho agent biết trước khi chia việc: máy này có agent nào, mỗi agent đăng nhập gói gì,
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

// The tier a model stands for: where the person put it, else the first whose name fits its id or label. The agent's
// `default` counts as the model it stands for: `runs` when the chat knows it, else what its label or description names.
// VI: Bậc của một model: chỗ người dùng đã xếp nó, không thì bậc đầu tiên có tên khớp id hoặc nhãn của nó. `default` của
// VI: agent tính theo model mà nó chỉ: `runs` khi chat biết, không thì tên trong nhãn hoặc mô tả của nó.
export function tierOf(agent: AgentId, models: ChatModel[], model: string, chosen: unknown, runs?: string): Tier | undefined {
   const name = model === 'default' && runs ? runs : model;
   const own = (chosen && typeof chosen === 'object' ? (chosen as Record<string, unknown>)[agent] : undefined) as Record<string, unknown> | undefined;
   const listed = models.find(({ value }) => value === name);
   const words = [name, listed?.label, name === 'default' ? listed?.description : undefined].filter((one) => one !== undefined);
   return TIERS.find((tier) => own?.[tier] === name) ?? TIERS.find((tier) => words.some((word) => NAMES[agent]?.[tier].test(word)));
}

// Every level an agent may list, least thinking first. VI: Mọi mức mà một agent có thể liệt kê, ít suy nghĩ nhất đứng trước.
const EFFORTS = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra'];
// The offered level closest to the one asked for, the lower of two equally close; none when nothing offered is known.
// VI: Mức có sẵn gần mức được hỏi nhất, hai mức cách đều thì lấy mức thấp; không có gì quen thuộc thì không trả về.
export function nearestEffort(effort: string, offered: string[] = []): string | undefined {
   if (offered.includes(effort)) return effort;
   const at = EFFORTS.indexOf(effort);
   if (at < 0) return undefined;
   const away = (one: string) => Math.abs(EFFORTS.indexOf(one) - at);
   return EFFORTS.filter((one) => offered.includes(one)).toSorted((one, other) => away(one) - away(other))[0];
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
