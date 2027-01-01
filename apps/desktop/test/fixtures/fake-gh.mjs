// A stand-in for the GitHub CLI: `gh pr list` answers from a state file (empty until a pull request is
// made, then that pull request with the checks the test chose), and `gh pr create` records what it was
// given. VI: Bản giả của GitHub CLI: `gh pr list` trả lời từ file trạng thái (rỗng tới khi có pull request, sau
// VI: đó là pull request đó cùng các check test chọn), và `gh pr create` ghi lại những gì nó nhận.
// `gh pr merge` and `gh run rerun` are recorded too. VI: `gh pr merge` và `gh run rerun` cũng được ghi lại.
// With `real` in its state, a pull request is at the commit its branch has on origin. VI: Khi trạng thái có `real`, pull request nằm ở commit mà nhánh của nó đang có trên origin.
import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';

const args = process.argv.slice(2);
const file = process.env.FAKE_GH_STATE;
// Another call, or the test, can be at the file: tried again for half a second, then the call fails. VI: Lệnh gọi khác hoặc bài thử có thể đang dùng file: thử lại trong nửa giây, rồi lệnh gọi báo lỗi.
const patient = (work) => {
   for (let turn = 1; ; turn += 1) {
      try {
         return work();
      } catch (cause) {
         if (turn === 20) {
            console.error(`fake gh: its state cannot be read or written: ${cause.message}`);
            process.exit(1);
         }
         Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25);
      }
   }
};
// Empty only before the first write: a broken one taken for empty would lose what the test set, and a merge would wait on without a word (DTD-2453).
// VI: Chỉ rỗng trước lần ghi đầu: coi file hỏng là rỗng sẽ làm mất những gì bài thử đặt, và lần gộp cứ chờ mà không báo gì (DTD-2453).
const state = existsSync(file) ? patient(() => JSON.parse(readFileSync(file, 'utf8'))) : { created: [] };
// Whole or not at all, also with another call at work or when this one is ended in the middle. VI: Ghi trọn hoặc không ghi gì, kể cả khi có lệnh gọi khác đang chạy hay lệnh này bị tắt giữa chừng.
const save = () => {
   const next = `${file}.${process.pid}`;
   writeFileSync(next, JSON.stringify(state));
   patient(() => renameSync(next, file));
};
const flag = (name) => args[args.indexOf(name) + 1];

