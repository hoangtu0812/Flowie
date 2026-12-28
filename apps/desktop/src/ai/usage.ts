// How much of each agent's plan is used, after Orca's rate limits (src/main/rate-limits/*): Claude's
// from the OAuth usage endpoint Claude Code itself reads, Codex's from its app-server, Antigravity's from
// `agy usage --json`. Read every 15 minutes and after an agent's turn, at most every 5 minutes per agent (30 seconds when
// the person asks), shown stale after 30 minutes. Failures are sorted into kinds that each wait their own time before
// the next try, and never surface as errors: the bar says "Not checked", "Sign-in expired" or "Usage
// unavailable".
// VI: Đã dùng bao nhiêu trong gói của từng agent, theo rate limit của Orca: của Claude lấy từ endpoint OAuth
// VI: usage mà chính Claude Code đọc, của Codex lấy từ app-server, của Antigravity lấy từ `agy usage --json`.
// VI: Đọc mỗi 15 phút và sau một lượt của agent, mỗi agent tối đa 5 phút
// VI: một lần (30 giây khi người dùng bấm), hiện là cũ sau 30 phút. Lỗi được chia loại, mỗi loại chờ thời gian
// VI: riêng trước lần thử sau, và không bao giờ bung ra thành lỗi: thanh ghi "Not checked", "Sign-in expired"
// VI: hoặc "Usage unavailable".
import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { readAntigravityUsage } from './chat-antigravity';
import { onCodexRateLimits, readCodexRateLimits } from './chat-codex';
import type { ProviderUsage, UsageAgent, UsageWindow } from './types';

const EVERY = 15 * 60_000;
const SPACING = 5 * 60_000;
const SPACING_ASKED = 30_000;
// How long each failure waits before the next try. VI: Mỗi loại lỗi chờ bao lâu trước lần thử sau.
const WAIT: Record<NonNullable<ProviderUsage['problem']>, number> = {
   'not-signed-in': 30 * 60_000,
   'expired': 15 * 60_000,
   'network': 5 * 60_000,
   'rate-limited': 15 * 60_000,
   'unavailable': 30 * 60_000,
};
const USAGE_URL = 'https://api.anthropic.com/api/oauth/usage';
const FIVE_HOURS = 5 * 60;
const WEEK = 7 * 24 * 60;
const AGENTS: UsageAgent[] = ['claude', 'codex', 'antigravity'];

type Json = Record<string, unknown>;
const title = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);

// Claude sends times as ISO text; Codex as epoch seconds. VI: Claude gửi giờ dạng ISO; Codex dạng giây epoch.
export function resetTime(value: unknown): number | undefined {
   if (typeof value === 'number' && Number.isFinite(value))
      return value > 1e10 ? value : value * 1000;
   if (typeof value === 'string' && value) {
      const at = new Date(value).getTime();
      return Number.isNaN(at) ? undefined : at;
   }
   return undefined;
}

// Claude's usage reply as windows: 5 hours, the week, and each model's own week.
// VI: Phản hồi usage của Claude thành các cửa sổ: 5 giờ, tuần, và tuần riêng của từng model.
export function claudeWindows(reply: Json): UsageWindow[] {
   const windows: UsageWindow[] = [];
   const add = (key: string, label: string, raw: unknown, minutes: number) => {
      const window = raw as { utilization?: number; resets_at?: unknown } | null | undefined;
      if (typeof window?.utilization !== 'number') return;
      windows.push({
         key,
         label,
         usedPercent: window.utilization,
         resetsAt: resetTime(window.resets_at),
         minutes,
      });
   };
   add('session', '5 hours', reply.five_hour, FIVE_HOURS);
   add('weekly', 'Weekly', reply.seven_day, WEEK);
   const limits = Array.isArray(reply.limits) ? (reply.limits as Json[]) : [];
   for (const limit of limits) {
      const model = (limit.scope as { model?: { display_name?: string } } | null)?.model
         ?.display_name;
      if (limit.kind !== 'weekly_scoped' || !model || typeof limit.percent !== 'number') continue;
      windows.push({
         key: `weekly:${model.toLowerCase()}`,
         label: `Weekly · ${model}`,
         usedPercent: limit.percent,
         resetsAt: resetTime(limit.resets_at),
         minutes: WEEK,
      });
   }
   return windows;
}

