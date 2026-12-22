import { markdownParser } from './description-markdown';

/**
 * Pure helpers for secrets inside an issue description (DTD-1831, DTD-1843). A secret is either a
 * `flowie-secret` fence or, inside a paragraph or table cell, a code span whose text is
 * `flowie-secret id=<id> <body>`. The server hides the same forms, see `issue_secrets/blocks.py`.
 * VI: Hàm thuần cho bí mật trong mô tả issue (DTD-1831, DTD-1843). Bí mật là fence `flowie-secret`
 * VI: hoặc, trong đoạn văn hay ô bảng, là code span có nội dung `flowie-secret id=<id> <thân>`.
 * VI: Server che cùng các dạng này, xem `issue_secrets/blocks.py`.
 */

const INLINE = /^\s?flowie-secret\s+id=([A-Za-z0-9_-]+)(?:\s([\s\S]*))?$/;
const ENCODED = '7C|60|25|20|09|0A|0D|A0';

/**
 * Percent-encodes only what a code span in a table cell cannot carry: pipes, backticks, line
 * breaks and repeated or outer spaces. Everything else stays readable in the stored Markdown.
 * VI: Chỉ mã hóa phần trăm những gì code span trong ô bảng không chứa được: dấu `|`, backtick,
 * VI: xuống dòng, khoảng trắng lặp hoặc ở hai đầu. Phần còn lại vẫn đọc được trong Markdown đã lưu.
 */
function encodeInline(content: string): string {
   return content.replace(
      new RegExp(`%(?=${ENCODED})|[|\`\\t\\n\\r\\u00a0]|^ | (?= )| $`, 'g'),
      (match) => `%${match.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`
   );
}

/** Reads the text of a code span as an inline secret, or null for ordinary code. */
/** VI: Đọc nội dung code span như bí mật inline, hoặc null nếu là code thường. */
export function parseInlineSecret(value: string): { id: string; content: string } | null {
   const match = INLINE.exec(value);
   return (
      match && {
         id: match[1],
         content: (match[2] ?? '').replace(new RegExp(`%(${ENCODED})`, 'g'), (_, hex) =>
            String.fromCharCode(parseInt(hex, 16))
         ),
      }
   );
}

export function renderInlineSecret(id: string, content: string): string {
   return `\`flowie-secret id=${id}${content ? ` ${encodeInline(content)}` : ''}\``;
}

/** Writes the fence, longer than any backtick run in the body so the body cannot close it. */
/** VI: Ghi fence dài hơn mọi dãy backtick trong thân để thân không thể đóng fence. */
export function renderSecretBlock(id: string, content: string): string {
   const longest = Math.max(2, ...Array.from(content.matchAll(/`+/g), ([run]) => run.length));
   const fence = '`'.repeat(longest + 1);
   return `${fence}flowie-secret${id ? ` id=${id}` : ''}\n${content ? `${content}\n` : ''}${fence}`;
}

type MarkdownNode = {
   type: string;
   value?: string;
   lang?: string | null;
   meta?: string | null;
   children?: MarkdownNode[];
   position?: { start: { offset?: number }; end: { offset?: number } };
};

type Secret = { inline: boolean; id: string; content: string; start: number; end: number };

function findSecrets(markdown: string): Secret[] {
   if (!markdown.includes('flowie-secret')) return [];
   const secrets: Secret[] = [];
   const walk = (node: MarkdownNode) => {
      const start = node.position?.start.offset ?? 0;
      const end = node.position?.end.offset ?? 0;
      if (node.type === 'code' && node.lang === 'flowie-secret') {
         const id = /\bid=([A-Za-z0-9_-]+)\b/.exec(node.meta ?? '')?.[1] ?? '';
         secrets.push({ inline: false, id, content: node.value ?? '', start, end });
      } else if (node.type === 'inlineCode') {
         const secret = parseInlineSecret(node.value ?? '');
         if (secret) secrets.push({ inline: true, ...secret, start, end });
      } else node.children?.forEach(walk);
   };
   walk(markdownParser.parse(markdown));
   return secrets;
}

/** Rewrites the body of each secret for which `next` returns text. */
/** VI: Ghi lại thân của mỗi bí mật mà `next` trả về văn bản. */
function replaceBodies(markdown: string, next: (secret: Secret) => string | undefined): string {
   let text = markdown;
   for (const secret of findSecrets(markdown).reverse()) {
      const content = next(secret);
      if (content === undefined) continue;
      // Lines after the first repeat the indent and quote marks of a fence nested in a list or quote.
      // VI: Các dòng sau dòng đầu lặp lại thụt lề và dấu trích dẫn của fence lồng trong danh sách.
      const lead = text.slice(text.lastIndexOf('\n', secret.start - 1) + 1, secret.start);
      const syntax = secret.inline
         ? renderInlineSecret(secret.id, content)
         : renderSecretBlock(secret.id, content).replaceAll(
              '\n',
              `\n${lead.replace(/[^>\s]/g, ' ')}`
           );
      text = text.slice(0, secret.start) + syntax + text.slice(secret.end);
   }
   return text;
}

const secretKey = ({ inline, id }: Secret) => `${inline ? 'inline' : 'block'}:${id}`;

/**
 * Empties the secrets of a draft that are also in `saved`. A secret typed since the last save
 * exists nowhere else, so locking keeps it in the draft, masked, instead of losing it.
 * VI: Xóa thân các bí mật trong bản nháp đã có trong `saved`. Bí mật gõ sau lần lưu gần nhất không
 * VI: nằm ở đâu khác, nên khi khóa vẫn giữ nó trong bản nháp ở dạng che thay vì làm mất.
 */
export function redactSecretBlocks(draft: string, saved = draft): string {
   const known = new Set(findSecrets(saved).map(secretKey));
   return replaceBodies(draft, (secret) => (known.has(secretKey(secret)) ? '' : undefined));
}

/**
 * Fills matching secrets in the open draft with bodies from a fresh server response, so verifying
 * inside the editor reveals secrets without discarding unsaved edits around them.
 * VI: Điền bí mật khớp id trong bản nháp đang mở bằng thân từ response mới của server, để xác minh
 * VI: trong editor hiện bí mật mà không mất các sửa đổi chưa lưu xung quanh.
 */
export function mergeSecretBodies(draft: string, source: string): string {
   const bodies = new Map(findSecrets(source).map((secret) => [secretKey(secret), secret.content]));
   return replaceBodies(draft, (secret) => (secret.id ? bodies.get(secretKey(secret)) : undefined));
}

/**
 * Whether the page should offer to unlock. The server gives every stored secret an id, and this
 * also covers text the server hides more broadly than Markdown requires.
 * VI: Trang có nên cho mở khóa hay không. Server gán id cho mọi bí mật đã lưu, và cách kiểm này bao
 * VI: cả phần chữ mà server che rộng hơn mức Markdown yêu cầu.
 */
export const hasSecrets = (description: string) => /flowie-secret\s+id=/.test(description);

/** Generates a fence-safe id; the server also fills ids for blocks that arrive without one. */
/** VI: Sinh id an toàn cho fence; server cũng tự điền id cho khối gửi lên thiếu id. */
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
