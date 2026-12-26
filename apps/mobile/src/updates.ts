// Whether a newer Flowie AI was released, after Orca's app update check: the app's version tags on GitHub, the
// newest release above this one that carries an APK. It is only told; `installUpdate` in store.ts downloads it when the
// person asks. Free of React Native so scripts/check-updates.mjs can test it in Node.
// VI: Có bản Flowie AI mới hơn hay không, theo cách kiểm tra cập nhật của Orca: các tag phiên bản của app trên GitHub, bản
// VI: phát hành mới nhất cao hơn bản này và có kèm APK. App chỉ báo; `installUpdate` trong store.ts tải về khi người dùng
// VI: yêu cầu. Không phụ thuộc React Native để scripts/check-updates.mjs kiểm thử được bằng Node.
// `sha256` is what GitHub says the APK hashes to, in lower-case hex; a release without it is downloaded in the browser.
// VI: `sha256` là mã băm của APK do GitHub công bố, dạng hex chữ thường; bản phát hành không có mã này thì tải bằng trình duyệt.
export type Update = { version: string; url: string; sha256?: string; notes: string; vi?: string };
// What the last check said; `dismissed` is the version whose card the person closed.
// VI: Kết quả lần kiểm tra gần nhất; `dismissed` là phiên bản mà người dùng đã đóng thẻ báo.
export type UpdateCheck = { checkedAt: number; failed?: boolean; found?: Update; dismissed?: string };

const REPO = 'hoangtu0812/Flowie';
const PREFIX = 'mobile-v';
const HOUR = 3_600_000;

export function isNewer(version: string, than: string) {
   if (!/^\d+\.\d+\.\d+$/.test(version)) return false;
   const [a, b] = [version, than].map((one) => one.split('.').map(Number));
   const at = a.findIndex((part, index) => part !== b[index]);
   return at >= 0 && a[at] > b[at];
}

// Once a day, an hour after one that failed; a clock set back does not stop it.
// VI: Mỗi ngày một lần, sau lần lỗi thì một giờ; đồng hồ bị chỉnh lùi cũng không làm nó ngừng.
export const isDue = ({ checkedAt, failed }: UpdateCheck, now = Date.now()) =>
   checkedAt > now || now - checkedAt >= (failed ? HOUR : 24 * HOUR);

type Release = { draft?: boolean; body?: string; assets?: { name: string; browser_download_url: string; digest?: string | null }[] };

// `get` reads a path of the repository's API: undefined for 404, and it throws on anything else that fails.
// VI: `get` đọc một đường dẫn trong API của repository: undefined khi 404, và ném lỗi khi hỏng vì lý do khác.
export async function findUpdate(installed: string, get: (path: string) => Promise<unknown>): Promise<Update | undefined> {
   const tags = ((await get(`git/matching-refs/tags/${PREFIX}`)) ?? []) as { ref: string }[];
   const newer = tags
      .map(({ ref }) => ref.slice(`refs/tags/${PREFIX}`.length))
      .filter((version) => isNewer(version, installed))
      .sort((a, b) => (isNewer(a, b) ? -1 : 1));
   // A tag can come before its release or its APK, so the next newest is tried. VI: Tag có thể có trước bản phát hành hoặc APK, nên thử bản mới kế tiếp.
   for (const version of newer.slice(0, 3)) {
      const release = (await get(`releases/tags/${PREFIX}${version}`)) as Release | undefined;
      const asset = release?.assets?.find(({ name }) => /\.apk$/i.test(name));
      const url = asset?.browser_download_url;
      if (release && !release.draft && url?.startsWith(`https://github.com/${REPO}/releases/download/`)) {
         // The notes come in Vietnamese, a rule, then English; the phone keeps both, for the language chosen in
         // Settings, each short enough for its secure store.
         // VI: Ghi chú gồm phần tiếng Việt, một đường kẻ, rồi tiếng Anh; điện thoại giữ cả hai, để dùng theo ngôn ngữ
         // VI: chọn trong Cài đặt, mỗi phần đủ ngắn cho kho lưu bảo mật.
         const parts = (release.body ?? '').split(/^---\s*$/m).map((part) => part.trim().slice(0, 900));
         const sha256 = /^sha256:([0-9a-f]{64})$/.exec(asset?.digest ?? '')?.[1];
         return { version, url, ...(sha256 ? { sha256 } : {}), notes: parts.at(-1) ?? '', ...(parts.length > 1 ? { vi: parts[0] } : {}) };
      }
   }
}

export async function github(path: string): Promise<unknown> {
   const stop = new AbortController();
   const timer = setTimeout(() => stop.abort(), 8000);
   try {
      const answer = await fetch(`https://api.github.com/repos/${REPO}/${path}`, {
         headers: { Accept: 'application/vnd.github+json' },
         signal: stop.signal,
      });
      if (answer.status === 404) return undefined;
      if (!answer.ok) throw new Error(`GitHub answered ${answer.status}.`);
      return await answer.json();
   } finally {
      clearTimeout(timer);
   }
}