// Codex's snapshot as windows, named by their length. VI: Ảnh chụp của Codex thành các cửa sổ, đặt tên theo độ dài.
export function codexWindows(snapshot: Json): UsageWindow[] {
   const windows: UsageWindow[] = [];
   for (const [key, raw] of [
      ['primary', snapshot.primary],
      ['secondary', snapshot.secondary],
   ] as const) {
      const window = raw as {
         usedPercent?: number;
         windowDurationMins?: number;
         resetsAt?: unknown;
      } | null;
      if (typeof window?.usedPercent !== 'number') continue;
      const minutes = window.windowDurationMins ?? 0;
      windows.push({
         key: minutes >= WEEK ? 'weekly' : minutes ? 'session' : key,
         label:
            minutes >= WEEK
               ? 'Weekly'
               : minutes >= 60
                 ? `${Math.round(minutes / 60)} hours`
                 : key === 'primary'
                   ? '5 hours'
                   : 'Weekly',
         usedPercent: window.usedPercent,
         resetsAt: resetTime(window.resetsAt),
         minutes: minutes || undefined,
      });
   }
   return windows;
}

// Antigravity's quota groups as windows. agy puts models in groups ("Gemini Models", "Claude and GPT models"), each
// with a 5-hour and a weekly bucket, and reports what is left as a fraction. The first group's buckets take the plain
// session/weekly keys the window shows; every other bucket is named after its group and shows in the details.
// agy lists the weekly bucket first; the 5-hour one is put first, as Claude's and Codex's are.
// VI: Các nhóm hạn mức của Antigravity thành cửa sổ. agy chia model thành nhóm ("Gemini Models", "Claude and GPT
// VI: models"), mỗi nhóm có bucket 5 giờ và tuần, và báo phần còn lại dạng tỉ lệ. Bucket của nhóm đầu nhận khoá
// VI: session/weekly mà cửa sổ hiện; mọi bucket khác mang tên nhóm của nó và hiện ở phần chi tiết.
// VI: agy liệt kê bucket tuần trước; bucket 5 giờ được đưa lên đầu, như của Claude và Codex.
export function antigravityWindows(data: Json): UsageWindow[] {
   const groups = Array.isArray(data.groups) ? (data.groups as Json[]) : [];
   return groups.flatMap((group, index) => {
      const name = typeof group.name === 'string' ? group.name : '';
      const later = (bucket: Json) => (bucket.window === 'weekly' ? 1 : 0);
      const buckets = Array.isArray(group.buckets) ? (group.buckets as Json[]).sort((a, b) => later(a) - later(b)) : [];
      return buckets.flatMap((bucket) => {
         if (typeof bucket.remaining_fraction !== 'number') return [];
         const kind = bucket.window === 'weekly' ? 'weekly' : bucket.window === '5h' ? 'session' : '';
         const label = kind === 'weekly' ? 'Weekly' : kind ? '5 hours' : String(bucket.name ?? bucket.id ?? '');
         return [
            {
               key: index === 0 && kind ? kind : `${kind || String(bucket.id)}:${name.toLowerCase()}`,
               label: name ? `${label} · ${name}` : label,
               usedPercent: (1 - bucket.remaining_fraction) * 100,
               resetsAt: resetTime(bucket.reset_time),
               minutes: kind === 'weekly' ? WEEK : kind ? FIVE_HOURS : undefined,
            },
         ];
      });
   });
}

type Credentials = { accessToken: string; expiresAt?: number; subscriptionType?: string };

// One credentials JSON as the sign-in it holds, or nothing when it has no Claude token. Never logged.
// VI: Một JSON credentials thành đăng nhập nó chứa, hoặc không có gì khi không có token Claude. Không bao giờ ghi log.
function credentialsIn(text: string | undefined): Credentials | undefined {
   if (!text) return undefined;
   try {
      const oauth = (JSON.parse(text) as { claudeAiOauth?: Json }).claudeAiOauth;
      return typeof oauth?.accessToken === 'string'
         ? {
              accessToken: oauth.accessToken,
              expiresAt: typeof oauth.expiresAt === 'number' ? oauth.expiresAt : undefined,
              subscriptionType:
                 typeof oauth.subscriptionType === 'string' ? oauth.subscriptionType : undefined,
           }
         : undefined;
   } catch {
      return undefined;
   }
}

