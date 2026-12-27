// The tables of docker, gh, ls and git diff in the real app (DTD-2153): what is asked for besides the words of the command, and the colour of
// every state, which has its words too. The programs are stand-ins in the project's folder that print what the real ones do.
// VI: Bảng của docker, gh, ls và git diff trong app thật (DTD-2153): phần hỏi thêm ngoài chữ của lệnh, và màu của từng trạng thái, luôn có chữ đi
// VI: kèm. Các chương trình là bản giả nằm trong thư mục dự án, in ra đúng như bản thật.
import assert from 'node:assert/strict';
import { chmod, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { until } from './wait.mjs';
import { openWorkspaceApp } from './workspace-app.mjs';

const SAYS = {
   docker: `CONTAINER ID   IMAGE         COMMAND                  CREATED       STATUS                          PORTS                    NAMES
1f0c2c8a7f11   postgres:17   "docker-entrypoint.s…"   2 hours ago   Up 2 hours (healthy)            0.0.0.0:5432->5432/tcp   shop-db
7cc1d2e3f4a5   shop-worker   "node worker.mjs"        3 hours ago   Restarting (1) 12 seconds ago                            shop-worker`,
   gh: `
Showing 3 of 3 open pull requests in acme/web

ID   TITLE                                  BRANCH      CREATED AT
#15  The delivery fee is counted once f...  fix/fee     about 2 hours ago
#12  Deliver one order to several addre...  feat/many   about 5 hours ago
#9   A newer map library                    chore/map   about 1 day ago`,
   ls: 'apps  node_modules  readme.md',
};
const row = (number, name, title, ...nodes) => [`p${number}`, { number, title, state: 'OPEN', author: { login: 'x', name }, commits: { nodes: [{ commit: { statusCheckRollup: { contexts: { nodes } } } }] } }];
const DONE = { status: 'COMPLETED', conclusion: 'SUCCESS' };
const state = join(tmpdir(), `flowie-rows-${process.pid}.json`);
let work, pane;
const tile = () => pane.locator('[data-tile][data-tab-kind="terminal"]:visible');
// Every row as its words, and the last part at its right with the name of its colour. VI: Mỗi hàng là các chữ của nó, và phần cuối bên phải kèm tên màu.
const read = (kind) => tile().locator(`[data-result="${kind}"]`).last().evaluate((table) => {
   const names = Object.fromEntries(['--added', '--removed', '--agent-working', '--muted-foreground'].map((name) => {
      const probe = Object.assign(document.createElement('i'), { style: `color: var(${name})` });
      table.append(probe);
      const { color } = getComputedStyle(probe);
      probe.remove();
      return [color, name];
   }));
   const words = (node) => node.innerText.replace(/\s+/g, ' ').trim();
   return {
      sums: [...table.querySelectorAll('header > :not(button)')].map(words),
      rows: [...table.querySelectorAll('[data-row]')].map((row) => {
         const end = row.lastElementChild.lastElementChild;
         return [...[...row.children].slice(0, -1).map((part) => (part.matches('svg') ? part.classList[1] : words(part))), ...(end ? [words(end), names[getComputedStyle(end).color]] : [])].join(' | ');
      }),
      fits: [...table.querySelectorAll('[data-row]')].every((row) => row.scrollWidth <= row.clientWidth && row.offsetHeight === 27) && table.firstElementChild.getBoundingClientRect().bottom <= table.getBoundingClientRect().bottom + 0.5,
   };
});
const shows = async (command, kind, expected) => {
   await tile().locator('.xterm-helper-textarea').focus();
   await pane.keyboard.type(command);
   await pane.keyboard.press('Enter');
   await tile().locator(`[data-result="${kind}"]`).last().waitFor();
   let found;
   await until(command, async () => JSON.stringify((found = await read(kind))) === JSON.stringify(expected)).catch(() => assert.deepEqual(found, expected));
   if (process.env.FLOWIE_SHOTS) await work.shot(`table-${kind}`);
};

before(async () => {
   await writeFile(state, JSON.stringify({ rows: { data: { repository: Object.fromEntries([
      row(15, 'Mai Tran', 'The delivery fee is counted once for each address', { status: 'COMPLETED', conclusion: 'FAILURE' }, DONE), row(12, 'Lan Nguyen', 'Deliver one order to several addresses', { status: 'IN_PROGRESS' }, DONE), row(9, 'Binh Trinh', 'A newer map library', DONE),
   ]) } } }));
   work = await openWorkspaceApp({
      settings: { prompt: undefined },
      env: { FLOWIE_GIT_HOSTING: 'github', FLOWIE_GH_PATH: fileURLToPath(new URL('./fixtures/fake-gh.mjs', import.meta.url)), FAKE_GH_STATE: state },
      tabs: [{ contentType: 'terminal', label: 'Terminal' }],
      make: async (repository, git) => {
         await mkdir(join(repository, 'apps'));
         await mkdir(join(repository, 'node_modules'));
         await writeFile(join(repository, 'readme.md'), 'one\ntwo\n');
         for (const [name, words] of Object.entries(SAYS)) {
            await writeFile(join(repository, `${name}.mjs`), `console.log(${JSON.stringify(words)});\n`);
            if (process.platform === 'win32') await writeFile(join(repository, `${name}.cmd`), `@node "%~dp0${name}.mjs"\r\n`);
            else {
               await writeFile(join(repository, name), `#!/bin/sh\nexec node "$(dirname "$0")/${name}.mjs"\n`);
               await chmod(join(repository, name), 0o755);
            }
         }
         git('add', '-A');
         git('commit', '-q', '-m', 'first');
         await writeFile(join(repository, 'readme.md'), 'one\n2\nthree\n');
      },
   });
   pane = work.pane;
   pane.setDefaultTimeout(15_000);
   await tile().locator('[data-prompt="waits"]').waitFor();
});
after(() => work?.end());

test('gh pr list: the whole title, the author, and the checks in colour and words', () =>
   shows('./gh pr list', 'pulls', {
      sums: ['3 open pull requests'],
      rows: [
         '#15 | MT | The delivery fee is counted once for each address | 1 failed | --removed',
         '#12 | LN | Deliver one order to several addresses | running | --agent-working',
         '#9 | BT | A newer map library | passed | --added',
      ],
      fits: true,
   }));

test('docker ps: the port of one that runs, and why another does not', () =>
   shows('./docker ps', 'docker', { sums: ['2 containers', '1 with an error'], rows: ['● | shop-db postgres:17 | :5432 | --muted-foreground', '● | shop-worker restarting | error | --removed'], fits: true }));

test('ls: which names are folders, ignored ones too', () =>
   shows('./ls', 'files', { sums: ['2 folders, 1 file'], rows: ['lucide-folder | apps', 'lucide-folder | node_modules', 'lucide-file | readme.md'], fits: true }));

test('git diff: one row for a file with its lines', () =>
   shows('git --no-pager diff', 'diff', { sums: ['1 file changed', '+2 −1'], rows: ['M | readme.md | +2 −1 | --muted-foreground'], fits: true }));
