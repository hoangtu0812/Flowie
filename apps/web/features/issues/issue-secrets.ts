/**
 * Pure helpers for `flowie-secret` blocks inside an issue description (DTD-1831). They mirror the
 * server fence rules so the editor can hide bodies before verification, merge freshly revealed
 * bodies into an open draft, and re-hide them when the 30-minute window expires.
 * VI: Hàm thuần cho khối `flowie-secret` trong mô tả issue (DTD-1831). Chúng khớp quy tắc fence
 * VI: của server để editor ẩn thân khối trước khi xác minh, gộp thân vừa mở vào bản nháp đang mở,
 * VI: và ẩn lại khi phiên 30 phút hết hạn.
 */

const SECRET_OPEN = /^( {0,3})(`{3,})flowie-secret(?:[ \t]+id=([A-Za-z0-9_-]+))?[ \t]*$/;
const SECRET_CLOSE = /^( {0,3})(`{3,})[ \t]*$/;

type SecretBlock = { start: number; end: number; id: string; body: string };

function parseSecretBlocks(description: string): SecretBlock[] {
   const lines = description.split('\n');
   const blocks: SecretBlock[] = [];
   let index = 0;
   while (index < lines.length) {
      const opening = SECRET_OPEN.exec(lines[index].replace(/\r$/, ''));
      if (!opening) {
         index += 1;
         continue;
      }
      const fenceLength = opening[2].length;
      let closing = index + 1;
      while (closing < lines.length) {
         const candidate = SECRET_CLOSE.exec(lines[closing].replace(/\r$/, ''));
         if (candidate && candidate[2].length >= fenceLength) break;
         closing += 1;
      }
      if (closing >= lines.length) {
         index += 1;
         continue;
      }
      blocks.push({
         start: index,
         end: closing,
         id: opening[3] ?? '',
         body: lines.slice(index + 1, closing).join('\n'),
      });
      index = closing + 1;
   }
   return blocks;
}

/** Removes every secret body while keeping the fences and stable ids. VI: Bỏ thân bí mật, giữ fence và id ổn định. */
export function redactSecretBlocks(description: string): string {
   const blocks = parseSecretBlocks(description);
   if (!blocks.length) return description;
   const lines = description.split('\n');
   for (const block of blocks.reverse()) lines.splice(block.start + 1, block.end - block.start - 1);
   return lines.join('\n');
}

/**
 * Replaces matching block bodies in the open draft with bodies from a fresh server response, so
 * verifying inside the editor reveals secrets without discarding ordinary unsaved edits around them.
 * VI: Thay thân khối khớp id trong bản nháp đang mở bằng thân từ response mới của server, để xác
 * VI: minh trong editor hiện bí mật mà không mất các sửa đổi thường chưa lưu xung quanh.
 */
export function mergeSecretBodies(draft: string, source: string): string {
   const sourceBodies = new Map(
      parseSecretBlocks(source)
         .filter((block) => block.id)
         .map((block) => [block.id, block.body])
   );
   if (!sourceBodies.size) return draft;
   const blocks = parseSecretBlocks(draft);
   if (!blocks.length) return draft;
   const lines = draft.split('\n');
   for (const block of blocks.reverse()) {
      const body = sourceBodies.get(block.id);
      if (body === undefined) continue;
      lines.splice(block.start + 1, block.end - block.start - 1, ...(body ? body.split('\n') : []));
   }
   return lines.join('\n');
}

/** Generates a fence-safe block id; the server also fills ids for blocks that arrive without one. */
/** VI: Sinh id khối an toàn cho fence; server cũng tự điền id cho khối gửi lên thiếu id. */
export function newSecretBlockId(): string {
   return `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Milliseconds until the account's secret window closes, or null when it is already closed or
 * unset. The issue screen uses this for its auto-lock timer.
 * VI: Số mili giây tới khi phiên mở khóa bí mật đóng lại, hoặc null khi đã đóng/chưa có. Màn hình
 * VI: issue dùng giá trị này cho đồng hồ tự khóa.
 */
export function secretUnlockRemaining(
   unlockedUntil: string | null | undefined,
   now = Date.now()
): number | null {
   if (!unlockedUntil) return null;
   const until = Date.parse(unlockedUntil);
   if (!Number.isFinite(until) || until <= now) return null;
   return until - now;
}
