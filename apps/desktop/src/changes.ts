import { exec, execFile } from 'node:child_process';
import { mkdtemp, open, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, sep } from 'node:path';
import { promisify } from 'node:util';
import { personPath } from './agents';
import { BASE, checkBranch, git, Problem, remoteName, runGit } from './git';

const MOST_TEXT = 2 ** 20;
const MOST_LINES = 5000;
const MOST_COLUMNS = 1000;
const MINUTES = 60_000;

export type Change = { name: string; status: string; added?: number; removed?: number };
export type Changes = Awaited<ReturnType<typeof changes>>;
export type Diff = { lines: string[]; cut: boolean; binary: boolean };
export type Request = { title: string; body: string; base: string };

async function branchOf(path: string) {
   const branch = await git(path, 'branch', '--show-current');
   if (branch) return branch;
   throw new Problem(
      'Workspace này không đứng trên nhánh nào. Hãy mở terminal và chuyển về một nhánh.',
      'This workspace is not on a branch. Open the terminal and switch to one.'
   );
}

// What is compared with: the last commit, or where the branch left its base.
// VI: Mốc để so sánh: commit gần nhất, hoặc chỗ nhánh tách khỏi nhánh gốc.
async function startOf(path: string, usualBase: string) {
   const branch = await git(path, 'branch', '--show-current');
   const base =
      (await git(path, 'config', '--get', `branch.${branch}.${BASE}`).catch(() => '')) || usualBase;
   const start = await git(path, 'merge-base', 'HEAD', `refs/remotes/origin/${base}`).catch(
      () => ''
   );
   return { branch, base, start };
}

async function revision(path: string, usualBase: string, all: boolean) {
   if (!all) return 'HEAD';
   const { base, start } = await startOf(path, usualBase);
   if (start) return start;
   throw new Problem(
      `Không tìm thấy nhánh gốc origin/${base} trên máy này.`,
      `The base branch origin/${base} is not on this computer.`
   );
}

export async function changes(path: string, usualBase: string, all: boolean) {
   const { branch, base, start } = await startOf(path, usualBase);
   const from = await revision(path, usualBase, all);
   const published = `refs/remotes/origin/${branch}`;
   const [tracked, untracked, commits, isPublished] = await Promise.all([
      git(path, 'diff', '--raw', '--numstat', '--no-renames', '--no-ext-diff', '-z', from),
      git(path, 'ls-files', '--others', '--exclude-standard', '-z'),
      start ? git(path, 'log', '--format=%h %s', '--max-count=50', `${start}..HEAD`) : '',
      git(path, 'rev-parse', '--verify', '--quiet', published).then(
         () => true,
         () => false
      ),
   ]);
   const known = isPublished ? [`^${published}`] : start ? [`^${start}`] : ['--not', '--remotes'];
   const files = readChanges(tracked);
   for (const name of untracked.split('\0').filter(Boolean)) files.push({ name, status: '?' });
   return {
      branch,
      base,
      files,
      commits: commits
         .split('\n')
         .filter(Boolean)
         .map((line) => ({ hash: line.split(' ')[0], subject: line.replace(/^\S+ /, '') })),
      unpushed: Number(await git(path, 'rev-list', '--count', 'HEAD', ...known)),
      isPublished,
   };
}

// How much a workspace has changed since it left its base.
// VI: Workspace đã thay đổi bao nhiêu kể từ khi tách khỏi nhánh gốc.
export async function summary(path: string, usualBase: string) {
   const { start } = await startOf(path, usualBase);
   const text = await git(path, 'diff', '--shortstat', '--no-ext-diff', start || 'HEAD');
   const count = (what: string) => Number(new RegExp(`(\\d+) ${what}`).exec(text)?.[1] ?? 0);
   const untracked = await git(path, 'ls-files', '--others', '--exclude-standard', '-z');
   return {
      added: count('insertion'),
      removed: count('deletion'),
      untracked: untracked.split('\0').filter(Boolean).length,
   };
}

