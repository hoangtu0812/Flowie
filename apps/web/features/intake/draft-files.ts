import { fileSize } from '../service-desk/ticket-files';
import { attachmentIdFromUrl } from '../../lib/attachment-url';
import { attachmentPreviewUrl, isEmbeddableImage } from '../../lib/attachments';
import { withBasePath } from '../../lib/base-path';
import { imageReferences } from '../../lib/markdown-images';
import { authenticatedFetch } from '../../lib/workspaces';

export type IntakeFile = { id: string; filename: string; mimeType: string; size: number };
/**
 * A file of the form. `url` shows a picture in the text; `stored` marks one the server already has,
 * which is named again instead of sent again.
 * VI: Một tệp trong form. `url` để hiện ảnh trong chữ; `stored` đánh dấu tệp server đã có, khi lưu chỉ
 * VI: nêu lại chứ không gửi lại.
 */
export type StagedFile = { key: string; file: File; url?: string; stored?: IntakeFile };
/** What the form opens with when it changes something stored. VI: Nội dung ban đầu khi form sửa một bài đã lưu. */
export type StoredDraft = { content: string; pictures: StagedFile[]; attached: StagedFile[] };

const MB = 1024 * 1024;
const MAX_FILE = 10 * MB;
const MAX_TOTAL = 45 * MB;
export const MAX_FILES = 20;
export const MAX_TEXT = 20_000;
export const MAX_INTRO = 300_000;
const DOCUMENTS = /\.(pdf|docx|xlsx|txt)$/i;
export const ACCEPT = 'image/png,image/jpeg,image/gif,image/webp,image/avif,.pdf,.docx,.xlsx,.txt';

export const isAccepted = (file: File) => isEmbeddableImage(file.type) || DOCUMENTS.test(file.name);

/** Shown where a copied picture came without its bytes. VI: Hiện ở chỗ ảnh được chép nhưng không có dữ liệu ảnh. */
export const NOT_PASTED = { url: withBasePath('/images/image-not-pasted.svg'), name: 'Ảnh' };

/** A file name safe inside `![...]`. VI: Tên tệp an toàn khi nằm trong `![...]`. */
export const altText = (name: string) => name.replace(/[[\]\\\n]/g, ' ').trim() || 'image';

/**
 * Cuts the picture bytes out of a `data:` URL; anything else is not a picture we can read.
 * VI: Lấy byte ảnh từ URL `data:`; những thứ khác không phải ảnh đọc được.
 */
function embeddedPicture(src: string, position: number): File | undefined {
   const found = /^data:(image\/[a-z+]+);base64,([\s\S]+)$/i.exec(src);
   if (!found || !isEmbeddableImage(found[1].toLowerCase())) return undefined;
   try {
      const bytes = Uint8Array.from(atob(found[2].replace(/\s/g, '')), (char) =>
         char.charCodeAt(0)
      );
      const type = found[1].toLowerCase();
      return new File([bytes], `image-${position}.${type.slice(6)}`, { type });
   } catch {
      return undefined;
   }
}

const image = (url: string, name: string) => {
   const element = document.createElement('img');
   element.src = url;
   element.alt = name;
   return element.outerHTML;
};

/**
 * Turns a paste into HTML that keeps its text and its pictures. A picture the browser was not given
 * (Word names a file on the sender's disk, a web page an address elsewhere) leaves a frame in its
 * place, so nothing goes missing unseen. Undefined means the paste holds no picture or file.
 * Word and Excel also attach a drawing of the copied text itself; that one is dropped.
 * VI: Biến một lần dán thành HTML giữ cả chữ và ảnh. Ảnh mà trình duyệt không được đưa dữ liệu (Word
 * VI: chỉ đường dẫn trên máy người gửi, trang web chỉ địa chỉ ở nơi khác) để lại một khung đúng chỗ,
 * VI: nên không có gì mất mà không thấy. Undefined nghĩa là lần dán không có ảnh hay tệp. Word và
 * VI: Excel còn đính kèm hình vẽ của chính đoạn chữ được chép; hình đó bị bỏ.
 */
