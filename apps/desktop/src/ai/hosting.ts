// Pull requests and their checks for a worktree's branch: GitHub through the person's `gh`, Azure DevOps through their `az repos`. Both
// run without a shell (on Windows `az` is started as the Azure CLI's own Python), so a title or a
// description can never become a command. Anything else is "no hosting": only Push is offered.
// VI: Pull request và checks của nhánh worktree: GitHub
// VI: qua `gh` của người dùng, Azure DevOps qua `az repos` của họ. Cả hai chạy không qua shell (trên Windows `az`
// VI: được mở bằng chính Python của Azure CLI), nên tiêu đề hay mô tả không bao giờ thành lệnh. Nơi khác là
// VI: "không có hosting": chỉ có Push.
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { promisify } from 'node:util';
import { pathOfPerson } from './agents';
import { programInShim } from './agent-path';
import type { Words } from './flow';
import type { Protection } from './flow-plan';
import { git, gitWork, Problem, silent } from './git';
import { linuxOf } from './wsl';
import { isAsleep } from './wsl-program';

const run = promisify(execFile);
const windows = process.platform === 'win32';

export type Hosting = 'github' | 'azure' | 'none';
export type CheckState = 'success' | 'failure' | 'pending' | 'skipped';
// `rerun` is what the service needs to run it again. VI: `rerun` là thứ dịch vụ cần để chạy lại nó.
export type Check = { name: string; state: CheckState; url?: string; rerun?: string; tookMs?: number };
export type PullRequest = {
   number: number;
   url: string;
   title: string;
   state: 'open' | 'draft' | 'merged' | 'closed';
   base?: string;
   head?: string;
   conflict?: boolean;
   reviews?: Review[];
   checks: Check[];
};
import type { PullRow } from './readable-more';
import type { PullEventKind } from './schedule';
import { jobsOf, stagesOf } from './workflow-plan';
import type { CheckFailure, Pipelines, PipelineStep, PipelineRun, PlannedJob, PullRequestView, Review, ReviewNote } from './types';

// Which service the worktree's origin lives on; tests may say it. Nothing when git could not say: that is not the same as having no origin.
// Only git's own settings are read, so neither a sign-in nor the network matters.
// VI: Origin của worktree nằm trên dịch vụ nào; test có thể chỉ định. Không có gì khi git không trả lời được: khác với việc không có origin.
// VI: Chỉ đọc cấu hình của git, nên không cần đăng nhập hay mạng.
export async function hostingKnown(root: string): Promise<Hosting | undefined> {
   const forced = process.env.FLOWIE_GIT_HOSTING;
   if (forced === 'github' || forced === 'azure' || forced === 'none') return forced;
   const url = await git(root, 'remote', 'get-url', 'origin').catch(() => undefined);
   if (url === undefined) {
      const remotes = await git(root, 'remote').catch(() => undefined);
      return remotes === undefined || remotes.split(/\s+/).includes('origin') ? undefined : 'none';
   }
   if (/github\.com[:/]/i.test(url)) return 'github';
   if (/dev\.azure\.com|\.visualstudio\.com|ssh\.dev\.azure\.com/i.test(url)) return 'azure';
   return 'none';
}
// Whether a branch is closed to a direct push, as the service says it to the person's own program. What could not be read is `unknown`, never `no`.
// shortcut: for GitHub's older protection this says only that there is one, since its details need an administrator; people let past it are not seen.
// VI: Nhánh có bị khoá với lệnh đẩy thẳng không, theo lời dịch vụ trả cho chương trình của chính người dùng. Không đọc được thì là `unknown`, không bao giờ là `no`.
// VI: shortcut: với kiểu khoá cũ của GitHub, câu trả lời chỉ cho biết là có khoá, vì chi tiết cần quyền quản trị; không thấy được ai được bỏ qua khoá.
// `unready`: what the person has to do on this computer first, as without it nothing of theirs can be merged there either.
// VI: `unready`: việc người dùng phải làm trên máy này trước, vì thiếu nó thì phần việc của họ cũng không gộp lên đó được.
export async function protectionOf(root: string, branch: string): Promise<{ locked: Protection; unready?: Words }> {
   try {
      const hosting = await hostingKnown(root);
      if (hosting === 'github') {
         const at = encodeURIComponent(branch);
         const rules = answerOf(await call('gh', root, ['api', `repos/{owner}/{repo}/rules/branches/${at}`])) as { type?: string }[];
         if (rules.some(({ type }) => type === 'pull_request' || type === 'update')) return { locked: 'yes' };
         const { protected: old } = answerOf(await call('gh', root, ['api', `repos/{owner}/{repo}/branches/${at}`])) as { protected?: boolean };
         return { locked: old === true ? 'yes' : old === false ? 'no' : 'unknown' };
      }
      if (hosting === 'azure') {
         const { id } = answerOf(await call('az', root, ['repos', 'show', '--repository', await azureRepo(root), '--output', 'json'])) as { id: string };
         const policies = answerOf(await call('az', root, ['repos', 'policy', 'list', '--repository-id', id, '--branch', branch, '--output', 'json'])) as { isEnabled?: boolean; isBlocking?: boolean }[];
         return { locked: policies.some(({ isEnabled, isBlocking }) => isEnabled && isBlocking) ? 'yes' : 'no' };
      }
   } catch (cause) {
      console.error('[hosting] the protection of the main branch:', (cause as Error).message);
      if (cause instanceof NotReady) return { locked: 'unknown', unready: { vi: cause.vi, en: cause.en } };
   }
   return { locked: 'unknown' };
}
// The last part of origin's address is its repository there. VI: Phần cuối địa chỉ của origin là repository ở đó.
const azureRepo = async (root: string) => decodeURIComponent((await git(root, 'remote', 'get-url', 'origin')).trim().replace(/\/$/, '').split('/').at(-1)!);
export const hostingOf = async (root: string): Promise<Hosting> => (await hostingKnown(root)) ?? 'none';

// The person's program, as their terminal finds it; a pinned path first (tests pin a stand-in).
// VI: Chương trình của người dùng, tìm như terminal của họ; đường dẫn được ghim trước (test ghim bản giả).
async function tool(name: 'gh' | 'az'): Promise<{ program: string; prefix: string[] } | undefined> {
   const pinned = name === 'gh' ? process.env.FLOWIE_GH_PATH : process.env.FLOWIE_AZ_PATH;
   if (pinned && existsSync(pinned)) {
      return /\.[cm]?js$/i.test(pinned) ? { program: 'node', prefix: [pinned] } : { program: pinned, prefix: [] };
   }
   const folders = ((await pathOfPerson()) ?? process.env.PATH ?? '').split(delimiter).filter(Boolean);
   if (windows && name === 'az') folders.push(join(process.env.ProgramFiles ?? 'C:\\Program Files', 'Microsoft SDKs', 'Azure', 'CLI2', 'wbin'));
   for (const folder of folders) {
      if (!windows) {
         if (existsSync(join(folder, name))) return { program: join(folder, name), prefix: [] };
         continue;
      }
      if (existsSync(join(folder, `${name}.exe`))) return { program: join(folder, `${name}.exe`), prefix: [] };
      const shim = join(folder, `${name}.cmd`);
      if (existsSync(shim)) {
         const text = readFileSync(shim, 'utf8');
         const target = programInShim(folder, text);
         // az.cmd starts "%~dp0\..\python.exe -IBm azure.cli". Without UTF-8 it drops the letters the system's code page lacks,
         // such as most Vietnamese ones. VI: az.cmd mở "%~dp0\..\python.exe -IBm azure.cli". Không có UTF-8 thì nó bỏ mất những chữ mà
         // VI: bảng mã của hệ thống không có, như phần lớn chữ tiếng Việt có dấu.
         // Both are programs; a script under one of these names is another package from npm. VI: Cả hai là file chương trình; script mang một trong hai tên này là gói khác của npm.
         if (target && /\.exe$/i.test(target) && existsSync(target)) {
            return { program: target, prefix: /-IBm azure\.cli/.test(text) ? ['-X', 'utf8', '-IBm', 'azure.cli'] : [] };
         }
      }
   }
   return undefined;
}

