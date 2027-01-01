// The computer's own notifications for AI Workspace: a new request for the person (a permission
// card, a plan, an agent's question) and a finished or failed turn, as the person
// chose in Settings. Nothing shows while a Flowie window has focus or in the quiet hours; notices that
// come close together are gathered into one. Clicking one opens its chat, or Activity. While a window has focus the app is told instead,
// and may play a sound (ai-ui/sound.ts).
// VI: Thông báo của chính máy tính cho AI Workspace: yêu cầu mới cần người
// VI: dùng (thẻ xin quyền, kế hoạch, câu hỏi của agent) và lượt đã xong hay bị lỗi, theo lựa chọn
// VI: trong Settings. Không hiện gì khi cửa sổ Flowie đang được focus hay trong giờ yên lặng; các thông báo đến sát
// VI: nhau được gộp làm một. Bấm vào thì mở chat hoặc Activity tương ứng. Khi có cửa sổ đang được focus thì app được báo thay vào đó, và có
// VI: thể phát âm (ai-ui/sound.ts).
import type { Plan } from './flow-plan';
import type { RunView } from './flow-runs';
import { appendFileSync } from 'node:fs';
import { needKey, type NeedItem, type ResultItem } from '../mobile/protocol';
import { isShell } from './shell-tool';
import type { NoticeSettings } from './types';

// Quiet hours are "HH:MM" both, or empty for none; they may pass midnight.
// VI: Giờ yên lặng là cả hai dạng "HH:MM", hoặc rỗng; có thể qua nửa đêm.
export type { NoticeSettings };
export const NOTICES: NoticeSettings = { needs: true, done: true, failed: true, people: true, quietFrom: '', quietTo: '' };

// Where a click goes. VI: Nơi một cú bấm dẫn tới.
export type Place = { worktreeId?: string; chatId?: string; tabId?: string; activity?: boolean; flow?: string; room?: true };
export type Notice = { title: string; body: string; place: Place; kind: 'needs' | 'done' | 'failed' };
export type Heard = 'needs' | 'done';

const GATHER_MS = Number(process.env.FLOWIE_NOTIFY_GATHER_MS) || 1500;
const NAMES: Record<string, string> = { claude: 'Claude Code', codex: 'Codex', antigravity: 'Antigravity', opencode: 'OpenCode' };
const agentName = (agent: string) => NAMES[agent] ?? agent;
const keyOf = needKey;
const nameOf = ({ identifier, title }: Plan['task']) => (identifier ? `${identifier} ${title}` : title);

const minutes = (time: string) => {
   const match = /^(\d{1,2}):(\d{2})$/.exec(time);
   return match ? Number(match[1]) * 60 + Number(match[2]) : undefined;
};
export function quiet(settings: NoticeSettings, now = new Date()) {
   const from = minutes(settings.quietFrom);
   const to = minutes(settings.quietTo);
   if (from === undefined || to === undefined || from === to) return false;
   const at = now.getHours() * 60 + now.getMinutes();
   return from < to ? at >= from && at < to : at >= from || at < to;
}

export type NoticesHost = {
   settings(): NoticeSettings;
   focused(): boolean;
   show(notice: Notice, click: () => void): void;
   open(place: Place): void;
   sound(kind: Heard, place: Place): void;
};

export class Notices {
   private known = new Set<string>();
   private primed = false;
   private waiting: Notice[] = [];
   private timer?: NodeJS.Timeout;

   constructor(private readonly host: NoticesHost) {}

   // The requests now waiting; only those not seen before become notices. The first call learns what
   // is already there without telling.
   // VI: Các yêu cầu đang chờ; chỉ yêu cầu chưa thấy trước đó thành thông báo. Lần gọi đầu chỉ ghi nhận những gì
   // VI: đã có mà không báo.
   needs(all: Extract<NeedItem, { kind: 'approval' | 'terminal' }>[]) {
      const keys = new Set(all.map(keyOf));
      const fresh = this.primed ? all.filter((need) => !this.known.has(keyOf(need))) : [];
      this.known = keys;
      this.primed = true;
      for (const need of fresh) {
         this.add(
            need.kind === 'approval'
               ? {
                    kind: 'needs',
                    title: `${agentName(need.agent)} cần bạn · ${need.worktree}`,
                    body:
                       isShell(need.tool)
                          ? `Chạy lệnh? ${need.detail}`
                          : need.tool === 'ExitPlanMode'
                            ? 'Kế hoạch chờ duyệt.'
                            : need.tool === 'AskUserQuestion'
                              ? 'Agent hỏi bạn.'
                              : `${need.tool}${need.detail ? ` ${need.detail}` : ''}?`,
                    place: { worktreeId: need.worktreeId, chatId: need.chatId },
                 }
               : {
                    kind: 'needs',
                    title: `${agentName(need.agent)} cần bạn · ${need.worktree}`,
                    body: need.detail || 'Agent trong terminal đang chờ duyệt.',
                    place: { worktreeId: need.worktreeId, tabId: need.tabId },
                 }
         );
      }
   }

