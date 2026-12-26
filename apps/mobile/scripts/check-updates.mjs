// Checks src/updates.ts with Node's TypeScript stripping (Node 22.18+): which release is offered and when to look.
// VI: Kiểm tra src/updates.ts bằng chế độ bỏ kiểu TypeScript của Node (Node 22.18+): bản nào được báo và khi nào cần xem.
import assert from 'node:assert/strict';
import { findUpdate, isDue, isNewer } from '../src/updates.ts';

assert.ok(isNewer('0.10.0', '0.9.9'));
assert.ok(isNewer('1.0.0', '0.99.99'));
assert.ok(!isNewer('0.7.1', '0.7.1'));
assert.ok(!isNewer('0.6.9', '0.7.0'));
assert.ok(!isNewer('0.8.0-beta', '0.7.0'));

const apk = (version, host = 'https://github.com/hoangtu0812/Flowie/releases/download/') => ({
   assets: [{ name: `Flowie-AI-${version}.apk`, browser_download_url: `${host}mobile-v${version}/Flowie-AI-${version}.apk` }],
   body: 'notes',
});
const from = (releases, asked = []) => async (path) => {
   asked.push(path);
   return path.startsWith('git/') ? Object.keys(releases).map((version) => ({ ref: 'refs/tags/mobile-v' + version })) : releases[path.slice('releases/tags/mobile-v'.length)];
};
const version = async (releases, installed = '0.7.1') => (await findUpdate(installed, from(releases)))?.version;

assert.equal(await version({ '0.7.0': apk('0.7.0'), '0.7.1': apk('0.7.1') }), undefined);
assert.equal(await version({ '0.9.0': apk('0.9.0'), '0.10.0': apk('0.10.0'), '0.8.0': apk('0.8.0') }), '0.10.0');
// No release yet, a draft, no APK or an APK elsewhere: the next newest. VI: Chưa có bản phát hành, bản nháp, không có APK hoặc APK ở nơi khác: lấy bản mới kế tiếp.
assert.equal(await version({ '0.8.0': apk('0.8.0'), '0.9.0': undefined }), '0.8.0');
assert.equal(await version({ '0.8.0': apk('0.8.0'), '0.9.0': { ...apk('0.9.0'), draft: true } }), '0.8.0');
assert.equal(await version({ '0.8.0': apk('0.8.0'), '0.9.0': { assets: [] } }), '0.8.0');
assert.equal(await version({ '0.9.0': apk('0.9.0', 'https://example.com/') }), undefined);
// The hash GitHub gives goes along; anything else in its place is left out. VI: Mã băm GitHub cho được mang theo; giá trị lạ thì bị bỏ.
const hashed = async (digest) => {
   const release = apk('0.9.0');
   return (await findUpdate('0.7.1', from({ '0.9.0': { ...release, assets: [{ ...release.assets[0], digest }] } }))).sha256;
};
assert.equal(await hashed(`sha256:${'0a'.repeat(32)}`), '0a'.repeat(32));
for (const digest of [undefined, null, 'sha256:12', `sha512:${'0a'.repeat(64)}`]) assert.equal(await hashed(digest), undefined);
const asked = [];
await findUpdate('0.7.1', from({ '0.7.1': apk('0.7.1') }, asked));
assert.deepEqual(asked, ['git/matching-refs/tags/mobile-v']);
await assert.rejects(findUpdate('0.7.1', async () => Promise.reject(new Error('offline'))));

const hour = 3_600_000;
const now = 100 * hour;
assert.ok(isDue({ checkedAt: 0 }, now));
assert.ok(!isDue({ checkedAt: now - 23 * hour }, now));
assert.ok(isDue({ checkedAt: now - 24 * hour }, now));
assert.ok(isDue({ checkedAt: now - hour, failed: true }, now));
assert.ok(isDue({ checkedAt: now + hour }, now));
console.log('ok: updates');