export async function listFiles(path: string) {
   const text = await git(path, 'ls-files', '--cached', '--others', '--exclude-standard', '-z');
   return [...new Set(text.split('\0').filter(Boolean))].sort();
}

// Only to read. A link that leads out of the workspace is not followed.
// VI: Chỉ để xem. Không đi theo link trỏ ra ngoài workspace.
export async function readFile(path: string, _base: string, name: string): Promise<Diff> {
   const file = await realpath(join(path, name)).catch(() => {
      throw new Problem('File này không còn nữa.', 'This file is gone.');
   });
   if (!file.startsWith((await realpath(path)) + sep)) {
      throw new Problem('File này nằm ngoài workspace.', 'This file is outside the workspace.');
   }
   const handle = await open(file);
   try {
      const { size } = await handle.stat();
      const { buffer, bytesRead } = await handle.read(
         Buffer.alloc(Math.min(size, MOST_TEXT) || 1),
         0
      );
      const content = buffer.subarray(0, bytesRead);
      if (content.includes(0)) return { lines: [], cut: false, binary: true };
      const lines = content.toString('utf8').split(/\r?\n/);
      const short = shorten(lines);
      return { ...short, cut: short.cut || size > MOST_TEXT, binary: false };
   } finally {
      await handle.close();
   }
}

const shorten = (lines: string[]) => ({
   lines: lines.slice(0, MOST_LINES).map((line) => line.slice(0, MOST_COLUMNS)),
   cut: lines.length > MOST_LINES || lines.some((line) => line.length > MOST_COLUMNS),
});

// Git lists each file with its status first, and then each file with its line counts.
// VI: Git liệt kê từng file kèm trạng thái trước, rồi tới từng file kèm số dòng.
function readChanges(text: string) {
   const files = new Map<string, Change>();
   const parts = text.split('\0').values();
   for (const part of parts) {
      const counts = /^(\d+|-)\t(\d+|-)\t(.*)$/s.exec(part);
      if (part.startsWith(':')) {
         const name = parts.next().value!;
         files.set(name, files.get(name) ?? { name, status: part.at(-1)! });
      } else if (counts && counts[1] !== '-') {
         const file = files.get(counts[3]);
         if (file) Object.assign(file, { added: +counts[1], removed: +counts[2] });
      }
   }
   return [...files.values()];
}

export async function fileDiff(
   path: string,
   usualBase: string,
   all: boolean,
   { name, status }: Change
): Promise<Diff> {
   const args = ['diff', '--no-color', '--no-ext-diff', '--no-renames'];
   const what =
      status === '?'
         ? ['--no-index', '--', '/dev/null', name]
         : [await revision(path, usualBase, all), '--', name];
   let cut = false;
   const text = await runGit(path, [...args, ...what], { maxBuffer: MOST_TEXT }).catch((error) => {
      const { code, stdout } = error.cause ?? {};
      cut = code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER';
      // With --no-index, 1 only means that there is a difference.
      // VI: Với --no-index, mã 1 chỉ có nghĩa là có khác biệt.
      if (cut || (status === '?' && code === 1 && stdout)) return (stdout as string).trim();
      throw error;
   });
   const lines = text.split('\n');
   const first = lines.findIndex((line) => line.startsWith('@@'));
   const body = first < 0 ? [] : lines.slice(first);
   const short = shorten(body);
   return { ...short, cut: cut || short.cut, binary: first < 0 && /^Binary files /m.test(text) };
}

// Only what was chosen, even when an agent has already staged something else.
// VI: Chỉ những gì được chọn, kể cả khi agent đã stage sẵn thứ khác.
export async function commit(path: string, files: Change[], message: string) {
   if (!files.length) throw new Problem('Chưa chọn file nào.', 'No file is chosen.');
   const PATH = await personPath();
   const named = ['--pathspec-from-file=-', '--pathspec-file-nul'];
   const listed = (list: Change[]) => ({ PATH, input: list.map(({ name }) => name).join('\0') });
   const untracked = files.filter(({ status }) => status === '?');
   if (untracked.length) await runGit(path, ['add', ...named], listed(untracked));
   await runGit(path, ['commit', '--quiet', '-m', message, ...named], listed(files));
}

