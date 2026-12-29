// Checks the page of credits and licences: it names every package the app asks for, each entry has its text or a link, and no word is lost
// when a text is laid out for a narrow screen.
// VI: Kiểm tra trang ghi công và giấy phép: có tên mọi gói mà app khai báo, mục nào cũng có văn bản hoặc đường dẫn, và không mất chữ nào khi
// VI: văn bản được xếp lại cho màn hẹp.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { NOTICES } from '../src/notices.generated.ts';
import { paragraphs } from '../src/notice-text.ts';

const read = (path) => JSON.parse(readFileSync(new URL(`../${path}`, import.meta.url), 'utf8'));
const { npm } = read('notices.json');
const again = 'after a release build, run: node scripts/notices.mjs';
assert.deepEqual(Object.keys(read('package.json').dependencies).filter((name) => !npm.includes(name)), [], `Packages with no licence in the app; ${again}`);
assert.deepEqual(npm.filter((path) => !existsSync(new URL(`../node_modules/${path}/package.json`, import.meta.url))), [], `Packages the app no longer has; ${again}`);

const named = (part) => NOTICES.filter((one) => one.part === part).flatMap(({ names }) => names.map(([name]) => name));
assert.deepEqual([named('design'), named('letters'), named('icons')], [['Orca', 'Tern'], ['Geist', 'Ioskeley Mono Term'], ['Lucide', 'Lobe Icons', 'Simple Icons']]);
for (const name of ['react-native', 'mermaid', 'katex', '@xterm/xterm', '@noble/ciphers', 'expo-splash-screen']) assert.ok(named('app').includes(name), name);
assert.deepEqual(NOTICES.filter(({ text, link }) => text.length < 100 && !/^https:/.test(link ?? '')).map(({ names }) => names[0][0]), [], 'Entries with no licence');
assert.match(NOTICES.find(({ names }) => names[0][0] === 'Tern').text, /^MIT License\n\nCopyright \(c\) 2026 Stencil Labs, Inc\.\n\nPermission/);

const words = (text) => text.replace(/\s+/g, ' ').trim();
for (const { names, text } of NOTICES) assert.equal(words(paragraphs(text).map((one) => one.text).join(' ')), words(text), names[0][0]);
assert.deepEqual(paragraphs('MIT License\n\nCopyright (c) A\nCopyright (c) B\n\nPermission is hereby granted, free of charge, to any person who\nhas it.\n-----------\n * One thing that is long enough to go over the end of its line\n   and on\n * Two'), [
   { text: 'MIT License' },
   { text: 'Copyright (c) A\nCopyright (c) B' },
   { text: 'Permission is hereby granted, free of charge, to any person who has it.' },
   { text: '-----------', rule: true },
   { text: '* One thing that is long enough to go over the end of its line and on\n* Two' },
]);
console.log('ok: notices');