// Both programs ask Windows' git which repository a folder belongs to, and it refuses one inside WSL. They get a folder that only holds the
// project's remotes, without a name or password written into an address.
// VI: Cả hai chương trình hỏi git của Windows xem thư mục thuộc repository nào, và git đó từ chối thư mục trong WSL. Chúng được đưa một thư
// VI: mục chỉ chứa các remote của dự án, bỏ tên hay mật khẩu ghi trong địa chỉ.
const making = new Map<string, Promise<string>>();
async function placeFor(root: string) {
   if (!linuxOf(root)) return root;
   const remotes = (await git(root, 'config', '--null', '--get-regexp', '^remote\\..*\\.(url|gh-resolved)$').catch(() => ''))
      .split('\0')
      .filter(Boolean)
      .map((one) => [one.slice(0, one.indexOf('\n')), one.slice(one.indexOf('\n') + 1).replace(/^(https?:\/\/)[^/@]*@/i, '$1')]);
   const place = join(tmpdir(), 'flowie-remotes', createHash('sha256').update(JSON.stringify(remotes)).digest('hex').slice(0, 32));
   if (existsSync(join(place, 'ready'))) return place;
   const make = async () => {
      mkdirSync(place, { recursive: true });
      await git(place, 'init', '-q');
      for (const [key, value] of remotes) await git(place, 'config', '--replace-all', key, value);
      writeFileSync(join(place, 'ready'), '');
      return place;
   };
   // Asked for by several at once. VI: Có thể được hỏi nhiều nơi cùng lúc.
   if (!making.has(place)) making.set(place, make().finally(() => making.delete(place)));
   return making.get(place)!;
}

// The program is missing, lacks its part for Azure DevOps, or is not signed in. VI: Chương trình chưa có, thiếu phần dành cho Azure DevOps, hoặc chưa đăng nhập.
class NotReady extends Problem {}
// What each says of that; gh also names the command beside an answer 401. VI: Lời của từng chương trình về điều đó; gh cũng nêu lệnh này cạnh câu trả lời 401.
const SIGNED_OUT = /gh auth login|HTTP 401|\baz login|az devops login/i;
const NO_EXTENSION = /requires the extension azure-devops/i;

async function call(name: 'gh' | 'az', root: string, args: string[]) {
   const found = await tool(name);
   if (!found) {
      throw new NotReady(
         name === 'gh'
            ? 'Chưa thấy GitHub CLI (gh). Cài gh rồi chạy `gh auth login`.'
            : 'Chưa thấy Azure CLI (az). Cài az, thêm `az extension add --name azure-devops`, rồi `az login`.',
         name === 'gh'
            ? 'The GitHub CLI (gh) is not installed. Install it and run `gh auth login`.'
            : 'The Azure CLI (az) is not installed. Install it, add `az extension add --name azure-devops`, then `az login`.'
      );
   }
   try {
      const { stdout } = await run(found.program, [...found.prefix, ...args], {
         cwd: await placeFor(root),
         windowsHide: true,
         maxBuffer: 2 ** 26,
         timeout: 60_000,
         // Both run `git` by name in this folder, which must not bring its own git.exe on Windows.
         // VI: Cả hai gọi `git` bằng tên trong thư mục này, nơi không được mang theo git.exe của nó trên Windows.
         env: { ...process.env, GH_PROMPT_DISABLED: '1', AZURE_CORE_ONLY_SHOW_ERRORS: 'true', NoDefaultCurrentDirectoryInExePath: '1' },
      });
      return stdout;
   } catch (cause) {
      const said = String((cause as { stderr?: string }).stderr ?? '').trim();
      const detail = said.split('\n').slice(-3).join('\n');
      if (!detail) throw silent(name, cause);
      if (name === 'az' && NO_EXTENSION.test(said)) throw new NotReady('Azure CLI (az) thiếu phần Azure DevOps. Chạy `az extension add --name azure-devops`.', 'The Azure CLI (az) lacks its Azure DevOps extension. Run `az extension add --name azure-devops`.');
      if (SIGNED_OUT.test(said)) {
         throw name === 'gh' ? new NotReady('GitHub CLI (gh) chưa đăng nhập. Chạy `gh auth login` trong terminal.', 'The GitHub CLI (gh) is not signed in. Run `gh auth login` in a terminal.')
            : new NotReady('Azure CLI (az) chưa đăng nhập. Chạy `az login` trong terminal.', 'The Azure CLI (az) is not signed in. Run `az login` in a terminal.');
      }
      throw new Problem(`${name} báo lỗi: ${detail}`, `${name} failed: ${detail}`);
   }
}

// What `gh` or `az` answered. Something else than JSON, as from an extension or a proxy in between, is told in the person's words: where
// the parser stopped means nothing to them.
// VI: Điều `gh` hoặc `az` trả lời. Thứ không phải JSON, như từ một phần mở rộng hay proxy ở giữa, được báo bằng lời của người dùng: chỗ mà bộ
// VI: đọc dừng lại không có nghĩa gì với họ.
function answerOf(text: string) {
   try {
      return JSON.parse(text);
   } catch {
      throw new Problem('GitHub hoặc Azure DevOps trả lời theo cách Flowie không đọc được. Hãy thử lại sau.', 'GitHub or Azure DevOps gave an answer that Flowie cannot read. Try again later.');
   }
}

const gitHubState = (value: string): CheckState => {
   const text = value.toUpperCase();
   if (['SUCCESS', 'NEUTRAL'].includes(text)) return 'success';
   if (['FAILURE', 'ERROR', 'TIMED_OUT', 'CANCELLED', 'ACTION_REQUIRED', 'STARTUP_FAILURE'].includes(text)) return 'failure';
   if (['SKIPPED', 'STALE'].includes(text)) return 'skipped';
   return 'pending';
};

const azureState = (value: string): CheckState => {
   const text = value.toLowerCase();
   if (['approved', 'succeeded'].includes(text)) return 'success';
   if (['rejected', 'failed', 'broken'].includes(text)) return 'failure';
   if (['notapplicable', 'skipped'].includes(text)) return 'skipped';
   return 'pending';
};

// Only the number and state of the branch's latest pull request, for the phone's chip: one light query, no
// checks or policies. Undefined when there is none, no hosting, or the CLI fails.
// VI: Chỉ số và trạng thái của pull request mới nhất của nhánh, cho chip trên điện thoại: một truy vấn nhẹ, không lấy
// VI: checks hay policy. Không có khi không có PR, không có hosting, hoặc CLI lỗi.
export async function pullNumberOf(root: string, branch: string): Promise<{ number: number; state: PullRequest['state'] } | undefined> {
   const hosting = await hostingOf(root);
   if (hosting === 'none' || !branch) return undefined;
   try {
      if (hosting === 'github') {
         const [pr] = answerOf(
            await call('gh', root, ['pr', 'list', '--head', branch, '--state', 'all', '--limit', '1', '--json', 'number,state,isDraft'])
         ) as { number: number; state: string; isDraft: boolean }[];
         return pr && { number: pr.number, state: pr.state === 'MERGED' ? 'merged' : pr.state === 'CLOSED' ? 'closed' : pr.isDraft ? 'draft' : 'open' };
      }
      const [pr] = answerOf(
         await call('az', root, ['repos', 'pr', 'list', '--source-branch', branch, '--status', 'all', '--top', '1', '--output', 'json'])
      ) as { pullRequestId: number; status: string; isDraft?: boolean }[];
      return pr && { number: pr.pullRequestId, state: pr.status === 'completed' ? 'merged' : pr.status === 'abandoned' ? 'closed' : pr.isDraft ? 'draft' : 'open' };
   } catch {
      return undefined;
   }
}

