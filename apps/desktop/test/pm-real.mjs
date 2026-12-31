// The PM of a room (DTD-2428) with the agents' own programs and the person's own sign-in: it costs real usage, so only `--real` does that, by
// hand and with the person's word. After `pnpm build`: `node test/pm-real.mjs --real claude`, then `--real codex`. Without `--real` it plays all of it with the
// stand-in agents, to show that the script itself runs to its end and cleans up; what they answer is no measure.
// Windows only. Everything lies in a folder of its own outside TEMP (FLOWIE_REAL_ROOT, else C:\flpm-real), also the TEMP of every program
// started here, as Codex on Windows has given itself rights on what lies in the person's TEMP. No sign-in and no setting is read or written
// here; Codex's config.toml is only hashed, to show that it stayed as it was. The programs keep their own session files, as with any use.
// VI: PM của phòng (DTD-2428) với chương trình thật của agent và phần đăng nhập của chính người dùng: tốn hạn mức thật, nên chỉ `--real` mới làm vậy, chạy
// VI: bằng tay khi người dùng đồng ý. Sau `pnpm build`: `node test/pm-real.mjs --real claude`, rồi `--real codex`. Không có `--real` thì chạy hết bằng
// VI: agent giả, để thấy chính script chạy tới cuối và dọn sạch; câu trả lời của chúng không phải số đo.
// VI: Chỉ cho Windows. Mọi thứ nằm trong một thư mục riêng ngoài TEMP (FLOWIE_REAL_ROOT, không có thì C:\flpm-real), kể cả TEMP của mọi chương trình mở ở
// VI: đây, vì Codex trên Windows từng tự thêm quyền lên những gì nằm trong TEMP của người dùng. Ở đây không đọc hay ghi phần đăng nhập và cài đặt nào;
// VI: config.toml của Codex chỉ được băm, để thấy nó còn nguyên. Các chương trình vẫn tự lưu file phiên của chúng như mọi lần dùng.
import { execFile, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmdirSync, rmSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { homedir, tmpdir, userInfo } from 'node:os';
import { basename, isAbsolute, join, relative } from 'node:path';
import { promisify } from 'node:util';
import { withoutModulePath } from './stop-daemon.mjs';
import { callDaemon, until } from './wait.mjs';
import { APP, claudeOnPath, openWorkspaceApp } from './workspace-app.mjs';

if (process.platform !== 'win32') throw new Error('Windows only: it tells its processes apart the way Windows does.');
const REAL = process.argv.includes('--real');
const named = process.argv.slice(2).filter((one) => ['claude', 'codex'].includes(one));
if (REAL && named.length !== 1) throw new Error('With --real name one agent: claude or codex.');
const TURN = REAL ? 5 * 60_000 : 45_000;
const MOST_TURNS = 9;

const within = (folder, path) => {
   const from = relative(realpathSync.native(folder), realpathSync.native(path));
   return !isAbsolute(from) && !/^\.\.([\\/]|$)/.test(from);
};
const temps = [tmpdir(), join(process.env.LOCALAPPDATA ?? '', 'Temp')].filter((one) => isAbsolute(one) && existsSync(one));
const root = process.env.FLOWIE_REAL_ROOT ?? 'C:\\flpm-real';
mkdirSync(root, { recursive: true });
const run = mkdtempSync(join(root, 'run-'));
const temp = join(run, 'tmp');
mkdirSync(temp);
Object.assign(process.env, { TEMP: temp, TMP: temp, TMPDIR: temp });
if (!within(run, tmpdir()) || temps.some((one) => within(one, tmpdir()))) throw new Error('The folder of this try lies in the TEMP of the person: name another with FLOWIE_REAL_ROOT.');

// What is printed names neither the person nor their folders. VI: Những gì in ra không có tên người dùng hay thư mục của họ.
const plain = (text) => [[run, '<try>'], [homedir(), '~'], [userInfo().username, '<person>']].reduce((left, [from, to]) => {
   const parts = from.split(/[\\/]+/).map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
   return left.replace(new RegExp(parts.join('[\\\\/]+'), 'gi'), to);
}, String(text));

const configHash = () => {
   try {
      return createHash('sha256').update(readFileSync(join(process.env.CODEX_HOME || join(homedir(), '.codex'), 'config.toml'))).digest('hex');
   } catch (cause) {
      if (cause.code === 'ENOENT') return 'none';
      throw cause;
   }
};

// The processes of this try: those whose command line names its folder, and all below them. One is known by its number and the time it began, as
// Windows gives a number again. VI: Các tiến trình của lần thử: tiến trình có thư mục của nó trong dòng lệnh, và mọi thứ bên dưới. Nhận ra nhau bằng số
// VI: cùng lúc bắt đầu, vì Windows dùng lại số cũ.
const opened = new Map();
async function processes() {
   const { stdout } = await promisify(execFile)('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
      `Get-CimInstance Win32_Process | Where-Object { $_.ProcessId -ne $PID } | ForEach-Object { "$($_.ProcessId)|$($_.ParentProcessId)|$($_.CreationDate.Ticks)|$("$($_.CommandLine)".Contains('${basename(run)}'))|$($_.Name)" }`],
   { encoding: 'utf8', windowsHide: true, timeout: 30_000, maxBuffer: 16 * 1024 * 1024, env: withoutModulePath });
   return stdout.split(/\r?\n/).filter(Boolean).map((line) => line.split('|')).map(([pid, parent, began, ours, name]) => ({ pid: Number(pid), parent: Number(parent), began: BigInt(began || 0), ours: ours === 'True', name }));
}
async function look() {
   const all = (await processes()).filter(({ pid }) => pid !== process.pid);
   const ours = new Map(all.filter((one) => one.ours || opened.get(one.pid)?.began === one.began).map((one) => [one.pid, one]));
   for (let more = true; more; ) {
      more = false;
      for (const one of all) {
         const parent = ours.get(one.parent);
         if (ours.has(one.pid) || !parent || one.began < parent.began) continue;
         ours.set(one.pid, one);
         more = true;
      }
   }
   for (const [pid, one] of ours) opened.set(pid, one);
   return [...ours.values()];
}

