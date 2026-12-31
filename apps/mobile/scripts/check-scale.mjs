// Text sizes and corners stay on the scale of theme.ts. VI: Cỡ chữ và độ bo góc luôn nằm trong thang của theme.ts.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

const src = new URL('../src/', import.meta.url);
const theme = readFileSync(new URL('theme.ts', src), 'utf8');
const scale = (name) => JSON.parse(theme.match(new RegExp(`export const ${name} = (\\[.*?\\]);`))[1]);
const [sizes, corners] = [scale('SIZES'), scale('CORNERS')];
export const strays = (text) =>
   text.split(/\r?\n/).flatMap((line, index) =>
      line.includes('off the scale:')
         ? []
         : [...line.matchAll(/(fontSize|Radius): ([^,}]+)/g)]
              // Every number a value may take, without those a condition compares. VI: Mọi số mà giá trị có thể nhận, trừ các số trong phép so sánh.
              .filter(([, kind, value]) => (value.replace(/[<>=]+ *[\d.]+/g, '').match(/\b\d[\d.]*/g) ?? []).some((number) => !(kind === 'fontSize' ? sizes : corners).includes(Number(number))))
              .map(([found]) => `${index + 1}: ${found}`)
   );
assert.deepEqual(strays("{ fontSize: a > 3 ? 13 : 14, borderRadius: 12 }"), []);
assert.deepEqual(strays("{ fontSize: a ? 13 : 15 }\n{ borderRadius: 10 }").length, 2);
for (const file of readdirSync(src).filter((name) => name.endsWith('.tsx'))) {
   // React Native's own measures the keyboard on the whole screen, which is wrong in half of one: `OverKeyboard` (overlay.tsx) is used instead.
   // VI: Bản có sẵn của React Native đo bàn phím theo cả màn hình, sai khi app chỉ có nửa màn hình: dùng `OverKeyboard` (overlay.tsx) thay cho nó.
   assert.ok(file === 'overlay.tsx' || !readFileSync(new URL(file, src), 'utf8').includes('KeyboardAvoidingView'), `${file} uses KeyboardAvoidingView; use OverKeyboard`);
   assert.deepEqual(strays(readFileSync(new URL(file, src), 'utf8')), [], `${file} has sizes or corners outside the scale in theme.ts`);
}
console.log('ok check-scale');
