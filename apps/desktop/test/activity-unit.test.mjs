// How a turn's records fold, without the app (DTD-1697): runs of two or more tool steps, runs of two or
// more updates, and the words for them.
// VI: Bản ghi của một lượt được gộp ra sao, không cần app (DTD-1697): chuỗi từ hai bước tool trở lên, chuỗi từ hai cập nhật
// VI: trở lên, và chữ mô tả chúng.
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { after, before, test } from 'node:test';
import { build } from 'esbuild';

let folder;
let activity;
before(async () => {
   folder = await mkdtemp(join(tmpdir(), 'flowie-activity-unit-'));
   const file = join(folder, 'activity.mjs');
   await build({ entryPoints: ['src/ai-ui/chat/activity.ts'], bundle: true, format: 'esm', outfile: file, logLevel: 'silent' });
   activity = await import(pathToFileURL(file).href);
});
after(() => rm(folder, { recursive: true, force: true }));

const tool = (id, name, done = true, isError = false) => ({ kind: 'tool', id, name, input: { command: id }, done, isError });

test('steps fold when two or more tools run in a row; a lone tool and text stay as they are', () => {
   const records = [
      { kind: 'text', id: 't1', text: 'Looking.' },
      tool('a', 'PowerShell'),
      { kind: 'thinking', id: 'h', text: 'hm', done: true },
      tool('b', 'Bash', true, true),
      tool('c', 'Read'),
      { kind: 'text', id: 't2', text: 'Next.' },
      tool('d', 'Bash'),
      // A started worker keeps its own card. VI: Worker vừa mở giữ thẻ riêng.
      { kind: 'orchestration', id: 'o0', event: 'started', worker: 'w', agent: 'claude', text: '', at: 1 },
      { kind: 'orchestration', id: 'o1', event: 'update', worker: 'w', agent: 'claude', text: '', at: 2 },
      { kind: 'bot', id: 'o2', event: 'answer', text: 'Yes', at: 3 },
   ];
   assert.deepEqual(
      activity.groupWork(records).map((item) => (item.kind === 'one' ? item.record.id : `${item.kind}:${item.records.map(({ id }) => id).join('')}`)),
      ['t1', 'steps:ahbc', 't2', 'd', 'o0', 'updates:o1o2']
   );
   assert.deepEqual(activity.stepsSummary([tool('a', 'PowerShell'), tool('b', 'Bash', true, true), tool('c', 'Read')]), {
      label: 'Ran 2 commands, used 1 tool',
      failed: 1,
      running: undefined,
   });
   const live = activity.stepsSummary([tool('a', 'Bash'), tool('b', 'Bash', false)]);
   assert.equal(live.label, 'Running 2 commands');
   assert.equal(live.running.id, 'b');
});

test('the step running now and the chat’s name', () => {
   const records = [
      { kind: 'orchestration', id: 'o', event: 'task', worker: 'w', agent: 'claude', text: 'Build the API part', at: 1 },
      tool('a', 'Bash'),
      tool('b', 'Bash', false),
   ];
   assert.equal(activity.runningStep(records).id, 'b');
   assert.equal(activity.runningStep([...records, { kind: 'turn', id: 'e', ms: 1, isError: false, at: 2 }]), undefined);
   assert.equal(activity.firstAsk(records), 'Build the API part');
   assert.equal(activity.took(65_000), '1m 5s');
});