// Claude Code's own sign-in: its credentials file and, on macOS, the Keychain item it writes. A
// computer can hold both, and the file can be a leftover that expired long ago while the Keychain is
// current, so both are read and the one that expires last wins (a token with no expiry counts as
// the latest). Read only: nothing is written or removed, so Claude Code's sign-in is untouched.
// VI: Đăng nhập của chính Claude Code: file credentials của nó và, trên macOS, mục Keychain nó ghi. Một máy
// VI: có thể có cả hai, và file có thể là bản sót lại đã hết hạn từ lâu trong khi Keychain còn mới, nên đọc cả
// VI: hai và lấy cái hết hạn muộn nhất (token không có hạn coi là muộn nhất). Chỉ đọc: không ghi hay xoá gì,
// VI: nên đăng nhập của Claude Code không bị đụng tới.
export async function claudeCredentials(): Promise<Credentials | undefined> {
   const folder = process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude');
   let file: string | undefined;
   try {
      file = readFileSync(join(folder, '.credentials.json'), 'utf8');
   } catch {
      // No file is normal on macOS. VI: Không có file là bình thường trên macOS.
   }
   const keychain =
      process.platform === 'darwin'
         ? await promisify(execFile)(
              'security',
              ['find-generic-password', '-s', 'Claude Code-credentials', '-w'],
              { timeout: 10_000 }
           ).then(
              ({ stdout }) => stdout,
              () => undefined
           )
         : undefined;
   const found = [credentialsIn(file), credentialsIn(keychain)].filter(
      (one): one is Credentials => !!one
   );
   const until = ({ expiresAt }: Credentials) => expiresAt ?? Infinity;
   return found.sort((left, right) => until(right) - until(left))[0];
}

async function readClaude(): Promise<Omit<ProviderUsage, 'agent' | 'checkedAt'>> {
   const credentials = await claudeCredentials();
   if (!credentials) return { problem: 'not-signed-in', windows: [] };
   const plan = credentials.subscriptionType
      ? `Claude ${title(credentials.subscriptionType)}`
      : undefined;
   // The token is Claude Code's to refresh; an expired one waits for Claude Code to run again.
   // VI: Làm mới token là việc của Claude Code; token hết hạn thì chờ Claude Code chạy lại.
   if (credentials.expiresAt && credentials.expiresAt < Date.now()) {
      return { problem: 'expired', plan, windows: [] };
   }
   let response: Response;
   try {
      response = await fetch(process.env.FLOWIE_CLAUDE_USAGE_URL || USAGE_URL, {
         headers: {
            'Authorization': `Bearer ${credentials.accessToken}`,
            'anthropic-beta': 'oauth-2025-04-20',
            'User-Agent': 'flowie-desktop',
         },
         signal: AbortSignal.timeout(10_000),
      });
   } catch {
      return { problem: 'network', plan, windows: [] };
   }
   if (response.status === 401 || response.status === 403)
      return { problem: 'expired', plan, windows: [] };
   if (response.status === 429) return { problem: 'rate-limited', plan, windows: [] };
   if (!response.ok) return { problem: 'unavailable', plan, windows: [] };
   try {
      const windows = claudeWindows((await response.json()) as Json);
      return windows.length ? { plan, windows } : { problem: 'unavailable', plan, windows: [] };
   } catch {
      return { problem: 'unavailable', plan, windows: [] };
   }
}

const codexUsage = (snapshot: Json): Omit<ProviderUsage, 'agent' | 'checkedAt'> => {
   const windows = codexWindows(snapshot);
   const plan =
      typeof snapshot.planType === 'string' ? `ChatGPT ${title(snapshot.planType)}` : undefined;
   return windows.length ? { plan, windows } : { problem: 'unavailable', plan, windows: [] };
};

async function readCodex(): Promise<Omit<ProviderUsage, 'agent' | 'checkedAt'>> {
   try {
      const reply = await readCodexRateLimits(homedir());
      return codexUsage((reply.rateLimits ?? {}) as Json);
   } catch (cause) {
      const message = String((cause as Error)?.message ?? cause);
      if (/not installed/i.test(message)) return { problem: 'unavailable', windows: [] };
      if (/auth|login|sign/i.test(message)) return { problem: 'not-signed-in', windows: [] };
      return { problem: 'network', windows: [] };
   }
}

