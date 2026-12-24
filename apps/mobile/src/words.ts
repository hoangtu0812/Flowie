// The app's words in the language chosen in Settings: English, which is written in the code, or Vietnamese, looked up in
// vi.ts by its English. What a computer or an agent wrote is never translated. Free of React Native, so the check scripts
// can read it in Node.
// VI: Chữ của app theo ngôn ngữ chọn trong Cài đặt: tiếng Anh, viết ngay trong mã, hoặc tiếng Việt, tra trong vi.ts theo
// VI: câu tiếng Anh. Nội dung do máy tính hay agent viết thì không bao giờ dịch. Không phụ thuộc React Native, để các script
// VI: kiểm tra đọc được bằng Node.
import { VI } from './vi.ts';

export type Language = 'en' | 'vi';
let now: Language = 'en';
export const setLanguage = (language: Language) => void (now = language);
export const language = () => now;

// `{0}`, `{1}`… stand for the values. VI: `{0}`, `{1}`… là chỗ của các giá trị.
export const t = (text: string, ...values: unknown[]) =>
   ((now === 'vi' && VI[text]) || text).replace(/\{(\d)\}/g, (_, at) => String(values[Number(at)]));

// Marks words kept in a table and translated where they are shown, so scripts/check-words.mjs finds them.
// VI: Đánh dấu chữ nằm trong bảng và được dịch ở nơi hiển thị, để scripts/check-words.mjs tìm thấy.
export const w = <T extends string>(text: T) => text;

// "1 file", "2 files"; Vietnamese has no plural. VI: "1 file", "2 files"; tiếng Việt không có số nhiều.
export const many = (count: number, one: string) =>
   now === 'vi' ? `${count} ${VI[one] ?? one}` : `${count} ${one}${count === 1 ? '' : /ch$/.test(one) ? 'es' : 's'}`;

export const locale = () => (now === 'vi' ? 'vi-VN' : 'en-US');
