// The person's connection to Flowie and which Flowie project each folder is (DTD-2132). The address and the names shown are
// settings; the token is sealed in a file of its own, together with the address it was given for, and is used only for that
// address: a changed settings file, which agents can write, cannot send it anywhere else.
// VI: Kết nối của người dùng tới Flowie và mỗi thư mục ứng với dự án Flowie nào (DTD-2132). Địa chỉ và các tên để hiện là cài
// VI: đặt; token được niêm trong file riêng, cùng địa chỉ mà nó được cấp cho, và chỉ dùng cho địa chỉ đó: file cài đặt bị sửa,
// VI: thứ agent ghi được, không thể đưa token đi nơi khác.
import { readFileSync, rmSync } from 'node:fs';
import { FlowieProblem, FlowieServer, flowieAddress, repositoryKey } from './flowie';
import { git, Problem } from './git';
import type { Store } from './store';
import type { FlowieConnection, FlowieProject, FlowieRepository } from './types';
import { writeWhole } from './whole-file';

const NEEDED = ['context:read', 'projects:read', 'issues:read'];
// How many projects are asked for their repositories: a connection may ask 60 times a minute.
// shortcut: a match past the first 20 projects is not suggested; have list_projects return repositories when that hurts.
// VI: Hỏi repository của bao nhiêu dự án: một kết nối được hỏi 60 lần mỗi phút.
const MOST_ASKED = 20;

type Sealer = { seal: (text: string) => Promise<Buffer>; open: (sealed: Buffer) => Promise<string> };

export class FlowieLink {
   private secret: Promise<{ address: string; token: string } | undefined> | undefined;
   private projects: FlowieProject[] = [];
   private readonly repositories = new Map<string, string[]>();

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
      this.secret = Promise.resolve({ address, token });
      this.repositories.clear();
      const sealed = await this.sealer.seal(JSON.stringify({ address, token })).then(
         (text) => (writeWhole(this.file, text, { mode: 0o600 }), true),
         // The old token must not come back at the next start. VI: Token cũ không được quay lại ở lần mở sau.
         () => (rmSync(this.file, { force: true }), false)
      );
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