// The pull requests that `gh pr list` named, with what it does not print: the whole title, the author and the checks (DTD-2153). The project is
// the one gh said, as the command may ask about another than this folder's.
// VI: Các pull request mà `gh pr list` nêu, kèm những gì nó không in: tiêu đề đầy đủ, tác giả và các check (DTD-2153). Dự án là đúng tên gh đã
// VI: nói, vì lệnh có thể hỏi dự án khác với thư mục này.
const LISTED = 'fragment row on PullRequest{number title state author{login ... on User{name}} commits(last:1){nodes{commit{statusCheckRollup{contexts(first:100){nodes{... on CheckRun{status conclusion} ... on StatusContext{state}}}}}}}}';
export async function pullRowsOf(root: string, project: string, numbers: number[]): Promise<PullRow[]> {
   const [, owner, name] = /^([\w.-]+)\/([\w.-]+)$/.exec(project) ?? [];
   const asked = numbers.filter((number) => Number.isSafeInteger(number) && number > 0).slice(0, 100);
   if (!owner || !name || !asked.length) return [];
   const query = `query($owner:String!,$name:String!){repository(owner:$owner,name:$name){${asked.map((number) => `p${number}:pullRequest(number:${number}){...row}`).join(' ')}}} ${LISTED}`;
   const { data } = answerOf(await call('gh', root, ['api', 'graphql', '-f', `owner=${owner}`, '-f', `name=${name}`, '-f', `query=${query}`])) as {
      data: { repository: Record<string, { number: number; title: string; state: string; author?: { login: string; name?: string | null } | null; commits: { nodes: { commit: { statusCheckRollup?: { contexts: { nodes: { status?: string; conclusion?: string | null; state?: string }[] } } | null } }[] } }> };
   };
   return Object.values(data.repository).map(({ number, title, state, author, commits }) => {
      const checks = (commits.nodes[0]?.commit.statusCheckRollup?.contexts.nodes ?? []).map((one) => gitHubState(one.conclusion || one.state || 'PENDING'));
      const of = (state: CheckState) => checks.filter((one) => one === state).length;
      return { number, title, author: author?.name || author?.login || 'ghost', state: state === 'MERGED' ? 'merged' : state === 'CLOSED' ? 'closed' : 'open', failed: of('failure'), running: of('pending'), passed: of('success') };
   });
}