   // A flow waits for a decision (flow-runs.ts); told once for each question. VI: Một quy trình chờ quyết định (flow-runs.ts); mỗi câu hỏi báo một lần.
   private readonly asked = new Set<string>();
   flows(runs: RunView[], fresh = true) {
      for (const { id: flow, task, worktreeId, desk, asks, steps } of runs) {
         // With the questions of bots that the PM left unanswered. VI: Kèm câu hỏi của bot mà PM đã không trả lời.
         // A step that waits for the network goes on by itself. VI: Bước đang chờ mạng sẽ tự đi tiếp.
         for (const ask of [...asks.filter(({ until, why }) => !until || why !== 'stuck').map(({ id, title }) => ({ id, body: title.vi })), ...steps.flatMap(({ question, name }) => (question ? [{ id: question.id, body: `${name.vi} hỏi: ${question.text.slice(0, 200)}` }] : []))]) {
            if (this.asked.has(ask.id)) continue;
            this.asked.add(ask.id);
            if (steps.some(({ question }) => question?.card && question.id === ask.id)) this.raised.set(desk, Date.now());
            if (fresh) this.add({ kind: 'needs', title: `Quy trình cần bạn · ${task.identifier ?? task.title}`, body: ask.body, place: { worktreeId, flow } });
         }
      }
   }

   // When the PM of a desk last put a card before the person. VI: Lần cuối PM của một bàn đưa thẻ cho người dùng.
   private readonly raised = new Map<string, number>();
   plan({ id, task }: Pick<Plan, 'id' | 'task'>, desk: string) {
      this.raised.set(desk, Date.now());
      this.add({ kind: 'needs', title: 'Kế hoạch chờ bạn đồng ý', body: nameOf(task), place: { worktreeId: desk, flow: id } });
   }
   // A job the person agreed to could not begin. VI: Việc người dùng đã đồng ý không bắt đầu được.
   stuck(job: string, task: Plan['task'], why: string, desk: string) {
      this.add({ kind: 'needs', title: `Việc chưa bắt đầu được · ${nameOf(task)}`, body: why, place: { worktreeId: desk, flow: job } });
   }

   // `item.room`: the desk of the PM whose turn it was, which began at `since`. A card of that turn has told the person already, so nothing is told and it says false.
   // VI: `item.room`: bàn của PM vừa xong lượt, lượt đó bắt đầu lúc `since`. Thẻ của lượt đó đã báo người dùng rồi, nên không báo gì và trả về false.
   result(item: ResultItem, since = 0) {
      const { room } = item;
      if (room && !item.failed && (!item.text || (this.raised.get(room) ?? 0) >= since)) return false;
      this.add({
         kind: item.failed ? 'failed' : 'done',
         title: `${room ? 'PM' : agentName(item.agent)} ${item.failed ? 'bị lỗi' : room ? 'nhắn bạn' : 'đã xong'} · ${item.worktree}`,
         body: item.text || (item.failed ? 'Lượt vừa rồi bị lỗi.' : 'Đã xong.'),
         place: room ? { worktreeId: room, room: true } : { worktreeId: item.worktreeId, chatId: item.chatId },
      });
      return true;
   }

   // A phone was paired: told at once, whatever is turned off or in front, as the person may not be the one who did it.
   // VI: Một điện thoại vừa được ghép: báo ngay, dù thông báo đang tắt hay cửa sổ đang ở trước, vì người ghép có thể không phải
   // VI: người dùng.
   paired(name: string) {
      this.send({ kind: 'needs', title: 'Flowie AI', body: `Phone paired · Đã ghép điện thoại: ${name}`, place: { activity: true } });
   }

   // For the app in front only; the quiet hours hold for it too. VI: Chỉ cho app đang ở phía trước; giờ yên lặng cũng áp dụng cho nó.
   heard(kind: Heard, place: Place) {
      if (this.host.focused() && !quiet(this.host.settings())) this.host.sound(kind, place);
   }

   private add(notice: Notice) {
      if (this.host.focused()) return this.heard(notice.kind === 'needs' ? 'needs' : 'done', notice.place);
      const settings = this.host.settings();
      if (!settings[notice.kind] || quiet(settings)) return;
      this.waiting.push(notice);
      if (!this.timer) this.timer = setTimeout(() => this.flush(), GATHER_MS);
   }

   // One notice as it is; several as one that opens Activity. VI: Một thông báo giữ nguyên; nhiều thì gộp làm một, mở Activity.
   private flush() {
      this.timer = undefined;
      const all = this.waiting.splice(0);
      if (!all.length || this.host.focused()) return;
      const notice: Notice =
         all.length === 1
            ? all[0]
            : {
                 kind: all.some(({ kind }) => kind === 'needs') ? 'needs' : all[0].kind,
                 title: all.some(({ kind }) => kind === 'needs')
                    ? `${all.filter(({ kind }) => kind === 'needs').length} việc cần bạn`
                    : `${all.length} lượt đã kết thúc`,
                 body: all.map(({ title }) => title).slice(0, 3).join('\n'),
                 place: { activity: true },
              };
      this.send(notice);
   }

   private send(notice: Notice) {
      if (process.env.FLOWIE_NOTIFY_LOG) {
         try {
            appendFileSync(process.env.FLOWIE_NOTIFY_LOG, `${JSON.stringify(notice)}\n`);
         } catch {
            // The log is for tests only. VI: Log chỉ dùng cho test.
         }
      }
      this.host.show(notice, () => this.host.open(notice.place));
   }
}