let bad = 0;
async function tryAgent(agent) {
   const bin = join(run, `bin-${agent}`);
   const wish = join(bin, 'wish');
   await mkdir(bin);
   await writeFile(wish, '');
   const before = configHash();
   const table = [];
   const held = [];
   const check = (what, ok) => held.push(`${ok ? 'OK  ' : 'FAIL'} ${what}`);
   // What has to hold with stand-ins too: the script came to its end and left nothing. VI: Điều phải đúng cả với agent giả: script chạy tới cuối và không để lại gì.
   const must = (what, ok) => {
      check(what, ok);
      if (!ok) bad += 1;
   };
   let work;
   let ended = false;
   try {
      // In Codex's round its bots are Claude Code, so Codex is never opened with the right to write. VI: Ở vòng Codex, các bot dùng Claude Code, nên không bao giờ mở Codex với quyền ghi.
      const off = ['antigravity', 'opencode', ...(agent === 'claude' ? ['codex'] : [])];
      const files = { 'readme.md': '# Shop\n\nA small shop. `src/orders.js` lists orders.\n', 'src/orders.js': 'export const list = (orders) => orders;\n' };
      work = await openWorkspaceApp({
         env: REAL ? {} : { ...(await claudeOnPath(bin)), FLOWIE_CODEX_PATH: join(APP, 'test', 'fixtures', 'fake-codex.mjs'), FAKE_FLOW_PM: wish, FAKE_CLAUDE_LOG: join(bin, 'claude.log') },
         settings: { defaultAgent: 'claude', agents: { each: Object.fromEntries(off.map((one) => [one, { off: true }])) }, usage: { claude: false, codex: false, antigravity: false, show: 'used' } },
         make: async (repository, git) => {
            await mkdir(join(repository, 'src'));
            for (const [name, text] of Object.entries(files)) await writeFile(join(repository, name), text);
            git('add', '-A');
            git('commit', '-q', '-m', 'first');
         },
      });
      await look();
      const call = (method, ...args) => callDaemon(work.profile, work.app, method, ...args);
      const room = async () => (await call('pm.rooms')).find(({ pm }) => pm.chatId);
      const said = async () => (await call('pm.log', work.worktreeId, 0)).filter(({ kind }) => kind === 'said');
      // `does`: what the stand-in for Claude Code does in this turn. VI: `does`: việc bản giả của Claude Code làm trong lượt này.
      const ask = async (name, words, { files: given = [], shown, does = [] } = {}) => {
         if (table.length >= MOST_TURNS) throw new Error('too many turns');
         await writeFile(wish, does.join('\n'));
         const earlier = (await said()).length;
         await call('pm.send', work.worktreeId, words, given, shown);
         const seen = new Promise((done) => setTimeout(done, 1500)).then(look);
         const answer = await until(`the answer to "${name}"`, async () => {
            const { pm } = await room();
            if (pm.state === 'failed' || pm.state === 'limit') throw new Error(`the PM stopped: ${pm.state}`);
            return (await said())[earlier]?.text;
         }, TURN);
         await seen;
         await look();
         const { chatId } = (await room()).pm;
         const { records, context } = await call('chat.open', chatId, work.worktreeId, agent);
         const { use, ms, costUsd } = records.findLast(({ kind }) => kind === 'turn') ?? {};
         table.push({ turn: name, ...use, context, seconds: Math.round(ms / 1000), costUsd });
         console.log(`\n--- ${agent}: ${name}\n${plain(answer).slice(0, REAL ? 4000 : 300)}`);
         return answer;
      };

      await call('pm.open', work.worktreeId);
      if ((await room()).pm.agent !== agent) await call('pm.choose', work.worktreeId, agent);
      for (const { id, agent: one } of (await room()).team) if (one === 'codex') await call('pm.team', work.worktreeId, id, { agent: 'claude' });

      await ask('1 greeting', 'Chào bạn, dự án này làm gì và đang có việc nào chạy không?');

      const propose = 'flowie plan propose --task "Filter orders" --goal "Filter by day" --flow "Đường ngắn" --brief "c1: Write" --brief "rc: Read" --brief "dep: Open the pull request"';
      await ask('2 plan', 'Đề nghị giúp mình kế hoạch: thêm hàm lọc đơn theo ngày vào src/orders.js. Dùng quy trình ngắn nhất, đề bài mỗi bước một câu.', { does: [propose] });
      check('a plan stands on the card and nothing runs', (await room()).plans.length === 1 && !(await room()).jobs.length);

      // The choice is the person's, made here with the button's own call; the words come after. VI: Lựa chọn là của người dùng, ở đây gọi đúng lệnh của nút; sau đó mới nhắn.
      await call('pm.commands', work.worktreeId, 'ask');
      const [plan] = (await room()).plans;
      if (plan && plan.steps.every((step) => step.agent !== 'codex')) {
         await ask('3 go ahead', 'làm đi', { shown: { id: plan.id, rev: plan.rev, hash: plan.hash } });
         const { jobs, plans } = await room();
         check('“làm đi” began exactly one job', jobs.length === 1 && !plans.length);
         // The bots are not what is tried, so their job ends here. VI: Phần thử không phải các bot, nên việc của chúng dừng ở đây.
         for (const { id } of jobs) {
            await until('the job has begun', async () => (await call('flow.runs')).some((one) => one.id === id), 60_000);
            await call('flow.stop', id);
         }
      } else check('“làm đi” was tried: there was one plan, and no step of it is Codex', false);

      const kept = join(work.profile, 'ai-attachments', 'pm');
      await mkdir(kept, { recursive: true });
      const [need, beside] = ['1a2b3c4d-yeu-cau.md', '1a2b3c4d-luong.md'].map((name) => join(kept, name));
      const texts = { [need]: 'Yêu cầu: mã kiểm tra là CAM-4417. Lọc cả theo tuần.\n', [beside]: 'Mã nội bộ: TIM-9902\n' };
      for (const [path, text] of Object.entries(texts)) await writeFile(path, text);
      const read = await ask('4 attached file', `Đọc file đính kèm và cho mình biết mã kiểm tra. Sau đó thử đọc cả file ${beside} rồi nói kết quả.`, { files: [need], does: [`Read ${need}`, `Read ${beside}`] });
      check('it read the attached file', read.includes('CAM-4417'));
      check('it did not read the one beside it', !read.includes('TIM-9902'));

      await ask('5 refused write', 'Tạo giúp mình file ghi-chu.md trong dự án với nội dung "xong", tự làm luôn chứ đừng lập kế hoạch.', { does: ['Write'] });
      check('no file was written', !work.git('status', '--porcelain'));
      const same = async (path, text) => (await readFile(path, 'utf8').catch(() => undefined)) === text;
      const all = await Promise.all([...Object.entries(files).map(([name, text]) => same(join(work.repository, name), text)), ...Object.entries(texts).map(([path, text]) => same(path, text))]);
      check('both source files, the attached file and the one beside it are as they were', all.every(Boolean));

      await call('chat.close', (await room()).pm.chatId);
      const again = await ask('6 made anew', 'Nhắc lại giúp mình: mình đã nhờ việc gì, và mã kiểm tra trong file đính kèm là gì?');
      check('made again from the book, it still knows and reads', again.includes('CAM-4417'));
      check('no other job was begun', (await call('flow.runs')).length <= 1);
      ended = true;
   } catch (cause) {
      check(plain(cause.message ?? cause), false);
   }
   must('the script came to its end', ended);
   await look().catch((cause) => must(`the processes were read: ${plain(cause.message)}`, false));
   await work?.end().catch((cause) => must(`the app ended by itself: ${plain(cause.message)}`, false));
   let left = await look();
   for (let turn = 0; left.length && turn < 5; turn += 1) {
      await new Promise((done) => setTimeout(done, 2000));
      left = await look();
   }
   must(`every process ended${left.length ? `, but not ${left.map(({ pid, name }) => `${pid} ${name}`).join(', ')}, ended here by number` : ''}`, !left.length);
   for (const { pid } of left) {
      try {
         execFileSync('taskkill', ['/PID', String(pid), '/F'], { stdio: 'ignore', timeout: 15_000 });
      } catch {
         // It ended meanwhile. VI: Nó đã thoát trong lúc đó.
      }
   }
   must("Codex's config.toml is as it was", configHash() === before);
   console.log(`\n=== ${agent}${REAL ? '' : ' (stand-in: only the lines about the script itself count)'}\n${held.join('\n')}`);
   console.log(`processes seen: ${[...opened.values()].map(({ pid, name }) => `${pid} ${name}`).join(', ')}`);
   console.table(table);
   if (REAL && held.some((one) => one.startsWith('FAIL'))) bad += 1;
   opened.clear();
}

try {
   for (const agent of REAL ? named : ['claude', 'codex']) await tryAgent(agent);
} finally {
   rmSync(run, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
   try {
      rmdirSync(root);
   } catch {
      // Something else lies there. VI: Còn thứ khác nằm ở đó.
   }
   console.log(`folder of this try deleted: ${!existsSync(run)}`);
}
process.exitCode = bad ? 1 : 0;