export function pastedContent(
   data: DataTransfer,
   stage: (files: File[]) => { url: string; name: string }[]
): string | undefined {
   const files = Array.from(data.files);
   const pictures = files.filter((file) => isEmbeddableImage(file.type));
   const others = files.filter((file) => !isEmbeddableImage(file.type));
   if (others.length) stage(others);
   const html = data.getData('text/html');
   const text = data.getData('text/plain').trim();
   const page = new DOMParser().parseFromString(html, 'text/html');
   const copied = Array.from(page.images).filter((item) => {
      const tracker = item.getAttribute('width') === '1' || item.getAttribute('height') === '1';
      if (tracker) item.remove();
      return !tracker;
   });
   if (!files.length && !copied.length) return undefined;
   if (!copied.length) {
      const fromOffice = /urn:schemas-microsoft-com:office/.test(html);
      const staged = text && fromOffice ? [] : stage(pictures);
      if (text && !staged.length) return undefined;
      const paragraph = document.createElement('p');
      paragraph.innerText = text;
      const words = html ? page.body.innerHTML : text ? paragraph.outerHTML : '';
      return words + staged.map((item) => `<p>${image(item.url, item.name)}</p>`).join('');
   }
   copied.forEach((item, position) => {
      const file =
         embeddedPicture(item.getAttribute('src') ?? '', position + 1) ??
         (pictures.length === copied.length ? pictures[position] : undefined);
      const [staged] = file ? stage([file]) : [];
      const shown = staged ?? NOT_PASTED;
      item.outerHTML = image(shown.url, shown.name);
   });
   return page.body.innerHTML;
}

/**
 * A draft read back after a reload has its text but not its pictures: each one becomes the frame.
 * VI: Bản nháp đọc lại sau khi tải trang có chữ nhưng không có ảnh: mỗi ảnh thành khung báo.
 */
export const restoredText = (content: string) =>
   content.replace(/(!\[[^\]]*\]\()blob:[^)\s]+(\))/g, `$1${NOT_PASTED.url}$2`);

/**
 * Opens a stored text for editing. Its pictures are private, so each is read once and shown from
 * memory; `draftToSend` turns them back into the addresses they had. One that cannot be read becomes
 * the frame, so the rest of the text can still be changed.
 * VI: Mở một bài đã lưu để sửa. Ảnh của bài là riêng tư nên mỗi ảnh được đọc một lần và hiện từ bộ
 * VI: nhớ; `draftToSend` đổi chúng về đúng địa chỉ cũ. Ảnh không đọc được thành khung báo, để phần
 * VI: còn lại vẫn sửa được.
 */
export async function storedDraft(
   content: string,
   files: IntakeFile[],
   load = async (id: string) => {
      const response = await authenticatedFetch(attachmentPreviewUrl(id));
      return response.ok ? response.blob() : undefined;
   }
): Promise<StoredDraft> {
   const byId = new Map(files.map((item) => [item.id, item]));
   const shown = imageReferences(content).flatMap((reference) => {
      const stored = byId.get(attachmentIdFromUrl(reference.src) ?? '');
      return stored ? [{ reference, stored }] : [];
   });
   const pictures = new Map<string, StagedFile>();
   await Promise.all(
      [...new Set(shown.map((item) => item.stored))].map(async (stored) => {
         const body = await load(stored.id);
         if (!body) return;
         const file = new File([body], stored.filename, { type: stored.mimeType });
         pictures.set(stored.id, {
            key: stored.id,
            file,
            url: URL.createObjectURL(file),
            stored,
         });
      })
   );
   let text = content;
   for (const { reference, stored } of [...shown].reverse()) {
      const { url } = pictures.get(stored.id) ?? NOT_PASTED;
      text = `${text.slice(0, reference.start)}![${reference.alt}](${url})${text.slice(reference.end)}`;
   }
   return {
      content: text,
      pictures: [...pictures.values()],
      attached: files
         .filter((item) => !shown.some(({ stored }) => stored === item))
         .map((stored) => ({ key: stored.id, file: new File([], stored.filename), stored })),
   };
}

/**
 * Writes plain text as Markdown that reads the same: line breaks and leading spaces stay, and no
 * character turns into formatting.
 * VI: Viết chữ thường thành Markdown đọc vẫn y như cũ: giữ chỗ xuống dòng và khoảng trắng đầu dòng,
 * VI: không ký tự nào biến thành định dạng.
 */
