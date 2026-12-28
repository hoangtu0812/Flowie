// A file of the daemon that an agent could write to itself, kept with a mark only Flowie can make (its key is given to no agent):
// what does not carry the right mark is not believed.
// VI: File của daemon mà agent cũng tự ghi vào được, giữ kèm một dấu chỉ Flowie tạo được (khoá không giao cho agent nào): nội dung
// VI: không mang đúng dấu thì không được tin.
import { createHmac, timingSafeEqual } from 'node:crypto';

export const sealOf = (key: string, what: string, text: string) => createHmac('sha256', key).update(`${what}\n`).update(text).digest('hex');
export function sealHolds(given: unknown, key: string, what: string, text: string) {
   const [one, wanted] = [Buffer.from(String(given)), Buffer.from(sealOf(key, what, text))];
   return one.length === wanted.length && timingSafeEqual(one, wanted);
}
