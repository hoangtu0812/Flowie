// Tern's typefaces, carried inside the app: Geist for the interface, Ioskeley Mono Term for code and terminals, and Geist Mono
// for what Ioskeley leaves out. Naming them in styles.css is not enough on a computer that does not have them. Handed over as
// bytes, so the page's CSP stays closed to fonts. The Ioskeley files are cut down to Latin with Vietnamese, Greek, Cyrillic,
// arrows, box drawing, Braille and Powerline.
// VI: Các kiểu chữ của Tern, đi kèm trong app: Geist cho giao diện, Ioskeley Mono Term cho code và terminal, và Geist Mono cho ký tự
// VI: Ioskeley không có. Chỉ ghi tên trong styles.css thì chưa đủ với máy không cài sẵn. Đưa vào dạng byte, nên CSP của trang vẫn
// VI: không cho nạp font. File Ioskeley đã rút gọn còn chữ Latin kèm tiếng Việt, Hy Lạp, Kirin, mũi tên, khung, Braille và Powerline.
import sansRanges from '@fontsource-variable/geist/unicode.json';
import sansLatinExt from '@fontsource-variable/geist/files/geist-latin-ext-wght-normal.woff2';
import sansLatin from '@fontsource-variable/geist/files/geist-latin-wght-normal.woff2';
import sansVietnamese from '@fontsource-variable/geist/files/geist-vietnamese-wght-normal.woff2';
import monoRanges from '@fontsource-variable/geist-mono/unicode.json';
import monoLatinExt from '@fontsource-variable/geist-mono/files/geist-mono-latin-ext-wght-normal.woff2';
import monoLatin from '@fontsource-variable/geist-mono/files/geist-mono-latin-wght-normal.woff2';
import monoSymbols from '@fontsource-variable/geist-mono/files/geist-mono-symbols2-wght-normal.woff2';
import monoVietnamese from '@fontsource-variable/geist-mono/files/geist-mono-vietnamese-wght-normal.woff2';
import codeMedium from './fonts/IoskeleyMonoTerm-Medium.woff2';
import code from './fonts/IoskeleyMonoTerm-Regular.woff2';

export function addFonts() {
   const add = (family: string, bytes: Uint8Array<ArrayBuffer>, unicodeRange: string) => document.fonts.add(new FontFace(family, bytes, { unicodeRange, weight: '100 900' }));
   // Bold takes the medium file as it is, without a drawn-on boldness. VI: Chữ đậm dùng nguyên file medium, không bị trình duyệt tô đậm thêm.
   document.fonts.add(new FontFace('Ioskeley Mono Term', code, { weight: '100 450' }));
   document.fonts.add(new FontFace('Ioskeley Mono Term', codeMedium, { weight: '451 900' }));
   add('Geist', sansLatinExt, sansRanges['latin-ext']);
   add('Geist', sansVietnamese, sansRanges.vietnamese);
   add('Geist', sansLatin, sansRanges.latin);
   add('Geist Mono', monoSymbols, monoRanges.symbols2);
   add('Geist Mono', monoLatinExt, monoRanges['latin-ext']);
   add('Geist Mono', monoVietnamese, monoRanges.vietnamese);
   add('Geist Mono', monoLatin, monoRanges.latin);
}
