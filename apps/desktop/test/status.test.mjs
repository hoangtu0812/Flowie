import assert from 'node:assert/strict';
import { test } from 'node:test';
import status from '../dist/status.js';

const { fromTitle, overall, prompt, report } = status;
const after = (...reports) => {
   const records = new Map();
   for (const text of reports) {
      if (text === 'prompt') prompt(records);
      else report(records, text);
   }
   return overall(records);
};

test('the state is the one that needs the person most', () => {
   assert.equal(after(), undefined);
   assert.equal(after('state=idle:app=codex', 'state=working:app=codex'), 'working');
   assert.equal(after('state=idle', 'state=blocked:id=a/b:kind=permission:msg=QQ=='), 'blocked');
   assert.equal(after('state=working', 'state=done:id=a'), 'working');
   assert.equal(after('state=done', 'state=error:id=a'), 'error');
   assert.equal(after(' state = done '), 'done');
   assert.equal(after('state=idle:state=done'), 'done');
});

test('ended and cleared work is forgotten', () => {
   assert.equal(after('state=blocked', 'state=clear'), undefined);
   assert.equal(after('state=idle', 'state=blocked:id=a/b', 'state=clear:id=a'), 'idle');
   assert.equal(after('state=blocked:id=ab', 'state=clear:id=a'), 'blocked');
   assert.equal(after('state=blocked', 'state=working:id=a', 'prompt'), undefined);
   assert.equal(after('state=done', 'prompt'), 'done');
});

test('a title tells when the person is next, but only after some work', () => {
   const titles = (...list) => list.reduce((before, title) => fromTitle(title, before), undefined);
   assert.equal(titles('✳ Claude Code'), undefined);
   assert.equal(titles('✳ Claude Code', '◐ Claude Code', '◑ Task'), 'working');
   assert.equal(titles('◐ Task', '✳ Task', '✳ Other'), 'turn');
   assert.equal(titles('◐ Task', '✳ Task', 'PowerShell'), undefined);
});

test('anything else is ignored', () => {
   for (const text of ['', '?', 'state', 'state=', 'state=busy', 'state=done:id=../x', 'id=a']) {
      assert.equal(after('state=working', text), 'working', text);
   }
   const records = new Map();
   for (let id = 0; id < 1000; id += 1) report(records, `state=done:id=${id}`);
   assert.equal(records.size, 256);
   assert.ok(records.has('999'));
});