// There is no way to force: when the server has something newer, git refuses and says so.
// VI: Không có cách ép: khi server có thứ mới hơn, git từ chối và nói rõ.
export async function push(path: string) {
   const ref = `refs/heads/${await branchOf(path)}`;
   const args = ['push', '--quiet', '--set-upstream', 'origin', `${ref}:${ref}`];
   await runGit(path, args, { PATH: await personPath() });
}

type Place = { github: string } | { organization: string; project: string; repository: string };

export function placeOf(remote: string): Place | undefined {
   const name = remoteName(remote);
   const github = /^github\.com[:/]([\w.-]+\/[\w.-]+)$/i.exec(name);
   if (github) return { github: github[1] };
   const ssh = /^ssh\.dev\.azure\.com[:/]v3\/([^/]+)\/([^/]+)\/([^/]+)$/i.exec(name);
   const web =
      /^(?:dev\.azure\.com\/([^/]+)|([^/.]+)\.visualstudio\.com(?:\/DefaultCollection)?)(?:\/([^/]+))?\/_git\/([^/]+)$/i.exec(
         name
      );
   const parts = ssh?.slice(1) ?? (web && [web[1] ?? web[2], web[3] ?? web[4], web[4]]);
   if (!parts) return;
   const [organization, project, repository] = parts.map(decodeURIComponent);
   // These go through a shell, so a name with a character that means something there is refused.
   // VI: Các tên này đi qua shell, nên tên có ký tự mang nghĩa riêng ở đó bị từ chối.
   const plain = /^[\p{L}\p{M}\p{N} ._()-]+$/u;
   if (![organization, project, repository].every((part) => plain.test(part))) return;
   return { organization, project, repository };
}

async function placeFor(path: string) {
   const place = placeOf(await git(path, 'remote', 'get-url', 'origin'));
   if (place) return place;
   throw new Problem(
      'App chỉ làm được với pull request trên GitHub và Azure DevOps.',
      'The app works with pull requests on GitHub and Azure DevOps only.'
   );
}

async function tool(
   start: (options: { cwd: string; env: NodeJS.ProcessEnv }) => Promise<{ stdout: string }>,
   cwd: string,
   name: string
) {
   const env = { ...process.env, PATH: await personPath(), GH_PROMPT_DISABLED: '1' };
   try {
      return (await start({ cwd, env })).stdout.trim();
   } catch (error) {
      const { code, stderr, stdout } = error as {
         code?: unknown;
         stderr?: string;
         stdout?: string;
      };
      if (code === 'ENOENT' || code === 127) {
         throw new Problem(
            `Máy này chưa cài ${name}.`,
            `${name} is not installed on this computer.`
         );
      }
      throw new Error(stderr?.trim() || stdout?.trim() || String(error));
   }
}

const gh = (args: string[], input = '') =>
   tool(
      (options) => {
         const started = promisify(execFile)('gh', args, { ...options, timeout: 2 * MINUTES });
         started.child.stdin!.on('error', () => {}).end(input);
         return started;
      },
      dirname(process.execPath),
      'GitHub CLI (gh)'
   );

// On Windows `az` is a script, which only a shell can start. So the person's own words never go on the
// command line: az reads them from files in a folder made for this one command.
// VI: Trên Windows `az` là một script, chỉ shell mới chạy được. Vì vậy chữ người dùng viết không bao giờ
// VI: nằm trên dòng lệnh: az đọc chúng từ file trong một thư mục tạo riêng cho lệnh này.
async function az(
   command: string,
   place: Exclude<Place, { github: string }>,
   files: Record<string, string> = {}
) {
   const folder = await mkdtemp(join(tmpdir(), 'flowie-pull-request-'));
   try {
      for (const [name, text] of Object.entries(files)) await writeFile(join(folder, name), text);
      const { organization, project, repository } = place;
      const where = `--organization "https://dev.azure.com/${organization}" --project "${project}" --repository "${repository}"`;
      const line = `az repos pr ${command} ${where} --detect false --only-show-errors --output tsv`;
      return await tool(
         (options) =>
            promisify(exec)(line, { ...options, timeout: 2 * MINUTES, windowsHide: true }),
         folder,
         'Azure CLI (az)'
      );
   } finally {
      await rm(folder, { recursive: true, force: true });
   }
}

