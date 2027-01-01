// A stand-in for `az repos`: `pr list` answers from a state file, `pr policy list` gives the policies the
// test chose, and `pr create` records what it was given.
// VI: Bản giả của `az repos`: `pr list` trả lời từ file trạng thái, `pr policy list` trả các policy test chọn, và
// VI: `pr create` ghi lại những gì nó nhận.
import { readFileSync, writeFileSync } from 'node:fs';

const args = process.argv.slice(2);
const file = process.env.FAKE_AZ_STATE;
const state = (() => {
   try {
      return JSON.parse(readFileSync(file, 'utf8'));
   } catch {
      return { created: [] };
   }
})();
const flag = (name) => args[args.indexOf(name) + 1];
const command = args.slice(0, 3).join(' ');

// What az answers before it can do its work. VI: Lời az trả khi chưa làm việc được.
if (state.refuses) {
   console.error(`ERROR: ${state.refuses}`);
   process.exit(1);
}
if (command === 'repos pr list' && !args.includes('--source-branch')) {
   console.log(JSON.stringify(state.active ?? []));
} else if (command === 'repos pr list') {
   const pr = state.created.find((one) => one.source === flag('--source-branch'));
   console.log(
      JSON.stringify(
         pr
            ? [{ pullRequestId: 42, title: pr.title, status: pr.status ?? 'active', isDraft: pr.draft, repository: { webUrl: 'https://dev.azure.com/bsr/web/_git/web' }, ...state.more }]
            : []
      )
   );
} else if (args[0] === 'repos' && args[1] === 'show' && state.guards) {
   console.log(JSON.stringify({ id: `id of ${flag('--repository')}` }));
} else if (command === 'repos policy list' && state.guards) {
   console.log(JSON.stringify(state.guards[`${flag('--repository-id')} ${flag('--branch')}`] ?? []));
} else if (command === 'repos pr policy') {
   console.log(
      JSON.stringify(state.policies ?? [
         { status: 'approved', configuration: { type: { displayName: 'Build' } }, context: { buildId: 9 } },
         { status: 'running', configuration: { type: { displayName: 'Minimum reviewers' } } },
      ])
   );
} else if (command === 'pipelines runs list') {
   const only = args.includes('--pipeline-ids') && Number(flag('--pipeline-ids'));
   console.log(JSON.stringify((state.runs ?? []).filter(({ definition }) => !only || definition.id === only).slice(0, Number(flag('--top')))));
} else if (args[0] === 'pipelines' && args[1] === 'list') {
   console.log(JSON.stringify(state.pipelines ?? []));
} else if (command === 'repos pr show') {
   console.log(JSON.stringify({ repository: { id: 'repo-1', project: { id: 'project-1' } } }));
} else if (args[0] === 'devops' && args[1] === 'invoke') {
   const route = args.slice(args.indexOf('--route-parameters') + 1, args.indexOf('--api-version'));
   console.log(JSON.stringify(state.rest[[flag('--resource'), ...route].join(' ')]));
} else if (command === 'repos pr update') {
   state.updated = args;
   state.created[0].status = flag('--status');
   writeFileSync(file, JSON.stringify(state));
   console.log('{}');
} else if (command === 'repos pr create') {
   state.created.push({
      source: flag('--source-branch'),
      target: flag('--target-branch'),
      title: flag('--title'),
      description: flag('--description'),
      draft: flag('--draft') === 'true',
   });
   writeFileSync(file, JSON.stringify(state));
   console.log(JSON.stringify({ pullRequestId: 42 }));
} else {
   console.error(`fake az: unknown ${args.join(' ')}`);
   process.exit(1);
}
