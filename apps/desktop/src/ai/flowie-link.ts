// The person's connection to Flowie and which Flowie project each folder is (DTD-2132). The address and the names shown are
// settings; the token is sealed in a file of its own, together with the address it was given for, and is used only for that
// address: a changed settings file, which agents can write, cannot send it anywhere else.
// VI: Kết nối của người dùng tới Flowie và mỗi thư mục ứng với dự án Flowie nào (DTD-2132). Địa chỉ và các tên để hiện là cài
// VI: đặt; token được niêm trong file riêng, cùng địa chỉ mà nó được cấp cho, và chỉ dùng cho địa chỉ đó: file cài đặt bị sửa,
// VI: thứ agent ghi được, không thể đưa token đi nơi khác.
import { readFileSync, rmSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { byStatus, shownTasks, statusColor } from '../ai-ui/task-view';
import type { PhoneTaskPage, PhoneTasks } from '../mobile/protocol';
import type { Words } from './flow';
import type { NewTask } from './flow-pm';
import { FlowieProblem, FlowieServer, flowieAddress, repositoryKey, type FlowieTrouble } from './flowie';
import { git, Problem } from './git';
import type { Store } from './store';
import type { TaskFacts } from './task-brief';
import type { FlowieCategory, FlowieComment, FlowieConnection, FlowieProject, FlowieRepository, FlowieRights, FlowieTask, FlowieTeam, Named, NewFlowieTask } from './types';
import { writeWhole } from './whole-file';

// Answers that end a request before anything was written. VI: Những câu trả lời chấm dứt yêu cầu trước khi có gì được ghi.
const SAID_NO: FlowieTrouble[] = ['token', 'scope', 'write', 'role', 'old', 'busy'];

const NEEDED = ['context:read', 'projects:read', 'issues:read'];
// How many projects are asked for their repositories: a connection may ask 60 times a minute.
// shortcut: a match past the first 20 projects is not suggested; have list_projects return repositories when that hurts.
// VI: Hỏi repository của bao nhiêu dự án: một kết nối được hỏi 60 lần mỗi phút.
const MOST_ASKED = 20;

const OPEN: FlowieCategory[] = ['TRIAGE', 'BACKLOG', 'UNSTARTED', 'STARTED'];
const DONE: FlowieCategory[] = ['COMPLETED', 'CANCELED'];
// How far back finished tasks go when they are shown. VI: Task đã xong được lấy lùi về bao xa khi cần hiện.
const DONE_DAYS = 30;
const MOST_COMMENTS = 3;
// How many comments a card reads at a time. VI: Mỗi lần thẻ đọc bao nhiêu bình luận.
const COMMENTS = 20;
const day = (value: unknown) => (typeof value === 'string' ? value.slice(0, 10) : value === null ? null : undefined);

type Sealer = { seal: (text: string) => Promise<Buffer>; open: (sealed: Buffer) => Promise<string> };

export class FlowieLink {
   private secret: Promise<{ address: string; token: string } | undefined> | undefined;
   private projects: FlowieProject[] = [];
   private readonly repositories = new Map<string, string[]>();
   private readonly people = new Map<string, string>();

   constructor(
      private readonly store: Store,
      private readonly file: string,
      private readonly ask: ConstructorParameters<typeof FlowieServer>[0],
      private readonly sealer: Sealer
   ) {}

   get connection(): FlowieConnection | undefined {
      return this.store.get().settings.flowie;
   }

   private kept() {
      return (this.secret ??= (async () => {
         try {
            return JSON.parse(await this.sealer.open(readFileSync(this.file))) as { address: string; token: string };
         } catch {
            return undefined;
         }
      })());
   }

   // The server the person connected to; undefined before they have. VI: Server mà người dùng đã kết nối; undefined khi chưa.
   async server() {
      const { connection } = this;
      if (!connection) return undefined;
      const kept = await this.kept();
      if (!kept || kept.address !== connection.address) throw new FlowieProblem('token');
      return new FlowieServer(this.ask, connection.address, kept.token);
   }

   private async connected() {
      const server = await this.server();
      if (!server) throw new Problem('Chưa kết nối Flowie.', 'Flowie is not connected.');
      return server;
   }

   // Tries the address and the token, and keeps them only when they work: what was connected before stays as it was otherwise.
   // An empty token means the one kept, for the address it is kept for. `sealed` is false when the system would not seal it, and
   // the connection then lasts until the app quits.
   // VI: Thử địa chỉ và token, và chỉ giữ khi chúng dùng được: nếu không, kết nối trước đó vẫn nguyên. Token để trống nghĩa là token
   // VI: đang giữ, cho đúng địa chỉ của nó. `sealed` là false khi hệ thống không cho niêm, và kết nối chỉ giữ tới lúc thoát app.
   async connect(typed: string, pasted: string): Promise<{ connection: FlowieConnection; sealed: boolean }> {
      const address = flowieAddress(typed);
      const kept = await this.kept();
      const token = pasted.trim() || (kept?.address === address ? kept.token : '');
      if (!token) throw new Problem('Dán token của kết nối MCP cho địa chỉ này.', 'Paste the token of an MCP connection for this address.');
      if (!/^[\x21-\x7e]+$/.test(token)) throw new FlowieProblem('token');
      const server = new FlowieServer(this.ask, address, token);
      const access = await server.call<{ workspaceId: string; scopes: string[]; userId?: string; userName?: string }>('get_my_access');
      if (!Array.isArray(access.scopes)) throw new FlowieProblem('address');
      if (NEEDED.some((scope) => !access.scopes.includes(scope))) throw new FlowieProblem('scope');
      const { items } = await server.call<{ items: { id: string; name: string; slug: string }[] }>('list_workspaces');
      const workspace = items.find(({ id }) => id === access.workspaceId);
      if (!workspace) throw new FlowieProblem('address');
      const connection: FlowieConnection = {
         address,
         workspace: { id: workspace.id, name: workspace.name, slug: workspace.slug },
         ...(access.userId && { person: { id: access.userId, name: access.userName ?? '' } }),
      };
      const sealed = await this.sealer.seal(JSON.stringify({ address, token })).then(
         (text) => (writeWhole(this.file, text, { mode: 0o600 }), true),
         // The old token must not come back at the next start. VI: Token cũ không được quay lại ở lần mở sau.
         () => (rmSync(this.file, { force: true }), false)
      );
      this.secret = Promise.resolve({ address, token });
      this.repositories.clear();
      this.people.clear();
      this.allowed = undefined;
      this.store.update(({ settings }) => void (settings.flowie = connection));
      this.store.flush();
      return { connection, sealed };
   }

   // Forgets the token and the address; the links stay for the day the same server is connected again.
   // VI: Quên token và địa chỉ; các liên kết vẫn còn cho ngày kết nối lại đúng server đó.
   disconnect() {
      rmSync(this.file, { force: true });
      this.secret = Promise.resolve(undefined);
      this.store.update(({ settings }) => void delete settings.flowie);
      this.store.flush();
   }

   async listProjects() {
      const found = await (await this.connected()).all<FlowieProject>('list_projects');
      this.projects = found.map(({ id, name, identifier, teamId }) => ({ id, name, identifier, teamId }));
      return this.projects;
   }

   // Which projects have the folder's repository: the ones named like it are asked first. Read only when nothing stops it, since
   // it only helps the person choose. VI: Dự án nào có repository của thư mục: hỏi các dự án trùng tên trước. Có gì cản thì thôi,
   // VI: vì đây chỉ là gợi ý cho người chọn.
   async repositoriesFor(repoId: string): Promise<Record<string, FlowieRepository>> {
      const repo = this.repo(repoId);
      const server = await this.connected();
      const own = repositoryKey(await git(repo.path, 'remote', 'get-url', 'origin').catch(() => ''));
      const alike = (one: FlowieProject) => [one.name, one.identifier].some((name) => name?.toLowerCase() === repo.displayName.toLowerCase());
      const asked = this.projects.toSorted((one, other) => Number(alike(other)) - Number(alike(one))).slice(0, MOST_ASKED);
      const answers = await Promise.all(
         asked.map(async ({ id }): Promise<[string, FlowieRepository] | undefined> => {
            try {
               let keys = this.repositories.get(id);
               if (!keys) {
                  const { items } = await server.call<{ items: { repositoryUrl?: string }[] }>('get_project_repositories', { projectId: id });
                  keys = items.map(({ repositoryUrl }) => repositoryKey(repositoryUrl ?? '')).filter((key) => key !== undefined);
                  this.repositories.set(id, keys);
               }
               return [id, !keys.length ? 'none' : own && keys.includes(own) ? 'same' : 'other'];
            } catch {
               return undefined;
            }
         })
      );
      return Object.fromEntries(answers.filter((one) => one !== undefined));
   }

   // A project's tasks: every one not finished, or those finished lately, or whatever changed since `after` (the newest
   // `updatedAt` seen, in the server's own time). VI: Task của một dự án: mọi task chưa xong, hoặc task vừa xong gần đây, hoặc những gì
   // VI: đã đổi từ `after` (`updatedAt` mới nhất đã thấy, theo giờ của chính server).
   async tasks(projectId: string, want: { after?: string; done?: boolean }): Promise<FlowieTask[]> {
      const server = await this.connected();
      const since = new Date(Date.now() - DONE_DAYS * 86_400_000).toISOString();
      const asked = want.after ? [{ updatedAfter: want.after }] : want.done ? DONE.map((category) => ({ category, updatedAfter: since })) : OPEN.map((category) => ({ category }));
      const lists = await Promise.all(asked.map((filter) => server.all<FlowieTask & { subProjectLabels?: Named[] }>('search_issues', { projectId, ...filter })));
      return lists.flat().map(({ id, identifier, title, priority, projectId, teamId, assigneeId, statusName, category, startDate, targetDate, dueDate, updatedAt, version, subProjectLabels, labels }) => ({
         id, identifier, title, priority, projectId, teamId, assigneeId, statusName, category, updatedAt, version, labels, subProjects: subProjectLabels,
         startDate: day(startDate), targetDate: day(targetDate), dueDate: day(dueDate) ?? null,
      }));
   }

   async team(teamId: string): Promise<FlowieTeam> {
      const { statuses, members } = await (await this.connected()).call<FlowieTeam>('list_issue_options', { teamId });
      for (const { id, name } of members) this.people.set(id, name);
      return { statuses: statuses.map(({ name, category }) => ({ name, category, teamId })), members: members.map(({ id, name }) => ({ id, name })) };
   }

   // What the token may change. Asked again until it may do everything: a right given on the web is then seen without a restart.
   // VI: Token được thay đổi những gì. Hỏi lại cho tới khi đủ mọi quyền: quyền vừa cấp trên web được thấy mà không cần mở lại app.
   private allowed: FlowieRights | undefined;
   async rights(): Promise<FlowieRights> {
      if (this.allowed) return this.allowed;
      const { scopes, writesEnabled } = await (await this.connected()).call<{ scopes: string[]; writesEnabled?: boolean }>('get_my_access');
      const may = (...wanted: string[]) => writesEnabled !== false && wanted.every((scope) => scopes.includes(scope));
      const rights = { move: may('issues:transition', 'comments:write'), comment: may('comments:read', 'comments:write'), create: may('issues:write') };
      if (rights.move && rights.comment && rights.create) this.allowed = rights;
      return rights;
   }

   // The teams a task of a project open to every team can be made in. VI: Các team có thể tạo task, với dự án mở cho mọi team.
   async teams(): Promise<Named[]> {
      return (await (await this.connected()).all<Named>('list_teams')).map(({ id, name }) => ({ id, name }));
   }

   // The newest comments first, a page at a time. The server's times are UTC and do not always say so.
   // VI: Bình luận mới nhất trước, từng trang. Giờ của server là UTC nhưng không phải lúc nào cũng ghi rõ.
   async comments(issueId: string, cursor?: string): Promise<{ items: FlowieComment[]; older?: string }> {
      type Page = { items: { id: string; authorId?: string; createdAt: string; content: string; parentCommentId?: string | null }[]; nextCursor?: string | null };
      const { items, nextCursor } = await (await this.connected()).call<Page>('list_comments', { issueId, limit: COMMENTS, ...(cursor && { cursor }) });
      return { items: items.map(({ id, authorId, createdAt, content, parentCommentId }) => ({ id, author: this.people.get(authorId ?? ''), at: Date.parse(/(Z|[+-]\d\d:\d\d)$/.test(createdAt) ? createdAt : `${createdAt}Z`), text: content, reply: !!parentCommentId })), older: nextCursor ?? undefined };
   }

   private async change<T>(tool: string, key: string, args: Record<string, unknown>) {
      try {
         return await (await this.connected()).write<T>(tool, key, args);
      } catch (cause) {
         // A right taken back since. VI: Quyền đã bị thu lại từ lúc đó.
         if (cause instanceof FlowieProblem && cause.kind === 'write') this.allowed = undefined;
         throw cause;
      }
   }

   async comment(issueId: string, content: string, key: string) {
      await this.change('add_comment', key, { issueId, content });
   }

   // `version` is the one the person saw: a task changed since is left alone. The server asks for a reason and keeps it as a comment.
   // VI: `version` là bản người dùng đã thấy: task đã đổi từ lúc đó thì để nguyên. Server đòi lý do và lưu nó thành bình luận.
   async move({ id, version, status, reason }: { id: string; version: number; status: string; reason: string }, key: string): Promise<Pick<FlowieTask, 'statusName' | 'category' | 'version'>> {
      const done = await this.change<{ version: number; status: { name: string; category: FlowieCategory } }>('transition_issue', key, { issueId: id, expectedVersion: version, status, reason });
      return { version: done.version, statusName: done.status.name, category: done.status.category };
   }

   async create({ description, ...task }: NewFlowieTask, key: string) {
      return this.change<{ id: string; identifier: string }>('create_issue', key, { ...task, description: description || null });
   }

   // The task of a plan the person agreed to (flow-pm.ts). Sent again with the same key, it is the same task.
   // VI: Task của một kế hoạch mà người dùng đã đồng ý (flow-pm.ts). Gửi lại với cùng key thì vẫn là task đó.
   // `project`: the one on the card, and no other gets it. `refused`: it is certain that no task was made; any other failure is thrown, as the
   // answer may have been lost on the way. VI: `project`: dự án ghi trên thẻ, và không dự án nào khác nhận task này. `refused`: chắc chắn chưa tạo task nào;
   // VI: lỗi khác thì ném ra, vì có thể chỉ mất câu trả lời trên đường về.
   async createFor(repoId: string, { title, description, project }: NewTask, key: string): Promise<string | { refused: Words }> {
      const no = (vi: string, en: string) => ({ refused: { vi, en } });
      const link = this.repo(repoId).flowie;
      if (!link || link.address !== this.connection?.address) return no('Dự án này không còn liên kết với Flowie.', 'This project is no longer linked to Flowie.');
      if (link.projectId !== project.id) return no(`Dự án này nay liên kết với “${link.name}”, không phải “${project.name}” như trên thẻ bạn đã đồng ý.`, `This project is linked to “${link.name}” now, not to “${project.name}” as on the card you agreed to.`);
      const teams = link.teamId ? [] : await this.teams();
      const teamId = link.teamId ?? (teams.length === 1 ? teams[0]!.id : undefined);
      if (!teamId) return no('Dự án này mở cho nhiều team nên Flowie không biết tạo task ở team nào. Hãy tạo task ở trang Việc.', 'This project is open to several teams, so Flowie does not know in which one to make the task. Make it in the Tasks page.');
      try {
         return (await this.create({ projectId: link.projectId, teamId, title, description, priority: 'NONE', assigneeId: null, dueDate: null }, key)).identifier;
      } catch (cause) {
         if (cause instanceof FlowieProblem && !SAID_NO.includes(cause.kind)) throw cause;
         const text = String((cause as Error).message ?? cause).slice(0, 300);
         return cause instanceof Problem ? no(cause.vi, cause.en) : no(text, text);
      }
   }

   // One task in full, for its card and for the brief an agent gets. VI: Một task đầy đủ, cho thẻ của nó và cho bản tóm tắt gửi agent.
   async task(identifier: string): Promise<TaskFacts> {
      type Context = {
         issue: { identifier: string; projectId?: string | null; title: string; description?: string | null; priority?: string; statusId?: string; teamId: string; parentIdentifier?: string | null };
         comments?: { items?: { authorId?: string; createdAt: string; content: string }[] };
         documents?: { items?: { id: string; title: string }[] };
      };
      const server = await this.connected();
      const { issue, comments, documents } = await server.call<Context>('get_issue_context', { issueId: identifier, limit: MOST_COMMENTS });
      const { statuses, members } = await server.call<{ statuses: { id: string; name: string }[]; members: { id: string; name: string }[] }>('list_issue_options', { teamId: issue.teamId });
      for (const { id, name } of members) this.people.set(id, name);
      return {
         identifier: issue.identifier,
         projectId: issue.projectId,
         title: issue.title,
         status: statuses.find(({ id }) => id === issue.statusId)?.name,
         priority: issue.priority,
         parent: issue.parentIdentifier ?? undefined,
         description: issue.description ?? undefined,
         // The server sends the newest first. VI: Server gửi mới nhất trước.
         comments: (comments?.items ?? []).slice(0, MOST_COMMENTS).reverse().map(({ authorId, createdAt, content }) => ({ author: this.people.get(authorId ?? '') ?? 'someone', at: createdAt, text: content })),
         documents: (documents?.items ?? []).map(({ id, title }) => ({ id, title })),
      };
   }

   // What a phone shows of a folder's Flowie project (DTD-2170): the same columns, order and colours as the Tasks tile.
   // VI: Những gì điện thoại hiện từ dự án Flowie của một thư mục (DTD-2170): cùng cột, thứ tự và màu với ô Tasks.
   async phoneTasks(repoId: string, done: boolean): Promise<PhoneTasks> {
      const { projectId, teamId, name } = this.linked(repoId);
      const me = this.connection!.person?.id;
      const [open, ended] = await Promise.all([this.tasks(projectId, {}), done ? this.tasks(projectId, { done: true }) : []]);
      const teams = teamId ? [teamId] : [...new Set(open.map((task) => task.teamId))].slice(0, 5);
      const statuses = (await Promise.all(teams.map((id) => this.team(id)))).flatMap((team) => team.statuses);
      const tasks = shownTasks([...new Map([...open, ...ended].map((task) => [task.id, task])).values()], { mine: false, priority: '', done }, '', me, String);
      return {
         project: name,
         person: !!me,
         columns: byStatus(tasks, { statuses, members: [] }, done).map((column) => {
            const color = statusColor(column.name, column.category);
            return {
               name: column.name,
               category: column.category,
               color: color.startsWith('#') ? color : undefined,
               tasks: column.tasks.map(({ identifier, title, priority, assigneeId, dueDate, labels = [], subProjects = [] }) => ({
                  id: identifier, title, priority, mine: !!me && assigneeId === me, who: this.people.get(assigneeId ?? ''), due: dueDate ?? undefined, tags: [...subProjects, ...labels].map((tag) => tag.name),
               })),
            };
         }),
      };
   }

   // Only a task of that project: a phone names it, and the token may read more. VI: Chỉ task của dự án đó: tên task do điện thoại nêu, còn token có thể đọc được nhiều hơn.
   async phoneTask(repoId: string, identifier: string): Promise<PhoneTaskPage> {
      const { projectId, name } = this.linked(repoId);
      const { identifier: id, title, status, parent, description, comments, documents, ...task } = await this.task(identifier);
      if (task.projectId !== projectId) throw new Problem(`Task này không thuộc dự án ${name}.`, `This task is not in the project ${name}.`);
      const { address, workspace } = this.connection!;
      return { id, title, status, parent, text: description, comments, documents: documents.map((one) => one.title), link: `${address}/${workspace.slug}/issue/${id}` };
   }

   private linked(repoId: string) {
      const { displayName, flowie } = this.repo(repoId);
      if (!this.connection) throw new Problem('Máy tính này chưa kết nối Flowie. Trên máy tính, mở Cài đặt › Flowie, nhập địa chỉ và token.', 'This computer is not connected to Flowie. On the computer, open Settings › Flowie and enter the address and the token.');
      if (flowie?.address !== this.connection.address) {
         throw new Problem(`Dự án ${displayName} chưa liên kết với dự án Flowie nào. Trên máy tính, mở Cài đặt › Flowie rồi chọn dự án cho nó.`, `${displayName} is not linked to a Flowie project. On the computer, open Settings › Flowie and choose one for it.`);
      }
      return flowie;
   }

   // Whether an agent has Flowie's MCP server in its own settings, so it can read more than the brief and report back. Undefined
   // for agents whose settings are not known here.
   // VI: Agent có MCP server của Flowie trong cài đặt riêng của nó không, để đọc được nhiều hơn bản tóm tắt và báo lại. Undefined với
   // VI: agent mà ở đây không biết cài đặt của nó.
   async reaches(agent: string, folder?: string): Promise<boolean | undefined> {
      const files = {
         claude: [join(process.env.CLAUDE_CONFIG_DIR || homedir(), '.claude.json'), ...(folder ? [join(folder, '.mcp.json')] : [])],
         codex: [join(process.env.CODEX_HOME || join(homedir(), '.codex'), 'config.toml')],
      }[agent];
      if (!files || !this.connection) return undefined;
      const wanted = `${this.connection.address.replace(/^https?:/, '')}/mcp`.toLowerCase();
      const texts = await Promise.all(files.map((file) => readFile(file, 'utf8').catch(() => '')));
      return texts.some((text) => text.toLowerCase().includes(wanted));
   }

   private repo(repoId: string) {
      const repo = this.store.get().repos.find(({ id }) => id === repoId);
      if (!repo) throw new Problem('Dự án này không còn nữa.', 'This project is gone.');
      return repo;
   }

   // Links a folder's project to one of the projects listed last, or to none. VI: Liên kết dự án của một thư mục với một trong các dự án vừa liệt kê, hoặc bỏ.
   link(repoId: string, projectId: string | null) {
      const repo = this.repo(repoId);
      const { connection } = this;
      const project = this.projects.find(({ id }) => id === projectId);
      if (projectId && (!project || !connection)) throw new Problem('Dự án Flowie này không còn trong danh sách.', 'This Flowie project is no longer listed.');
      this.store.update(() => {
         if (!project) delete repo.flowie;
         else repo.flowie = { address: connection!.address, projectId: project.id, name: project.name, identifier: project.identifier, teamId: project.teamId };
      });
   }
}
