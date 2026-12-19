// A stand-in for the GitHub CLI: `gh pr list` answers from a state file (empty until a pull request is
// made, then that pull request with the checks the test chose), and `gh pr create` records what it was
// given. VI: Bản giả của GitHub CLI: `gh pr list` trả lời từ file trạng thái (rỗng tới khi có pull request, sau
// VI: đó là pull request đó cùng các check test chọn), và `gh pr create` ghi lại những gì nó nhận.
import { readFileSync, writeFileSync } from 'node:fs';

const args = process.argv.slice(2);
const file = process.env.FAKE_GH_STATE;
const state = (() => {
   try {
      return JSON.parse(readFileSync(file, 'utf8'));
   } catch {
      return { created: [] };
   }
})();
const flag = (name) => args[args.indexOf(name) + 1];

if (args[0] === 'pr' && args[1] === 'list') {
   const head = flag('--head');
   const pr = state.created.find((one) => one.head === head);
   const checks = JSON.parse(process.env.FAKE_GH_CHECKS ?? '[]');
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
} else {
   console.error(`fake gh: unknown ${args.join(' ')}`);
   process.exit(1);
}