async function readAntigravity(): Promise<Omit<ProviderUsage, 'agent' | 'checkedAt'>> {
   try {
      const windows = antigravityWindows(await readAntigravityUsage());
      return windows.length ? { windows } : { problem: 'unavailable', windows: [] };
   } catch (cause) {
      const message = String((cause as Error)?.message ?? cause);
      if (/not installed/i.test(message)) return { problem: 'unavailable', windows: [] };
      if (/auth|login|sign/i.test(message)) return { problem: 'not-signed-in', windows: [] };
      return { problem: 'network', windows: [] };
   }
}

const READ: Record<UsageAgent, () => Promise<Omit<ProviderUsage, 'agent' | 'checkedAt'>>> = {
   claude: readClaude,
   codex: readCodex,
   antigravity: readAntigravity,
};

export class Usage {
   private readonly latest = new Map<UsageAgent, ProviderUsage>();
   private readonly lastAsked = new Map<UsageAgent, number>();
   private readonly reading = new Map<UsageAgent, Promise<void>>();
   private timer?: NodeJS.Timeout;

   constructor(
      private readonly send: (usage: ProviderUsage[]) => void,
      private readonly enabled: (agent: UsageAgent) => boolean
   ) {
      // A running Codex chat keeps its numbers fresh between reads. VI: Chat Codex đang chạy giữ số liệu mới giữa các lần đọc.
      onCodexRateLimits((snapshot) => {
         const before = this.latest.get('codex');
         const read = codexUsage(snapshot);
         if (read.problem) return;
         this.latest.set('codex', {
            agent: 'codex',
            checkedAt: Date.now(),
            ...read,
            plan: read.plan ?? before?.plan,
         });
         this.publish();
      });
   }

   start() {
      void this.refresh();
      this.timer = setInterval(() => void this.refresh(), EVERY);
      this.timer.unref?.();
   }

   stop() {
      clearInterval(this.timer);
   }

   all() {
      return AGENTS.filter(this.enabled).map(
         (agent) => this.latest.get(agent) ?? { agent, windows: [], checkedAt: 0 }
      );
   }

   // Reads each enabled agent that is due: not read too recently, and past the wait of its last failure.
   // VI: Đọc từng agent đang bật đã tới lượt: không vừa đọc xong, và đã qua thời gian chờ của lỗi lần trước.
   // `only` reads one agent after its turn, which also renewed a sign-in that had expired.
   // VI: `only` đọc một agent sau lượt của nó, lượt đó cũng vừa làm mới đăng nhập đã hết hạn.
   async refresh(asked = false, only?: string) {
      const now = Date.now();
      await Promise.all(
         AGENTS.filter((agent) => this.enabled(agent) && (!only || agent === only)).map((agent) => {
            const last = this.lastAsked.get(agent) ?? 0;
            const before = this.latest.get(agent);
            const wait =
               asked || (only && before?.problem === 'expired') ? SPACING_ASKED : before?.problem ? WAIT[before.problem] : SPACING;
            if (now - last < wait) return this.reading.get(agent);
            if (this.reading.has(agent)) return this.reading.get(agent);
            this.lastAsked.set(agent, now);
            const reading = READ[agent]()
               .then((read) => {
                  // A failed read keeps the last good numbers, marked by the problem.
                  // VI: Lần đọc lỗi vẫn giữ số liệu tốt gần nhất, kèm loại lỗi.
                  const windows =
                     read.problem && before?.windows.length ? before.windows : read.windows;
                  this.latest.set(agent, {
                     agent,
                     ...read,
                     windows,
                     plan: read.plan ?? before?.plan,
                     checkedAt: read.problem ? (before?.checkedAt ?? 0) : Date.now(),
                  });
               })
               .finally(() => {
                  this.reading.delete(agent);
                  this.publish();
               });
            this.reading.set(agent, reading);
            return reading;
         })
      );
      this.publish();
      return this.all();
   }

   publish() {
      this.send(this.all());
   }
}