// The open pull request of the branch, with its checks. VI: Pull request đang mở của nhánh, kèm checks.
export async function pullRequestOf(root: string, branch: string): Promise<PullRequestView> {
   const hosting = await hostingOf(root);
   if (hosting === 'none' || !branch) return { hosting };
   try {
      if (hosting === 'github') {
         const found = answerOf(
            await call('gh', root, ['pr', 'list', '--head', branch, '--state', 'all', '--limit', '1', '--json', 'number,url,title,state,isDraft,statusCheckRollup,baseRefName,headRefOid,mergeable,latestReviews,reviewRequests'])
         ) as {
            number: number;
            url: string;
            title: string;
            state: string;
            isDraft: boolean;
            baseRefName?: string;
            headRefOid?: string;
            mergeable?: string;
            latestReviews?: { author?: { login?: string } | null; state?: string }[];
            reviewRequests?: { login?: string; name?: string; slug?: string }[];
            statusCheckRollup?: { name?: string; context?: string; conclusion?: string; status?: string; state?: string; detailsUrl?: string; targetUrl?: string; startedAt?: string; completedAt?: string }[];
         }[];
         const pr = found[0];
         if (!pr) return { hosting };
         return {
            hosting,
            pr: {
               number: pr.number,
               url: pr.url,
               title: pr.title,
               state: pr.state === 'MERGED' ? 'merged' : pr.state === 'CLOSED' ? 'closed' : pr.isDraft ? 'draft' : 'open',
               checks: (pr.statusCheckRollup ?? []).map((check) => ({
                  name: check.name || check.context || 'check',
                  state: gitHubState(check.conclusion || check.state || (check.status === 'COMPLETED' ? 'SUCCESS' : 'PENDING')),
                  url: check.detailsUrl || check.targetUrl,
                  rerun: /\/actions\/runs\/(\d+)/.exec(check.detailsUrl ?? '')?.[1],
                  // A check still running has the year 1 as its end. VI: Check đang chạy có giờ kết thúc là năm 1.
                  tookMs: Math.max(0, Date.parse(check.completedAt ?? '') - Date.parse(check.startedAt ?? '')) || undefined,
               })),
               base: pr.baseRefName,
               head: pr.headRefOid,
               conflict: pr.mergeable === 'CONFLICTING',
               reviews: [
                  // A review that only comments decides nothing. VI: Lượt review chỉ nhận xét thì không quyết định gì.
                  ...(pr.latestReviews ?? []).flatMap(({ author, state }): Review[] =>
                     state === 'APPROVED' || state === 'CHANGES_REQUESTED' ? [{ who: author?.login ?? 'ghost', state: state === 'APPROVED' ? 'approved' : 'changes' }] : []
                  ),
                  ...(pr.reviewRequests ?? []).map(({ login, name, slug }): Review => ({ who: login || name || slug || '?', state: 'waiting' })),
               ],
            },
         };
      }
      const found = answerOf(
         await call('az', root, ['repos', 'pr', 'list', '--source-branch', branch, '--status', 'all', '--top', '1', '--output', 'json'])
      ) as { pullRequestId: number; title: string; status: string; isDraft?: boolean; repository?: { webUrl?: string }; targetRefName?: string; mergeStatus?: string; lastMergeSourceCommit?: { commitId?: string }; reviewers?: { displayName?: string; vote?: number }[] }[];
      const pr = found[0];
      if (!pr) return { hosting };
      const policies = answerOf(
         await call('az', root, ['repos', 'pr', 'policy', 'list', '--id', String(pr.pullRequestId), '--output', 'json']).catch(() => '[]')
      ) as AzurePolicy[];
      return {
         hosting,
         pr: {
            number: pr.pullRequestId,
            url: `${pr.repository?.webUrl ?? ''}/pullrequest/${pr.pullRequestId}`,
            title: pr.title,
            state: pr.status === 'completed' ? 'merged' : pr.status === 'abandoned' ? 'closed' : pr.isDraft ? 'draft' : 'open',
            checks: policies.map((policy) => ({
               name: policy.configuration?.type?.displayName ?? 'Policy',
               state: azureState(policy.status),
               rerun: policy.evaluationId,
               url: policy.context?.buildId && pr.repository?.webUrl ? `${pr.repository.webUrl.replace(/\/_git\/.*$/, '')}/_build/results?buildId=${policy.context.buildId}` : undefined,
            })),
            base: pr.targetRefName?.replace(/^refs\/heads\//, ''),
            head: pr.lastMergeSourceCommit?.commitId,
            conflict: pr.mergeStatus === 'conflicts',
            // A vote is 10 or 5 to approve, 0 for none yet, -5 to wait for the author and -10 to reject. VI: Phiếu 10 hoặc 5 là duyệt, 0 là chưa bỏ, -5 là chờ tác giả và -10 là từ chối.
            reviews: (pr.reviewers ?? []).map(({ displayName, vote = 0 }) => ({ who: displayName ?? '?', state: vote > 0 ? 'approved' : vote < 0 ? 'changes' : 'waiting' })),
         },
      };
   } catch (cause) {
      return { hosting, problem: (cause as Problem).vi ? `${(cause as Problem).vi}\n${(cause as Problem).en}` : (cause as Error).message };
   }
}

// Pushes the branch, then opens its pull request into the base. VI: Đẩy nhánh lên, rồi mở pull request vào nhánh gốc.
export async function createPullRequest(
   root: string,
   // `pushed`: the branch is there already. A plain `git push` would follow the branch's own settings, which may lead into the main branch.
   // VI: `pushed`: nhánh đã ở trên đó. `git push` thường đi theo cấu hình của nhánh, có thể dẫn vào nhánh chính.
   options: { title: string; body: string; base: string; draft: boolean; pushed?: true }
) {
   const hosting = await hostingOf(root);
   if (hosting === 'none') {
      throw new Problem('Origin của worktree này không phải GitHub hay Azure DevOps.', 'This worktree’s origin is not on GitHub or Azure DevOps.');
   }
   const title = options.title.trim().slice(0, 250);
   if (!title) throw new Problem('Hãy đặt tiêu đề cho pull request.', 'Give the pull request a title.');
   const branch = await git(root, 'branch', '--show-current');
   if (!options.pushed) {
      const upstream = await git(root, 'rev-parse', '--abbrev-ref', '@{upstream}').catch(() => '');
      if (upstream) await git(root, 'push');
      else await git(root, 'push', '-u', 'origin', 'HEAD');
   }
   const base = options.base.replace(/^origin\//, '');
   if (hosting === 'github') {
      await call('gh', root, [
         'pr',
         'create',
         '--head',
         branch,
         '--base',
         base,
         '--title',
         title,
         '--body',
         options.body.slice(0, 60_000),
         ...(options.draft ? ['--draft'] : []),
      ]);
   } else {
      await call('az', root, [
         'repos',
         'pr',
         'create',
         '--source-branch',
         branch,
         '--target-branch',
         base,
         '--title',
         title,
         '--description',
         options.body.slice(0, 4000) || title,
         '--draft',
         String(options.draft),
         '--output',
         'json',
      ]);
   }
   return pullRequestOf(root, branch);
}


export type MergeWay = 'merge' | 'squash' | 'rebase';

// The ways the repository allows, the one it proposes first. Azure DevOps takes a merge or a squash through `az`.
// VI: Các cách repository cho phép, cách nó đề nghị đứng đầu. Azure DevOps nhận merge hoặc squash qua `az`.
export async function mergeWays(root: string): Promise<MergeWay[]> {
   if ((await hostingOf(root)) !== 'github') return ['merge', 'squash'];
   const repo = answerOf(
      await call('gh', root, ['repo', 'view', '--json', 'mergeCommitAllowed,squashMergeAllowed,rebaseMergeAllowed,viewerDefaultMergeMethod'])
   ) as { mergeCommitAllowed: boolean; squashMergeAllowed: boolean; rebaseMergeAllowed: boolean; viewerDefaultMergeMethod?: string };
   const ways: MergeWay[] = [...(repo.mergeCommitAllowed ? ['merge' as const] : []), ...(repo.squashMergeAllowed ? ['squash' as const] : []), ...(repo.rebaseMergeAllowed ? ['rebase' as const] : [])];
   const first = repo.viewerDefaultMergeMethod?.toLowerCase();
   return ways.sort((one, other) => Number(other === first) - Number(one === first));
}

// Merges the pull request the person was shown: `head` is its newest commit then, and a newer one stops the merge. The rules
// of the repository still hold, since no bypass is ever asked for.
// VI: Merge đúng pull request người dùng đã thấy: `head` là commit mới nhất lúc đó, có commit mới hơn thì dừng. Quy tắc của
// VI: repository vẫn được giữ, vì không bao giờ yêu cầu bỏ qua chúng.
// `clean`, for a phone, also refuses while it conflicts or a check failed or has not finished. VI: `clean`, dành cho điện thoại, còn từ chối khi có xung đột, có check lỗi hoặc chưa chạy xong.
// `ordered` is called right before the order itself goes out. VI: `ordered` được gọi ngay trước khi lệnh gộp được gửi đi.
export async function mergePullRequest(root: string, branch: string, head: string, how: MergeWay, clean = false, ordered?: () => void) {
   const { hosting, pr, problem } = await pullRequestOf(root, branch);
   if (problem) throw new Error(problem);
   if (!pr || pr.state !== 'open') throw new Problem('Nhánh này không có pull request nào đang mở để merge.', 'This branch has no open pull request to merge.');
   if (!head || pr.head !== head) {
      throw new Problem('Pull request vừa có commit mới. Hãy xem lại rồi merge.', 'The pull request just got a new commit. Look at it again, then merge.');
   }
   const stuck = clean && (pr.checks.find(({ state }) => state === 'failure') ?? pr.checks.find(({ state }) => state === 'pending'));
   if (stuck) {
      throw stuck.state === 'failure'
         ? new Problem(`Check “${stuck.name}” đang lỗi. Hãy sửa rồi merge.`, `The check “${stuck.name}” fails. Fix it, then merge.`)
         : new Problem(`Check “${stuck.name}” chưa xong. Hãy chờ rồi merge.`, `The check “${stuck.name}” has not finished. Wait for it, then merge.`);
   }
   if (clean && pr.conflict) throw new Problem('Nhánh đang xung đột với nhánh đích, chưa merge được.', 'The branch conflicts with the one it goes into, so it cannot be merged yet.');
   ordered?.();
   if (hosting === 'github') await call('gh', root, ['pr', 'merge', String(pr.number), `--${how}`, '--match-head-commit', head]);
   else await call('az', root, ['repos', 'pr', 'update', '--id', String(pr.number), '--status', 'completed', '--squash', String(how === 'squash'), '--output', 'json']);
   return pullRequestOf(root, branch);
}

// Brings one commit of a branch into another by its pull request (DTD-2430), as far as that goes now: the caller asks again until it is
// merged. Every part looks first at what is there, so one cut off in the middle is gone on with and nothing is made twice.
// VI: Đưa một commit của nhánh vào nhánh khác qua pull request (DTD-2430), tới mức làm được lúc này: bên gọi hỏi lại tới khi gộp xong. Phần nào
// VI: cũng xem hiện trạng trước, nên lần bị cắt giữa chừng thì làm tiếp được và không gì bị tạo hai lần.
// `asked`: the service was told to merge this commit. From then on it is only looked at: one press of the person is one order.
// VI: `asked`: dịch vụ đã nhận lệnh gộp commit này. Từ đó chỉ xem chứ không ra lệnh nữa: một lần bấm của người dùng là một lệnh.
export type Landing = { branch: string; commit: string; into: string; title: string; body: string; since: number; asked?: boolean };
export type Landed = { state: 'wait' | 'merged' | 'conflict'; asked?: true; unread?: true; why?: { vi: string; en: string }; pull?: { number: number; url: string } };
// A service lists the checks of a new commit only after a moment. VI: Dịch vụ chỉ liệt kê check của một commit mới sau một lúc.
const CHECKS_COME = 60_000;
// Ordered, and nobody knows yet whether it is in: neither a failure nor an end. VI: Đã ra lệnh, và chưa biết đã vào hay chưa: không phải lỗi, cũng không phải là xong.
const UNREAD: Landed = { state: 'wait', asked: true, unread: true, why: { vi: 'Đã gửi lệnh gộp. Chưa hỏi lại được kết quả, sẽ thử lại', en: 'The merge is ordered. Its result could not be read yet, it is tried again' } };
export async function landBranch(root: string, { branch, commit, into, title, body, since, asked }: Landing, now = Date.now()): Promise<Landed> {
   const read = async () => {
      const { pr, problem } = await pullRequestOf(root, branch);
      if (problem) throw new Error(problem);
      return pr;
   };
   // Once ordered it may well be in: a look that fails is no failed merge, and is done again (DTD-2453). VI: Đã ra lệnh thì có thể đã gộp xong: một lần xem bị lỗi không phải là gộp lỗi, và sẽ được xem lại (DTD-2453).
   let pr = await read().catch((cause: unknown) => {
      if (!asked) throw cause;
      return 'unread' as const;
   });
   if (pr === 'unread') return UNREAD;
   if (pr?.state === 'merged' && pr.head === commit) return { state: 'merged', pull: { number: pr.number, url: pr.url } };
   const open = pr && (pr.state === 'open' || pr.state === 'draft') ? pr : undefined;
   if (asked && pr?.state === 'merged') throw new Problem(`Pull request #${pr.number} đã được gộp ở commit khác với commit bạn đã duyệt.`, `Pull request #${pr.number} was merged at another commit than the one you agreed to.`);
   if (asked && pr && !open) throw new Problem(`Pull request #${pr.number} đã bị đóng mà chưa gộp.`, `Pull request #${pr.number} was closed without being merged.`);
   if (!asked && (!open || open.head !== commit)) {
      // This very commit, and never over another one. VI: Đúng commit này, và không bao giờ đè lên commit khác.
      const pushed = await gitWork(root, ['push', 'origin', `${commit}:refs/heads/${branch}`]);
      if (!pushed.ok) throw new Problem(`Chưa đẩy được nhánh lên: ${pushed.said.slice(-1500)}`, `The branch could not be pushed: ${pushed.said.slice(-1500)}`);
      pr = open ? await read() : (await createPullRequest(root, { title, body, base: into, draft: false, pushed: true })).pr;
   }
   if (!pr) return { state: 'wait', why: { vi: 'Đang mở pull request', en: 'Opens the pull request' } };
   const pull = { number: pr.number, url: pr.url };
   if (pr.base && pr.base !== into) throw new Problem(`Pull request #${pr.number} đi vào ${pr.base}, không phải ${into}.`, `Pull request #${pr.number} goes into ${pr.base}, not into ${into}.`);
   if (pr.state === 'draft') throw new Problem(`Pull request #${pr.number} còn là bản nháp.`, `Pull request #${pr.number} is still a draft.`);
   if (pr.head !== commit) {
      if (now - since > 5 * CHECKS_COME) throw new Problem(`Pull request #${pr.number} đang ở commit khác.`, `Pull request #${pr.number} is at another commit.`);
      return { state: 'wait', pull, why: { vi: 'Chờ pull request nhận commit', en: 'Waits until the pull request has the commit' } };
   }
   if (pr.conflict) return { state: 'conflict', pull };
   const failed = pr.checks.find(({ state }) => state === 'failure');
   if (failed) throw new Problem(`Check “${failed.name}” của pull request #${pr.number} đang lỗi.`, `The check “${failed.name}” of pull request #${pr.number} fails.`);
   const pending = pr.checks.find(({ state }) => state === 'pending');
   if (pending) return { state: 'wait', pull, why: { vi: `Pull request #${pr.number}: chờ “${pending.name}”`, en: `Pull request #${pr.number}: waits for “${pending.name}”` } };
   if (!pr.checks.length && now - since < CHECKS_COME) return { state: 'wait', pull, why: { vi: `Pull request #${pr.number}: chờ các check xuất hiện`, en: `Pull request #${pr.number}: waits for its checks to appear` } };
   // A merge queue, a rule or a slow service keeps it open after the order. VI: Hàng chờ gộp, một quy tắc hoặc dịch vụ chậm có thể giữ nó mở sau khi đã nhận lệnh.
   // The answer to the order can be lost after the service took it, so what it did counts, not the error. VI: Câu trả lời cho lệnh có thể bị mất sau khi dịch vụ đã nhận, nên tính theo kết quả thật chứ không theo lỗi.
   let ordered = false;
   const after = asked ? undefined : await mergePullRequest(root, branch, commit, (await mergeWays(root))[0] ?? 'merge', true, () => (ordered = true)).catch(async (cause: unknown) => {
      if (!ordered) throw cause;
      const now = await pullRequestOf(root, branch);
      if (now.problem || (now.pr?.state === 'merged' && now.pr.head === commit)) return now;
      throw cause;
   });
   if (after?.problem) return { ...UNREAD, pull };
   if (after?.pr?.state === 'merged' && after.pr.number === pr.number && after.pr.head === commit) return { state: 'merged', pull };
   const service = (await hostingOf(root)) === 'azure' ? 'Azure DevOps' : 'GitHub';
   return { state: 'wait', asked: true, pull, why: { vi: `Đã gửi lệnh gộp. Chờ ${service} gộp pull request #${pr.number}`, en: `The merge is ordered. Waits for ${service} to merge pull request #${pr.number}` } };
}

export async function rerunFailed(root: string, branch: string) {
   const { hosting, pr, problem } = await pullRequestOf(root, branch);
   if (problem) throw new Error(problem);
   const runs = [...new Set((pr?.checks ?? []).filter(({ state }) => state === 'failure').flatMap(({ rerun }) => rerun ?? []))];
   if (!pr || !runs.length) throw new Problem('Không có check lỗi nào chạy lại được từ đây.', 'No failed check can be run again from here.');
   for (const run of runs) {
      if (hosting === 'github') await call('gh', root, ['run', 'rerun', run, '--failed']);
      else await call('az', root, ['repos', 'pr', 'policy', 'queue', '--id', String(pr.number), '--evaluation-id', run, '--output', 'json']);
   }
   return pullRequestOf(root, branch);
}

type AzurePolicy = { status: string; evaluationId?: string; configuration?: { type?: { displayName?: string } }; context?: { buildId?: number } };

const LOG_LINES = 200;
// GitHub starts each line with the job, the step and the time; colours are for a terminal. The log may go on with the
// cleaning up after the failure, so it ends at the last error the service marked.
// VI: GitHub mở đầu mỗi dòng bằng job, bước và thời gian; mã màu dành cho terminal. Log có thể còn phần dọn dẹp sau khi
// VI: lỗi, nên cắt tại lỗi cuối cùng mà dịch vụ đánh dấu.
const plainLines = (text: string) =>
   text
      .replace(/\x1b\[[0-9;]*[A-Za-z]/g, '')
      .trimEnd()
      .split(/\r?\n/)
      .map((line) => line.replace(/^(?:[^\t]*\t[^\t]*\t)?\ufeff?\d{4}-\d\d-\d\dT[\d:.]+Z ?/, ''));
const plainLog = (text: string) => {
   const lines = plainLines(text);
   const failed = lines.findLastIndex((line) => line.startsWith('##[error]'));
   return lines
      .slice(0, failed < 0 ? undefined : failed + 1)
      .slice(-LOG_LINES)
      .join('\n')
      .slice(-20_000);
};

const azureRest = async <T>(root: string, area: string, resource: string, route: string[]) =>
   answerOf(await call('az', root, ['devops', 'invoke', '--area', area, '--resource', resource, '--route-parameters', ...route, '--api-version', '7.0', '--output', 'json'])) as T;

// The project and repository of a pull request, as Azure DevOps' own addresses need them.
// VI: Project và repository của một pull request, theo cách địa chỉ của Azure DevOps cần.
async function azureRoute(root: string, number: number) {
   const { repository } = answerOf(await call('az', root, ['repos', 'pr', 'show', '--id', String(number), '--output', 'json'])) as {
      repository: { id: string; project: { id: string } };
   };
   return [`project=${repository.project.id}`, `repositoryId=${repository.id}`, `pullRequestId=${number}`];
}

// Why a check of the branch's pull request failed, for the agent that is to fix it. A check run outside GitHub Actions or
// Azure Pipelines has only its page. VI: Vì sao một check của pull request trên nhánh lỗi, cho agent sẽ sửa nó. Check chạy ngoài
// VI: GitHub Actions hay Azure Pipelines thì chỉ có trang của nó.
export async function checkFailure(root: string, branch: string, name: string): Promise<CheckFailure> {
   const { hosting, pr, problem } = await pullRequestOf(root, branch);
   if (problem) throw new Error(problem);
   const check = pr?.checks.find((one) => one.name === name && one.state === 'failure');
   if (!pr || !check) throw new Problem('Check này không còn lỗi.', 'This check no longer fails.');
   if (hosting === 'github') {
      const job = /\/actions\/runs\/\d+\/job\/(\d+)/.exec(check.url ?? '')?.[1];
      if (!job) return { places: [], log: '' };
      const [notes, log] = await Promise.all([
         call('gh', root, ['api', `repos/{owner}/{repo}/check-runs/${job}/annotations`]).catch(() => '[]'),
         call('gh', root, ['run', 'view', '--job', job, '--log-failed']),
      ]);
      return {
         places: (answerOf(notes) as { path: string; start_line?: number; annotation_level?: string; message?: string }[])
            // GitHub puts notes about the run itself under `.github`. VI: GitHub để ghi chú về chính lượt chạy dưới `.github`.
            .filter((note) => note.annotation_level === 'failure' && note.path !== '.github')
            .map((note) => ({ path: note.path, line: note.start_line, text: (note.message ?? '').slice(0, 2000) })),
         log: plainLog(log),
      };
   }
   const policies = answerOf(await call('az', root, ['repos', 'pr', 'policy', 'list', '--id', String(pr.number), '--output', 'json'])) as AzurePolicy[];
   const build = policies.find(({ evaluationId }) => !!evaluationId && evaluationId === check.rerun)?.context?.buildId;
   if (!build) return { places: [], log: '' };
   const [project] = await azureRoute(root, pr.number);
   const { records } = await azureRest<{
      records: { result?: string; type?: string; log?: { id: number }; issues?: { type?: string; message?: string; data?: { sourcepath?: string; linenumber?: string } }[] }[];
   }>(root, 'build', 'timeline', [project, `buildId=${build}`]);
   const failed = records.filter(({ result, type }) => result === 'failed' && type === 'Task');
   const errors = failed.flatMap(({ issues = [] }) => issues.filter(({ type }) => type === 'error'));
   const last = failed.findLast(({ log }) => log)?.log;
   const lines = last ? (await azureRest<{ value: string[] }>(root, 'build', 'logs', [project, `buildId=${build}`, `logId=${last.id}`])).value : [];
   return {
      places: errors.flatMap(({ message = '', data }) =>
         data?.sourcepath ? [{ path: data.sourcepath, line: Number(data.linenumber) || undefined, text: message.slice(0, 2000) }] : []
      ),
      log: plainLog(lines.join('\n')),
   };
}

// Every pipeline of the Azure DevOps project and the newest runs, whichever branch they are for: a branch may have none of its
// own. `pipeline` asks for the runs of one. VI: Mọi pipeline của project Azure DevOps và các lượt chạy mới nhất, của mọi nhánh: một
// VI: nhánh có thể không có lượt nào. `pipeline` để hỏi các lượt của riêng một pipeline.
// On GitHub a pipeline is a workflow. What still runs comes first. VI: Trên GitHub, pipeline là workflow. Lượt đang chạy đứng đầu.
export async function pipelinesOf(root: string, top: number, pipeline?: number): Promise<Pipelines> {
   const hosting = await hostingOf(root);
   const found = hosting === 'none' ? { all: [], runs: [], more: false } : await (hosting === 'github' ? workflowsOf : azurePipelinesOf)(root, top, pipeline);
   const late = ({ state }: PipelineRun) => Number(state !== 'pending');
   return { ...found, runs: found.runs.sort((one, other) => late(one) - late(other)) };
}

async function workflowsOf(root: string, top: number, workflow?: number): Promise<Pipelines> {
   const [all, runs] = await Promise.all([
      call('gh', root, ['workflow', 'list', '--limit', '200', '--json', 'id,name']).then((text) => answerOf(text) as { id: number; name: string }[]),
      call('gh', root, ['run', 'list', '--limit', String(top), ...(workflow ? ['--workflow', String(workflow)] : []), '--json', 'databaseId,number,workflowName,headBranch,status,conclusion,createdAt,startedAt,updatedAt,url']).then(
         (text) =>
            answerOf(text) as { databaseId: number; number: number; workflowName: string; headBranch: string; status: string; conclusion?: string; createdAt: string; startedAt?: string; updatedAt?: string; url: string }[]
      ),
   ]);
   return {
      all: all.map(({ id, name }) => ({ id, name })).sort((one, other) => one.name.localeCompare(other.name)),
      more: runs.length >= top,
      runs: runs.map((run) => ({
         id: run.databaseId,
         project: '',
         name: run.workflowName,
         number: `#${run.number}`,
         branch: run.headBranch,
         state: workflowState(run.status, run.conclusion),
         at: Date.parse(run.createdAt),
         tookMs: run.status === 'completed' ? lasted(run.startedAt, run.updatedAt) : undefined,
         url: run.url,
      })),
   };
}

const lasted = (from?: string | null, to?: string | null) => Math.max(0, Date.parse(to ?? '') - Date.parse(from ?? '')) || undefined;
const workflowState = (status: string, conclusion?: string) =>
   status !== 'completed' ? 'pending' : conclusion === 'cancelled' ? 'skipped' : gitHubState(conclusion ?? '');

// GitHub keeps one log for a whole job, there once the job has ended, so each of its steps is asked with the job's number.
// VI: GitHub giữ một log cho cả job, có khi job đã xong, nên mỗi bước của job được hỏi bằng số của job.
async function workflowSteps(root: string, run: number): Promise<PipelineStep[]> {
   type Part = { name: string; status: string; conclusion?: string; startedAt?: string; completedAt?: string };
   const { jobs } = answerOf(await call('gh', root, ['run', 'view', String(run), '--json', 'jobs'])) as { jobs: (Part & { databaseId: number; steps?: (Part & { number: number })[] })[] };
   const drawn = (part: Part) => {
      const tookMs = Date.parse(part.completedAt ?? '') - Date.parse(part.startedAt ?? '');
      return { name: part.name, state: workflowState(part.status, part.conclusion), tookMs: tookMs > 0 ? tookMs : undefined, since: part.status === 'in_progress' ? Date.parse(part.startedAt ?? '') || undefined : undefined };
   };
   return jobs.flatMap((job) => [
      { id: String(job.databaseId), kind: 'job' as const, depth: 0, ...drawn(job) },
      ...(job.steps ?? []).map((step) => {
         const one = drawn(step);
         return { id: `${job.databaseId}:${step.number}`, kind: 'step' as const, depth: 1, ...one, log: job.status === 'completed' && one.state !== 'skipped' ? job.databaseId : undefined };
      }),
   ]);
}

// The jobs or stages of a run with what each waits for, from its file as it was for that run: on GitHub the file at the run's own
// commit, none for a run without one, as Dependabot's; on Azure DevOps the first log of a run, which is its YAML with every template
// filled in.
// VI: Các job hoặc stage của một lượt chạy kèm thứ mỗi phần chờ, đọc từ file đúng như lúc chạy: trên GitHub là file ở commit của lượt
// VI: đó, không có gì với lượt không có file, như của Dependabot; trên Azure DevOps là log đầu tiên của lượt, tức YAML đã điền đủ mọi
// VI: template.
export async function pipelinePlan(root: string, project: string, run: number): Promise<PlannedJob[]> {
   if (!Number.isSafeInteger(run)) throw new Error('Not a pipeline run');
   if ((await hostingOf(root)) !== 'github') return stagesOf((await azureRest<{ value: string[] }>(root, 'build', 'logs', [...ofRun(project, run), 'logId=1'])).value.join('\n'));
   const repo = 'repos/{owner}/{repo}';
   const { path = '', head_sha: commit = '' } = answerOf(await call('gh', root, ['api', `${repo}/actions/runs/${run}`])) as { path?: string; head_sha?: string };
   const [file] = path.split('@');
   if (!/^\.github\/workflows\/[^/?#]+\.ya?ml$/.test(file!) || !/^[\da-f]{40,64}$/.test(commit)) return [];
   return jobsOf(await call('gh', root, ['api', '-H', 'Accept: application/vnd.github.raw+json', `${repo}/contents/${encodeURI(file!)}?ref=${commit}`]));
}

async function azurePipelinesOf(root: string, top: number, pipeline?: number): Promise<Pipelines> {
   const [all, runs] = await Promise.all([
      call('az', root, ['pipelines', 'list', '--output', 'json']).then((text) => answerOf(text) as { id: number; name: string }[]),
      call('az', root, ['pipelines', 'runs', 'list', '--top', String(top), '--query-order', 'QueueTimeDesc', ...(pipeline ? ['--pipeline-ids', String(pipeline)] : []), '--output', 'json']).then(
         (text) =>
            answerOf(text) as {
               id: number;
               buildNumber: string;
               definition: { name: string };
               project: { id: string };
               sourceBranch: string;
               status: string;
               result?: string | null;
               queueTime: string;
               startTime?: string | null;
               finishTime?: string | null;
               url: string;
            }[]
      ),
   ]);
   return {
      all: all.map(({ id, name }) => ({ id, name })).sort((one, other) => one.name.localeCompare(other.name)),
      more: runs.length >= top,
      runs: runs.map((run) => ({
         id: run.id,
         project: run.project.id,
         name: run.definition.name,
         number: run.buildNumber,
         branch: run.sourceBranch.replace(/^refs\/(?:heads|tags)\//, ''),
         pr: /^refs\/pull\/(\d+)\//.exec(run.sourceBranch)?.[1],
         state: runState(run.status, run.result),
         at: Date.parse(run.queueTime),
         tookMs: lasted(run.startTime, run.finishTime),
         url: run.url.replace(/\/_apis\/build\/Builds\//i, '/_build/results?buildId='),
      })),
   };
}

// Partly succeeded means a step failed; what was cancelled did not finish. VI: Thành công một phần nghĩa là có bước lỗi; thứ bị hủy là chưa chạy xong.
const runState = (status: string, result?: string | null) =>
   status !== 'completed' ? 'pending' : result === 'succeeded' || result === 'succeededWithIssues' ? 'success' : result === 'canceled' || result === 'skipped' ? 'skipped' : 'failure';

const ofRun = (project: string, run: number) => {
   if (!/^[\da-f-]{36}$/i.test(project) || !Number.isSafeInteger(run)) throw new Error('Not a pipeline run');
   return [`project=${project}`, `buildId=${run}`];
};

// The stages, jobs and steps of a run in the order they run. A phase shows only while it has no job, as one that is skipped; the
// one stage of a pipeline written without stages has no name of its own, so it is left out.
// VI: Các stage, job và bước của một lượt theo thứ tự chạy. Phase chỉ hiện khi chưa có job, như khi bị bỏ qua; stage duy nhất của
// VI: pipeline viết không có stage thì không có tên riêng nên được bỏ ra.
export async function pipelineSteps(root: string, project: string, run: number): Promise<PipelineStep[]> {
   if (!Number.isSafeInteger(run)) throw new Error('Not a pipeline run');
   if ((await hostingOf(root)) === 'github') return workflowSteps(root, run);
   type Record = { id: string; parentId?: string | null; type: string; name: string; refName?: string | null; order?: number | null; state: string; result?: string | null; startTime?: string | null; finishTime?: string | null; log?: { id: number } | null };
   // A run that has not begun has none. VI: Lượt chưa bắt đầu thì chưa có gì.
   const records = (await azureRest<{ records?: Record[] } | null>(root, 'build', 'timeline', ofRun(project, run)))?.records ?? [];
   const under = (parent: string) => records.filter(({ parentId }) => (parentId ?? '') === parent);
   const steps: PipelineStep[] = [];
   const walk = (parent: string, depth: number, phase?: Record) => {
      for (const one of under(parent).sort((a, b) => (a.order ?? 0) - (b.order ?? 0))) {
         const kind = one.type === 'Stage' ? 'stage' : one.type === 'Job' || one.type === 'Phase' ? 'job' : one.type === 'Task' ? 'step' : undefined;
         const hidden = !kind || one.name === '__default' || (one.type === 'Phase' && under(one.id).some(({ type }) => type === 'Job'));
         if (!hidden) {
            const tookMs = Date.parse(one.finishTime ?? '') - Date.parse(one.startTime ?? '');
            steps.push({ id: one.id, name: one.name, kind, depth, state: runState(one.state, one.result), tookMs: tookMs > 0 ? tookMs : undefined, since: one.state === 'inProgress' ? Date.parse(one.startTime ?? '') || undefined : undefined, log: kind === 'step' ? one.log?.id : undefined, ref: (kind === 'step' ? undefined : one.type === 'Job' ? phase : one)?.refName ?? undefined });
         }
         walk(one.id, hidden ? depth : depth + 1, one.type === 'Phase' ? one : undefined);
      }
   };
   walk('', 0);
   return steps;
}

// shortcut: only the end of a very long log is shown; read it in parts when people need the start.
// VI: shortcut: log rất dài chỉ hiện phần cuối; đọc theo từng phần khi có người cần phần đầu.
const MOST_LINES = 5000;
export async function pipelineLog(root: string, project: string, run: number, log: number, step: string): Promise<{ lines: string[]; cut: boolean }> {
   if (!Number.isSafeInteger(log)) throw new Error('Not a log');
   let text: string;
   if ((await hostingOf(root)) === 'github') {
      // Each line is "job, tab, step, tab, words". When gh cannot tell the steps apart, the whole job is shown.
      // VI: Mỗi dòng là "job, tab, bước, tab, nội dung". Khi gh không tách được các bước, cả job được hiện.
      // `run view` refuses the log of an ended job while another job of its run goes on; the job's own log has no step names.
      // VI: `run view` từ chối log của job đã xong khi job khác trong lượt còn chạy; log riêng của job thì không có tên bước.
      // A new gh prints a log with colours only when told to, and an older one does not know that word. The colours are taken off below.
      // VI: gh mới chỉ in log có màu khi được bảo, còn gh cũ không biết từ đó. Màu được bỏ ở dưới.
      const ofJob = ['api', `repos/{owner}/{repo}/actions/jobs/${log}/logs`];
      const all = (
         await call('gh', root, ['run', 'view', '--job', String(log), '--log'])
            .catch(() => call('gh', root, [...ofJob, '--allow-escape-sequences']))
            .catch(() => call('gh', root, ofJob))
      ).split('\n');
      const own = all.filter((line) => line.split('\t', 2)[1] === step);
      text = (own.length ? own : all).join('\n');
   } else text = (await azureRest<{ value: string[] }>(root, 'build', 'logs', [...ofRun(project, run), `logId=${log}`])).value.join('\n');
   const lines = plainLines(text);
   return { lines: lines.slice(-MOST_LINES), cut: lines.length > MOST_LINES };
}

const THREADS = `query($owner:String!,$name:String!,$number:Int!){repository(owner:$owner,name:$name){pullRequest(number:$number){
reviewThreads(last:100){nodes{id isResolved path line originalLine comments(first:20){nodes{author{login} body}}}}
reviews(last:30){nodes{id author{login} body}}
comments(last:30){nodes{id author{login} body isMinimized}}}}}`;

type Said = { author?: { login: string } | null; body: string };
// What was said in one place, each person's words named when there are several. VI: Những gì được nói ở một chỗ, có tên từng người khi có nhiều người.
const threadText = (said: { who: string; text: string }[]) =>
   (said.length > 1 ? said.map(({ who, text }) => `${who}: ${text}`).join('\n') : (said[0]?.text ?? '')).trim().slice(0, 4000);

// The review comments of the branch's pull request that nobody marked as dealt with. They are other people's words: the
// person picks which ones the agent gets. VI: Các nhận xét review của pull request trên nhánh mà chưa ai đánh dấu đã xử lý. Đó là lời
// VI: của người khác: người dùng chọn cái nào được đưa cho agent.
export async function reviewNotes(root: string, branch: string): Promise<ReviewNote[]> {
   const { hosting, pr, problem } = await pullRequestOf(root, branch);
   if (problem) throw new Error(problem);
   if (!pr) return [];
   const notes: ReviewNote[] = [];
   if (hosting === 'github') {
      const { data } = answerOf(
         await call('gh', root, ['api', 'graphql', '-F', 'owner={owner}', '-F', 'name={repo}', '-F', `number=${pr.number}`, '-f', `query=${THREADS}`])
      ) as {
         data: {
            repository: {
               pullRequest: {
                  reviewThreads: { nodes: { id: string; isResolved: boolean; path: string; line?: number | null; originalLine?: number | null; comments: { nodes: Said[] } }[] };
                  reviews: { nodes: (Said & { id: string })[] };
                  comments: { nodes: (Said & { id: string; isMinimized: boolean })[] };
               };
            };
         };
      };
      const { reviewThreads, reviews, comments } = data.repository.pullRequest;
      // A deleted account has no name. VI: Tài khoản đã xoá thì không có tên.
      const by = ({ author }: Said) => author?.login ?? 'ghost';
      for (const { id, isResolved, path, line, originalLine, comments } of reviewThreads.nodes) {
         if (isResolved || !comments.nodes.length) continue;
         notes.push({ id, who: by(comments.nodes[0]), text: threadText(comments.nodes.map((one) => ({ who: by(one), text: one.body }))), path, line: line ?? originalLine ?? undefined });
      }
      for (const one of [...reviews.nodes, ...comments.nodes.filter(({ isMinimized }) => !isMinimized)]) {
         notes.push({ id: one.id, who: by(one), text: threadText([{ who: by(one), text: one.body }]) });
      }
   } else if (hosting === 'azure') {
      const { value } = await azureRest<{
         value: {
            id: number;
            status?: string;
            isDeleted?: boolean;
            threadContext?: { filePath?: string; rightFileStart?: { line?: number } | null } | null;
            comments: { author?: { displayName?: string }; content?: string; commentType?: string; isDeleted?: boolean }[];
         }[];
      }>(root, 'git', 'pullRequestThreads', await azureRoute(root, pr.number));
      for (const { id, status, isDeleted, threadContext, comments } of value) {
         // Azure DevOps' own notes, such as a vote, are of type system. VI: Ghi chú của chính Azure DevOps, như một lượt vote, có loại system.
         const said = comments.filter((one) => !one.isDeleted && one.commentType !== 'system').map((one) => ({ who: one.author?.displayName ?? '?', text: one.content ?? '' }));
         if (isDeleted || !said.length || (status && status !== 'active' && status !== 'pending')) continue;
         notes.push({ id: String(id), who: said[0].who, text: threadText(said), path: threadContext?.filePath?.replace(/^\//, ''), line: threadContext?.rightFileStart?.line });
      }
   }
   return notes.filter(({ text }) => text);
}

// Something that happened on a pull request, for an automation that waits for it. `key` names it: one it has seen never
// runs again. `facts` is what the agent gets, in other people's words.
// VI: Điều xảy ra trên một pull request, cho automation chờ nó. `key` là tên của nó: đã thấy thì không chạy lại. `facts`
// VI: là những gì agent nhận, là lời của người khác.
export type PullEvent = { key: string; facts: { pullRequest: number; comments?: unknown[]; [fact: string]: unknown } };

const MINE = `query($owner:String!,$name:String!){viewer{login} repository(owner:$owner,name:$name){pullRequests(states:OPEN,first:50,orderBy:{field:UPDATED_AT,direction:DESC}){nodes{
number title url headRefName author{login}
comments(last:20){nodes{id author{login} body}}
reviews(last:20){nodes{id author{login} body}}
reviewThreads(last:50){nodes{path line comments(last:5){nodes{id author{login} body}}}}}}}}`;
type Id = { id: string };
type MinePull = {
   number: number;
   title: string;
   url: string;
   headRefName: string;
   author?: { login: string } | null;
   comments: { nodes: (Said & Id)[] };
   reviews: { nodes: (Said & Id)[] };
   reviewThreads: { nodes: { path: string; line?: number | null; comments: { nodes: (Said & Id)[] } }[] };
};

// shortcut: the 100 newest open pull requests (20 on Azure DevOps when each needs a question of its own); page through
// them when a project has more. VI: 100 pull request đang mở mới nhất (20 trên Azure DevOps khi mỗi cái cần hỏi riêng).
export async function pullEvents(root: string, kind: PullEventKind): Promise<PullEvent[]> {
   // Asked on a timer, so it does not start a Linux that is off; the next time finds what is still open. VI: Được hỏi theo giờ, nên không bật bản Linux đang tắt; lần sau vẫn thấy những gì còn mở.
   if (await isAsleep(root)) {
      throw new Problem('Dự án này nằm trong WSL và bản Linux đó đang tắt, nên chưa hỏi. Flowie hỏi lại khi nó chạy.', 'This project is inside WSL and that Linux is off, so nothing was asked. Flowie asks again once it runs.');
   }
   const hosting = await hostingOf(root);
   if (hosting === 'none') throw new Problem('Origin của dự án này không phải GitHub hay Azure DevOps.', 'This project’s origin is not on GitHub or Azure DevOps.');
   const commentsOf = (facts: PullEvent['facts'], said: { id: string; who: string; text: string; path?: string; line?: number }[]): PullEvent[] => {
      const comments = said.filter(({ text }) => text.trim());
      return comments.map(({ id, ...one }) => ({ key: id, facts: { ...facts, comments: [{ ...one, text: one.text.slice(0, 4000) }] } }));
   };
   if (hosting === 'github') {
      if (kind === 'comment') {
         const { data } = answerOf(await call('gh', root, ['api', 'graphql', '-F', 'owner={owner}', '-F', 'name={repo}', '-f', `query=${MINE}`])) as {
            data: { viewer: { login: string }; repository: { pullRequests: { nodes: MinePull[] } } };
         };
         const me = data.viewer.login;
         return data.repository.pullRequests.nodes
            .filter(({ author }) => author?.login === me)
            .flatMap((pr) =>
               commentsOf(
                  { pullRequest: pr.number, title: pr.title, branch: pr.headRefName, url: pr.url },
                  [
                     ...[...pr.comments.nodes, ...pr.reviews.nodes].map((one) => ({ ...one, path: undefined, line: undefined })),
                     ...pr.reviewThreads.nodes.flatMap(({ path, line, comments }) => comments.nodes.map((one) => ({ ...one, path, line: line ?? undefined }))),
                  ]
                     // What this account wrote, an agent's own answers included, is no news. VI: Lời của chính tài khoản này, kể cả câu agent trả lời, không phải tin mới.
                     .filter(({ author }) => author?.login !== me)
                     .map(({ id, author, body, path, line }) => ({ id, who: author?.login ?? 'ghost', text: body, path, line }))
               )
            );
      }
      const pulls = answerOf(
         await call('gh', root, ['pr', 'list', '--state', 'open', '--limit', '100', '--json', 'number,title,url,author,headRefName,headRefOid,statusCheckRollup'])
      ) as { number: number; title: string; url: string; author?: { login?: string }; headRefName: string; headRefOid: string; statusCheckRollup?: { name?: string; context?: string; conclusion?: string; state?: string }[] }[];
      return pulls.flatMap((pr) => {
         const facts = { pullRequest: pr.number, title: pr.title, by: pr.author?.login, branch: pr.headRefName, url: pr.url };
         if (kind === 'pr') return [{ key: String(pr.number), facts }];
         const failedChecks = (pr.statusCheckRollup ?? []).filter((one) => gitHubState(one.conclusion || one.state || '') === 'failure').map((one) => one.name || one.context || 'check');
         return failedChecks.length ? [{ key: `${pr.number}@${pr.headRefOid}`, facts: { ...facts, failedChecks } }] : [];
      });
   }
   const pulls = answerOf(
      await call('az', root, ['repos', 'pr', 'list', '--status', 'active', '--top', kind === 'pr' ? '100' : '20', ...(kind === 'comment' ? ['--creator', 'me'] : []), '--output', 'json'])
   ) as { pullRequestId: number; title: string; sourceRefName?: string; createdBy?: { id?: string; displayName?: string }; repository?: { webUrl?: string }; lastMergeSourceCommit?: { commitId?: string } }[];
   const events: PullEvent[] = [];
   for (const pr of pulls) {
      const number = pr.pullRequestId;
      const facts = { pullRequest: number, title: pr.title, by: pr.createdBy?.displayName, branch: pr.sourceRefName?.replace(/^refs\/heads\//, ''), url: `${pr.repository?.webUrl ?? ''}/pullrequest/${number}` };
      if (kind === 'pr') events.push({ key: String(number), facts });
      else if (kind === 'check') {
         const policies = answerOf(await call('az', root, ['repos', 'pr', 'policy', 'list', '--id', String(number), '--output', 'json'])) as AzurePolicy[];
         const failedChecks = policies.filter(({ status }) => azureState(status) === 'failure').map(({ configuration }) => configuration?.type?.displayName ?? 'Policy');
         if (failedChecks.length) events.push({ key: `${number}@${pr.lastMergeSourceCommit?.commitId ?? ''}`, facts: { ...facts, failedChecks } });
      } else {
         const { value } = await azureRest<{
            value: { id: number; isDeleted?: boolean; threadContext?: { filePath?: string; rightFileStart?: { line?: number } | null } | null; comments: { id: number; author?: { id?: string; displayName?: string }; content?: string; commentType?: string; isDeleted?: boolean }[] }[];
         }>(root, 'git', 'pullRequestThreads', await azureRoute(root, number));
         events.push(
            ...commentsOf(
               facts,
               value.filter(({ isDeleted }) => !isDeleted).flatMap(({ id, threadContext, comments }) =>
                  comments
                     .filter((one) => !one.isDeleted && one.commentType !== 'system' && one.author?.id !== pr.createdBy?.id)
                     .map((one) => ({ id: `${number}/${id}/${one.id}`, who: one.author?.displayName ?? '?', text: one.content ?? '', path: threadContext?.filePath?.replace(/^\//, ''), line: threadContext?.rightFileStart?.line }))
               )
            )
         );
      }
   }
   return events;
}
