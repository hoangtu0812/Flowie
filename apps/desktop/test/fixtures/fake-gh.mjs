// A stand-in for the GitHub CLI: `gh pr list` answers from a state file (empty until a pull request is
// made, then that pull request with the checks the test chose), and `gh pr create` records what it was
// given. VI: Bản giả của GitHub CLI: `gh pr list` trả lời từ file trạng thái (rỗng tới khi có pull request, sau
// VI: đó là pull request đó cùng các check test chọn), và `gh pr create` ghi lại những gì nó nhận.
// `gh pr merge` and `gh run rerun` are recorded too. VI: `gh pr merge` và `gh run rerun` cũng được ghi lại.
// With `real` in its state, a pull request is at the commit its branch has on origin. VI: Khi trạng thái có `real`, pull request nằm ở commit mà nhánh của nó đang có trên origin.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const args = process.argv.slice(2);
const file = process.env.FAKE_GH_STATE;
// Another call can be writing it: read again until it is whole. VI: Lệnh gọi khác có thể đang ghi: đọc lại tới khi trọn vẹn.
const state = (() => {
   for (let turn = 0; turn < 20 && existsSync(file); turn += 1) {
      try {
         return JSON.parse(readFileSync(file, 'utf8'));
      } catch {
         Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25);
      }
   }
   return { created: [] };
})();
const flag = (name) => args[args.indexOf(name) + 1];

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
   writeFileSync(file, JSON.stringify(state));
   console.log(`https://github.com/acme/web/pull/${pr.number}`);
} else if (args[0] === 'repo' && args[1] === 'view') {
   console.log(JSON.stringify({ mergeCommitAllowed: true, squashMergeAllowed: true, rebaseMergeAllowed: false, viewerDefaultMergeMethod: 'SQUASH' }));
} else if (args[0] === 'pr' && args[1] === 'merge' && state.refuses) {
   console.error(state.refuses);
   process.exit(1);
} else if (args[0] === 'pr' && args[1] === 'merge') {
   state.merged = args;
   state.created.find((one) => String(one.number) === args[2]).state = 'MERGED';
   writeFileSync(file, JSON.stringify(state));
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
   state.asked = [...(state.asked ?? []), args];
   writeFileSync(file, JSON.stringify(state));
   console.log(JSON.stringify(args[1] === 'graphql' ? (args.some((arg) => arg.includes('fragment row')) ? state.rows : state.threads) : (state.annotations ?? [])));
} else if (args[0] === 'run' && args[1] === 'rerun') {
   state.reruns = [...(state.reruns ?? []), args.slice(2)];
   writeFileSync(file, JSON.stringify(state));
} else {
   console.error(`fake gh: unknown ${args.join(' ')}`);
   process.exit(1);
}