// As gh does before a sign-in. VI: Như gh khi chưa đăng nhập.
if (state.signedOut) {
   console.error('To get started with GitHub CLI, please run:  gh auth login\nAlternatively, populate the GH_TOKEN environment variable with a GitHub API authentication token.');
   process.exit(4);
}
if (args[0] === 'pr' && args[1] === 'list' && !args.includes('--head')) {
   console.log(JSON.stringify(state.open ?? []));
} else if (args[0] === 'pr' && args[1] === 'list') {
   const head = flag('--head');
   const pr = state.created.find((one) => one.head === head);
   const checks = state.checks ?? JSON.parse(process.env.FAKE_GH_CHECKS ?? '[]');
   console.log(
      JSON.stringify(
         pr
            ? [
                 {
                    number: pr.number,
                    url: `https://github.com/acme/web/pull/${pr.number}`,
                    title: pr.title,
                    state: pr.state ?? 'OPEN',
                    isDraft: pr.draft,
                    statusCheckRollup: checks,
                    baseRefName: pr.base,
                    headRefOid: state.real ? execFileSync('git', ['ls-remote', 'origin', `refs/heads/${pr.head}`], { encoding: 'utf8' }).slice(0, 40) : (pr.headRefOid ?? 'a'.repeat(40)),
                    mergeable: pr.mergeable ?? 'MERGEABLE',
                    latestReviews: state.reviews,
                    reviewRequests: state.reviewRequests,
                 },
              ]
            : []
      )
   );
} else if (args[0] === 'pr' && args[1] === 'create') {
   const pr = {
      number: 7,
      head: flag('--head'),
      base: flag('--base'),
      title: flag('--title'),
      body: flag('--body'),
      draft: args.includes('--draft'),
      cwd: process.cwd(),
   };
   state.created.push(pr);
   save();
   console.log(`https://github.com/acme/web/pull/${pr.number}`);
} else if (args[0] === 'repo' && args[1] === 'view') {
   console.log(JSON.stringify({ mergeCommitAllowed: true, squashMergeAllowed: true, rebaseMergeAllowed: false, viewerDefaultMergeMethod: 'SQUASH' }));
} else if (args[0] === 'pr' && args[1] === 'merge' && state.refuses) {
   console.error(state.refuses);
   process.exit(1);
} else if (args[0] === 'pr' && args[1] === 'merge') {
   state.merged = args;
   state.orders = (state.orders ?? 0) + 1;
   // With `holds` it takes the order and keeps the pull request open, as a merge queue does. VI: Có `holds` thì nó nhận lệnh mà vẫn để pull request mở, như một hàng chờ gộp.
   if (!state.holds) state.created.find((one) => String(one.number) === args[2]).state = 'MERGED';
   save();
   // The connection is gone after the order went through. VI: Mất kết nối sau khi lệnh đã được thực hiện.
   if (state.lost) {
      console.error(state.lost);
      process.exit(1);
   }
} else if (args[0] === 'workflow' && args[1] === 'list') {
   console.log(JSON.stringify(state.workflows ?? []));
} else if (args[0] === 'run' && args[1] === 'list') {
   const only = args.includes('--workflow') && state.workflows.find(({ id }) => String(id) === flag('--workflow')).name;
   console.log(JSON.stringify((state.runs ?? []).filter(({ workflowName }) => !only || workflowName === only).slice(0, Number(flag('--limit')))));
} else if (args[0] === 'run' && args[1] === 'view' && args.includes('--json')) {
   console.log(JSON.stringify({ jobs: state.jobs[args[2]] }));
} else if (args[0] === 'run' && args[1] === 'view' && args.includes('--log')) {
   if (!state.logs[flag('--job')]) {
      console.error('run 4 is still in progress; logs will be available when it is complete');
      process.exit(1);
   }
   process.stdout.write(state.logs[flag('--job')]);
} else if (args[0] === 'api' && /actions\/jobs\/\d+\/logs$/.test(args[1])) {
   process.stdout.write(state.jobLogs[/(\d+)\/logs$/.exec(args[1])[1]]);
} else if (args[0] === 'api' && /actions\/runs\/\d+$/.test(args[1])) {
   console.log(JSON.stringify(state.file ? { path: '.github/workflows/ci.yml', head_sha: 'b'.repeat(40) } : {}));
} else if (args[0] === 'api' && args.at(-1) === `repos/{owner}/{repo}/contents/.github/workflows/ci.yml?ref=${'b'.repeat(40)}`) {
   process.stdout.write(state.file);
} else if (args[0] === 'api' && state.protection && /\/branches\//.test(args[1])) {
   console.log(JSON.stringify(state.protection[args[1]] ?? {}));
} else if (args[0] === 'run' && args[1] === 'view') {
   process.stdout.write(state.log ?? '');
} else if (args[0] === 'api') {
   // Kept apart: the app asks in the background while it merges, and a state written back then would take the new pull request away (DTD-2453).
   // VI: Ghi riêng: app hỏi ở phía sau cả trong lúc gộp, và trạng thái ghi trả lại lúc đó sẽ làm mất pull request vừa tạo (DTD-2453).
   appendFileSync(`${file}.asked`, `${JSON.stringify(args)}\n`);
   console.log(JSON.stringify(args[1] === 'graphql' ? (args.some((arg) => arg.includes('fragment row')) ? state.rows : state.threads) : (state.annotations ?? [])));
} else if (args[0] === 'run' && args[1] === 'rerun') {
   state.reruns = [...(state.reruns ?? []), args.slice(2)];
   save();
} else {
   console.error(`fake gh: unknown ${args.join(' ')}`);
   process.exit(1);
}
