import { exec, execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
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
   const [tracked, untracked, subjects, isPublished] = await Promise.all([
      git(path, 'diff', '--raw', '--numstat', '--no-renames', '--no-ext-diff', '-z', from),
      git(path, 'ls-files', '--others', '--exclude-standard', '-z'),
      start ? git(path, 'log', '--format=%s', '--max-count=50', `${start}..HEAD`) : '',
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
      subjects: subjects.split('\n').filter(Boolean),
      unpushed: Number(await git(path, 'rev-list', '--count', 'HEAD', ...known)),
      isPublished,
   };
}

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
   return {
      lines: body.slice(0, MOST_LINES).map((line) => line.slice(0, MOST_COLUMNS)),
      cut: cut || body.length > MOST_LINES || body.some((line) => line.length > MOST_COLUMNS),
      binary: first < 0 && /^Binary files /m.test(text),
   };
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
      'App chỉ tạo được pull request trên GitHub và Azure DevOps.',
      'The app can open pull requests on GitHub and Azure DevOps only.'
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