function azureLink({ organization, project, repository }: Record<string, string>, id: string) {
   if (!/^\d+$/.test(id)) return;
   const way = [organization, project, '_git', repository, 'pullrequest', id];
   return `https://dev.azure.com/${way.map(encodeURIComponent).join('/')}`;
}

// The open pull request of this branch, if any.
// VI: Pull request đang mở của nhánh này, nếu có.
export async function findPullRequest(path: string) {
   const [branch, place] = [await branchOf(path), await placeFor(path)];
   if ('github' in place) {
      const which = ['--repo', place.github, '--head', branch, '--state', 'open'];
      const list = JSON.parse(await gh(['pr', 'list', ...which, '--json', 'url']));
      return list[0]?.url as string | undefined;
   }
   await checkBranch(path, branch);
   const which = `--source-branch "${branch}" --status active --query "[0].pullRequestId"`;
   return azureLink(place, await az(`list ${which}`, place));
}

type Check = Record<string, string | undefined>;
export type PullRequest = {
   url: string;
   title?: string;
   state?: string;
   checks?: { name: string; result: 'passed' | 'failed' | 'running' | 'skipped'; link: string }[];
};

// GitHub answers with two kinds: jobs of Actions, and states other services report.
// VI: GitHub trả về hai loại: job của Actions, và trạng thái do dịch vụ khác báo.
function readCheck(check: Check) {
   const ended = check.state ?? (check.status === 'COMPLETED' ? check.conclusion : undefined);
   const result =
      ended === 'SUCCESS' || ended === 'NEUTRAL'
         ? 'passed'
         : ended === 'SKIPPED'
           ? 'skipped'
           : !ended || ended === 'PENDING' || ended === 'EXPECTED'
             ? 'running'
             : 'failed';
   const name = [check.workflowName, check.name ?? check.context].filter(Boolean).join(' · ');
   return { name, result, link: check.detailsUrl ?? check.targetUrl ?? '' } as const;
}

// The newest pull request of this branch, merged and closed ones too, with its checks.
// VI: Pull request mới nhất của nhánh này, kể cả đã merge hay đã đóng, kèm các bước kiểm tra.
export async function readPullRequest(path: string): Promise<PullRequest | undefined> {
   const [branch, place] = [await branchOf(path), await placeFor(path)];
   if (!('github' in place)) {
      const url = await findPullRequest(path);
      return url ? { url } : undefined;
   }
   const which = ['--repo', place.github, '--head', branch, '--state', 'all', '--limit', '1'];
   const fields = 'url,title,state,isDraft,statusCheckRollup';
   const [found] = JSON.parse(await gh(['pr', 'list', ...which, '--json', fields]));
   if (!found) return;
   const { url, title, state, isDraft, statusCheckRollup } = found;
   return {
      url,
      title,
      state: isDraft && state === 'OPEN' ? 'DRAFT' : state,
      checks: (statusCheckRollup ?? []).map(readCheck),
   };
}

export async function createPullRequest(path: string, { title, body, base }: Request) {
   const [branch, place] = [await branchOf(path), await placeFor(path)];
   await checkBranch(path, branch);
   await checkBranch(path, base);
   await push(path);
   if ('github' in place) {
      const which = ['--repo', place.github, '--head', branch, '--base', base];
      const output = await gh(
         ['pr', 'create', ...which, `--title=${title}`, '--body-file', '-'],
         body
      );
      return output.split('\n').at(-1);
   }
   const which = `--source-branch "${branch}" --target-branch "${base}"`;
   const texts = '--title @title.txt --description @body.txt --query pullRequestId';
   const id = await az(`create ${which} ${texts}`, place, { 'title.txt': title, 'body.txt': body });
   return azureLink(place, id);
}
