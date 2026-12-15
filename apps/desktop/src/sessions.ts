import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import type { Repository, Workspace } from './git';
import { isTask } from './git';

/**
 * The coding agents a session can start, with the models their command line accepts by name. A model
 * left out runs with the agent's own default. Terminal is a plain shell.
 * VI: Các coding agent mà một phiên có thể mở, kèm các model mà dòng lệnh của chúng nhận theo tên. Không
 * VI: chọn model thì agent dùng model mặc định của nó. Terminal là shell thường.
 */
export const AGENTS = {
   claude: { models: ['opus', 'sonnet', 'haiku'] },
   codex: { models: [] as string[] },
   terminal: { models: [] as string[] },
} as const;
export type AgentId = keyof typeof AGENTS;

/**
 * A session: an agent working in one or more folders, the first being where it runs. It is not tied to
 * a task or a branch; `task` only names it and tells the agent what to read.
 * VI: Một phiên: một agent làm việc trong một hay nhiều thư mục, thư mục đầu là nơi nó chạy. Phiên không
 * VI: gắn với task hay nhánh; `task` chỉ để đặt tên và cho agent biết cần đọc gì.
 */
export type Session = {
   id: string;
   name: string;
   folders: string[];
   agent: AgentId;
   model?: string;
   task?: string;
   created: number;
};

const MOST_FOLDERS = 5;

export const isAgent = (value: unknown): value is AgentId =>
   typeof value === 'string' && Object.hasOwn(AGENTS, value);

// A name is only shown, never used as a path or an argument, so it only has to be short and printable.
// VI: Tên chỉ để hiện, không bao giờ dùng làm đường dẫn hay tham số, nên chỉ cần ngắn và in được.
export const cleanName = (value: unknown) =>
   typeof value === 'string'
      ? value
           .replace(/[\p{Cc}\p{Cf}]/gu, ' ')
           .trim()
           .slice(0, 80)
      : '';

// A folder goes into the agent's command line, so characters a shell would read are refused.
// VI: Thư mục đi vào dòng lệnh của agent, nên ký tự mà shell sẽ diễn giải đều bị từ chối.
export const isSafeFolder = (path: string) => !/["$`%\r\n]/.test(path);

export function readSessions(file: string): Session[] {
   try {
      const list = JSON.parse(readFileSync(file, 'utf8'));
      return Array.isArray(list) ? list.filter(isSession) : [];
   } catch {
      return [];
   }
}

export const writeSessions = (file: string, list: Session[]) =>
   writeFileSync(file, JSON.stringify(list, null, 1));

function isSession(value: any): value is Session {
   return (
      typeof value?.id === 'string' &&
      Array.isArray(value.folders) &&
      value.folders.length > 0 &&
      value.folders.every((folder: unknown) => typeof folder === 'string') &&
      isAgent(value.agent)
   );
}

/**
 * Checks what the pane asks for and makes the session. `folders` must be code folders on the list or,
 * when a branch was made, the folders of that branch; the model must be one the agent names.
 * VI: Kiểm tra những gì pane yêu cầu rồi tạo phiên. `folders` phải là thư mục code có trong danh sách,
 * VI: hoặc thư mục của nhánh vừa tạo; model phải là model mà agent có.
 */
export function makeSession(value: {
   name?: unknown;
   folders: string[];
   agent: unknown;
   model?: unknown;
   task?: unknown;
}): Session {
   if (!isAgent(value.agent)) throw new Error('Unknown agent.');
   const models: readonly string[] = AGENTS[value.agent].models;
   const model =
      typeof value.model === 'string' && models.includes(value.model) ? value.model : undefined;
   const task = isTask(value.task) ? value.task : undefined;
   if (!value.folders.length || value.folders.length > MOST_FOLDERS)
      throw new Error('1 to 5 folders.');
   return {
      id: randomUUID(),
      name: cleanName(value.name) || task || '',
      folders: value.folders,
      agent: value.agent,
      model,
      task,
      created: Date.now(),
   };
}

export type Entry = Workspace & {
   key: string;
   session?: Omit<Session, 'id' | 'created'>;
};

/**
 * Lists each session under the code folder it runs in, whether that is the folder itself or a branch
 * folder of it, and keeps every branch folder no session runs in as an entry of its own, so nothing made
 * before sessions existed goes missing. A session whose first folder is gone is not listed.
 * VI: Liệt kê mỗi phiên dưới thư mục code nơi nó chạy, dù đó là chính thư mục hay thư mục nhánh của nó, và
 * VI: giữ mỗi thư mục nhánh chưa có phiên nào chạy thành một mục riêng, để không mất gì đã tạo từ trước khi
 * VI: có phiên. Phiên có thư mục đầu đã mất thì không được liệt kê.
 */
export function withSessions(repositories: Repository[], sessions: Session[]) {
   return repositories.map((repository) => {
      const entries: Entry[] = [];
      const used = new Set<string>();
      for (const session of sessions) {
         const [first] = session.folders;
         const worktree = repository.workspaces.find(({ path }) => path === first);
         const here = first === repository.path && !repository.missing;
         if (!worktree && !here) continue;
         if (!session.folders.every((folder) => existsSync(folder))) continue;
         used.add(first);
         const { id, created, ...rest } = session;
         entries.push({
            key: id,
            path: first,
            branch: worktree?.branch ?? repository.branch ?? '',
            session: rest,
         });
      }
      for (const workspace of repository.workspaces) {
         if (!used.has(workspace.path)) entries.push({ ...workspace, key: workspace.path });
      }
      return { ...repository, workspaces: entries };
   });
}

export const sessionsOk = (folders: string[]) =>
   folders.length > 0 &&
   folders.length <= MOST_FOLDERS &&
   new Set(folders).size === folders.length &&
   folders.every(isSafeFolder);