export function plainToMarkdown(text: string): string {
   const lines = text.replace(/\r\n?/g, '\n').split('\n');
   return lines
      .map((line, index) => {
         if (!line.trim()) return '';
         const escaped = line
            .trimEnd()
            .replace(/[\\`*[\]<>~$|]|(?<![\p{L}\p{N}])_|_(?![\p{L}\p{N}])|&(?=#?\w+;)/gu, '\\$&')
            .replace(/^(\s*)([#+=-])/, '$1\\$2')
            .replace(/^(\s*\d+)([.)])/, '$1\\$2')
            .replace(/^\s+/, (spaces) => '\u00a0'.repeat(spaces.length));
         return lines[index + 1]?.trim() ? `${escaped}  ` : escaped;
      })
      .join('\n');
}

/**
 * What a draft sends: the text naming each picture by its key, and only the files it still uses;
 * `kept` are the stored ones among them. `missing` counts pictures with no file behind them, which must stop the send.
 * VI: Những gì bản nháp gửi đi: chữ gọi mỗi ảnh bằng khoá, và chỉ các tệp còn dùng; `kept`
 * VI: là các tệp đã lưu trong số đó. `missing` đếm ảnh không có tệp, trường hợp này phải chặn việc gửi.
 */
export function draftToSend(content: string, pictures: StagedFile[], attached: StagedFile[]) {
   const byUrl = new Map(pictures.map((item) => [item.url, item]));
   const used = new Map<string, StagedFile>();
   let missing = 0;
   let text = content;
   for (const reference of imageReferences(content).reverse()) {
      const staged = byUrl.get(reference.src);
      if (!staged) {
         missing += 1;
         continue;
      }
      used.set(staged.key, staged);
      const address = staged.stored
         ? `/api/v1/attachments/${staged.stored.id}/preview`
         : `upload:${staged.key}`;
      text = `${text.slice(0, reference.start)}![${reference.alt}](${address})${text.slice(reference.end)}`;
   }
   const files = [...[...used.values()].reverse(), ...attached];
   return {
      text: text.trim(),
      files: files.filter((item) => !item.stored),
      kept: files.flatMap((item) => item.stored?.id ?? []),
      missing,
   };
}

/** Why these files cannot go, as a message key with its values. VI: Lý do các tệp này không gửi được, là khoá thông báo kèm giá trị. */
export function sizeProblem(files: StagedFile[]) {
   if (files.length > MAX_FILES) return { key: 'A post may hold at most 20 files.' as const };
   const big = files.find((item) => item.file.size > MAX_FILE);
   if (big)
      return {
         key: '{file} is {size}. The limit is 10 MB for each file.' as const,
         values: { file: big.file.name, size: fileSize(big.file.size) },
      };
   if (files.reduce((total, item) => total + item.file.size, 0) > MAX_TOTAL)
      return { key: 'A post may hold at most 45 MB of files.' as const };
   return undefined;
}

/**
 * Brings a picture under 5 MB, the most an AI agent can read, by redrawing it smaller. A GIF would
 * lose its motion, so it stays, as does a picture the browser cannot draw.
 * VI: Đưa ảnh xuống dưới 5 MB, mức tối đa agent AI đọc được, bằng cách vẽ lại nhỏ hơn. GIF sẽ mất
 * VI: chuyển động nên giữ nguyên, ảnh mà trình duyệt không vẽ được cũng vậy.
 */
export async function shrinkPicture(file: File): Promise<File> {
   if (file.size <= 5 * MB || !file.type.startsWith('image/') || file.type === 'image/gif')
      return file;
   try {
      const picture = await createImageBitmap(file);
      const canvas = document.createElement('canvas');
      for (let scale = 1; scale > 0.1; scale *= 0.75) {
         canvas.width = Math.max(1, Math.round(picture.width * scale));
         canvas.height = Math.max(1, Math.round(picture.height * scale));
         const pen = canvas.getContext('2d');
         if (!pen) return file;
         pen.fillStyle = 'white';
         pen.fillRect(0, 0, canvas.width, canvas.height);
         pen.drawImage(picture, 0, 0, canvas.width, canvas.height);
         const drawn = await new Promise<Blob | null>((done) =>
            canvas.toBlob(done, 'image/jpeg', 0.88)
         );
         if (drawn && drawn.size <= 5 * MB)
            return new File([drawn], file.name, { type: 'image/jpeg' });
      }
   } catch {
      // The server still checks the size. VI: Server vẫn kiểm tra dung lượng.
   }
   return file;
}
