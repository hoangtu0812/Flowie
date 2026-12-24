// Geist and Geist Mono, the typefaces of the approved mockups, carried inside the app: naming them in styles.css is not enough on
// a computer that does not have them. Handed over as bytes, so the page's CSP stays closed to fonts.
// VI: Geist và Geist Mono, hai kiểu chữ của các mockup đã duyệt, đi kèm trong app: chỉ ghi tên trong styles.css thì chưa đủ với máy
// VI: không cài sẵn. Đưa vào dạng byte, nên CSP của trang vẫn không cho nạp font.
import sansRanges from '@fontsource-variable/geist/unicode.json';
import sansLatinExt from '@fontsource-variable/geist/files/geist-latin-ext-wght-normal.woff2';
import sansLatin from '@fontsource-variable/geist/files/geist-latin-wght-normal.woff2';
import sansVietnamese from '@fontsource-variable/geist/files/geist-vietnamese-wght-normal.woff2';
import monoRanges from '@fontsource-variable/geist-mono/unicode.json';
import monoLatinExt from '@fontsource-variable/geist-mono/files/geist-mono-latin-ext-wght-normal.woff2';
import monoLatin from '@fontsource-variable/geist-mono/files/geist-mono-latin-wght-normal.woff2';
import monoSymbols from '@fontsource-variable/geist-mono/files/geist-mono-symbols2-wght-normal.woff2';
import monoVietnamese from '@fontsource-variable/geist-mono/files/geist-mono-vietnamese-wght-normal.woff2';

export function addFonts() {
   const add = (family: string, bytes: Uint8Array<ArrayBuffer>, unicodeRange: string) => document.fonts.add(new FontFace(family, bytes, { unicodeRange, weight: '100 900' }));
   add('Geist', sansLatinExt, sansRanges['latin-ext']);
   add('Geist', sansVietnamese, sansRanges.vietnamese);
   add('Geist', sansLatin, sansRanges.latin);
   add('Geist Mono', monoSymbols, monoRanges.symbols2);
   add('Geist Mono', monoLatinExt, monoRanges['latin-ext']);
   add('Geist Mono', monoVietnamese, monoRanges.vietnamese);
   add('Geist Mono', monoLatin, monoRanges.latin);
}
