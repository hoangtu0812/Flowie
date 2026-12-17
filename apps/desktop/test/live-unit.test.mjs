// The page of a view is used only while it exists: a title bar or window listener that fires while the app quits
// must not read a closed page (DTD-1747).
// VI: Trang của một view chỉ được dùng khi còn tồn tại: listener của thanh tiêu đề hay cửa sổ chạy lúc app thoát
// VI: không được đọc trang đã đóng (DTD-1747).
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';

const require = createRequire(import.meta.url);
const { liveContents } = require('../dist/live.js');

test('a page that is open is returned as it is', () => {
   const webContents = { isDestroyed: () => false };
   assert.equal(liveContents({ webContents }), webContents);
});

test('a destroyed page, a view without a page and no view at all give nothing', () => {
   assert.equal(liveContents({ webContents: { isDestroyed: () => true } }), undefined);
   assert.equal(liveContents({ webContents: undefined }), undefined);
   assert.equal(liveContents(undefined), undefined);
});
