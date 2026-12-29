// Writes notices.json: which libraries are in the Android app, and the licence of each one that node_modules has no licence for.
// Run it by hand after a release build, with the internet: `node scripts/notices.mjs`. What it reads is what that build made: the
// source map of the bundle (and Mermaid's own), and Gradle's list of the Android libraries. build-engines.mjs makes the page's texts from it.
// VI: Ghi notices.json: những thư viện nào có trong app Android, và giấy phép của những thứ mà node_modules không có giấy phép.
// VI: Chạy tay sau một bản dựng release, khi có mạng: `node scripts/notices.mjs`. Nó đọc đúng những gì bản dựng đó tạo ra: source map
// VI: của bundle (và của Mermaid), cùng danh sách thư viện Android của Gradle. build-engines.mjs tạo văn bản của trang từ file này.
import { existsSync, globSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateRawSync } from 'node:zlib';

const app = fileURLToPath(new URL('..', import.meta.url));
const built = join(app, 'android', 'app', 'build');
const modules = join(app, 'node_modules');
const tidy = (text) => text.replaceAll('\r\n', '\n').replace(/[ \t\f]+$/gm, '').replace(/^\n+|\n+$/g, '');

const RAW = 'https://raw.githubusercontent.com/';
const APACHE = 'https://www.apache.org/licenses/LICENSE-2.0.txt';
// Where the licence of a library is when its POM names one and links to none. VI: Nơi có giấy phép của thư viện khi POM chỉ nêu tên mà không dẫn tới.
const OWN = {
   'com.github.bumptech.glide': RAW + 'bumptech/glide/v5.0.5/LICENSE',
   'org.brotli': RAW + 'google/brotli/v1.0.9/LICENSE',
   'io.github.expo': RAW + 'expo/expo/main/LICENSE',
   'androidx.datastore:datastore-preferences-external-protobuf': RAW + 'protocolbuffers/protobuf/v25.5/LICENSE',
};
// In the C++ of React Native and Fresco, which no list of the build names. VI: Nằm trong phần C++ của React Native và Fresco, không danh sách nào của bản dựng nêu tên.
const NATIVE = {
   Boost: RAW + 'boostorg/boost/master/LICENSE_1_0.txt',
   'double-conversion': RAW + 'google/double-conversion/v3.3.0/LICENSE',
   fast_float: RAW + 'fastfloat/fast_float/v8.0.0/LICENSE-MIT',
   fmt: RAW + 'fmtlib/fmt/12.1.0/LICENSE',
   Folly: RAW + 'facebook/folly/v2024.11.18.00/LICENSE',
   glog: RAW + 'google/glog/v0.3.5/COPYING',
   giflib: 'https://android.googlesource.com/platform/external/giflib/+/HEAD/COPYING?format=TEXT',
   libpng: RAW + 'pnggroup/libpng/libpng16/LICENSE',
   libwebp: RAW + 'webmproject/libwebp/main/COPYING',
};
// Drawn into the app's pictures by render-art.mjs, from Desktop's packages. VI: Được render-art.mjs vẽ vào hình của app, từ các gói của Desktop.
const ICONS = {
   Lucide: RAW + 'lucide-icons/lucide/0.476.0/LICENSE',
   'Lobe Icons': RAW + 'lobehub/lobe-icons/master/LICENSE',
   'Simple Icons': RAW + 'simple-icons/simple-icons/develop/LICENSE.md',
};

const got = new Map();
async function read(url, missing) {
   if (!got.has(url)) {
      const answer = await fetch(url);
      if (!answer.ok && !missing) throw new Error(`${answer.status} ${url}`);
      const text = answer.ok ? await answer.text() : '';
      got.set(url, tidy(url.endsWith('?format=TEXT') ? Buffer.from(text, 'base64').toString() : text));
   }
   return got.get(url);
}

// The files of a .jar or .aar, by name. VI: Các file trong một .jar hoặc .aar, theo tên.
function unzip(path) {
   const zip = readFileSync(path);
   const files = {};
   const end = zip.lastIndexOf('PK\x05\x06');
   for (let at = zip.readUInt32LE(end + 16), left = zip.readUInt16LE(end + 10); left; left -= 1) {
      const [size, name, extra, note, from] = [zip.readUInt32LE(at + 20), zip.readUInt16LE(at + 28), zip.readUInt16LE(at + 30), zip.readUInt16LE(at + 32), zip.readUInt32LE(at + 42)];
      const start = from + 30 + zip.readUInt16LE(from + 26) + zip.readUInt16LE(from + 28);
      const packed = zip.readUInt16LE(at + 10);
      files[zip.toString('utf8', at + 46, at + 46 + name)] = () => (packed ? inflateRawSync(zip.subarray(start, start + size)) : zip.subarray(start, start + size));
      at += 46 + name + extra + note;
   }
   return files;
}

// ---- JavaScript
const packageOf = (source) => /^.*node_modules\/((?:@[^/]+\/)?[^/]+)/.exec(source);
const npm = new Set(['@xterm/xterm', 'mermaid']);
for (const source of JSON.parse(readFileSync(join(built, 'generated/sourcemaps/react/release/index.android.bundle.map'), 'utf8')).sources) {
   const found = packageOf(source);
   if (found) npm.add(found[0].replace(/^\/?node_modules\//, ''));
}
for (const source of JSON.parse(readFileSync(join(modules, 'mermaid/dist/mermaid.min.js.map'), 'utf8')).sources) {
   const name = packageOf(source)?.[1];
   if (name) npm.add(existsSync(join(modules, 'mermaid/node_modules', name)) ? `mermaid/node_modules/${name}` : name);
}

// ---- Android
const list = readFileSync(join(built, 'outputs/sdk-dependencies/release/sdkDependencies.txt'), 'utf8');
const libraries = [...list.matchAll(/groupId: "([^"]+)"\s+artifactId: "([^"]+)"\s+(?:packaging: "[^"]*"\s+)?version: "([^"]+)"/g)].map(([, group, artifact, version]) => ({ group, artifact, version }));
if (!libraries.length) throw new Error('Gradle’s list names no library');
const cache = join(process.env.GRADLE_USER_HOME ?? join(homedir(), '.gradle'), 'caches/modules-2/files-2.1');
const cached = ({ group, artifact, version }, end) => globSync(`*/*.{${end}}`, { cwd: join(cache, group, artifact, version) }).filter((file) => !file.includes('-sources')).map((file) => join(cache, group, artifact, version, file));

// The licences a POM states, or its parent's. VI: Các giấy phép mà POM khai, hoặc POM cha của nó.
async function stated(library) {
   const { group, artifact, version } = library;
   const [here] = cached(library, 'pom');
   const store = /^(androidx|com\.android|com\.google\.(android|firebase|mlkit))/.test(group) ? 'https://dl.google.com/dl/android/maven2/' : 'https://repo1.maven.org/maven2/';
   const pom = here ? readFileSync(here, 'utf8') : await read(`${store}${group.replaceAll('.', '/')}/${artifact}/${version}/${artifact}-${version}.pom`, true);
   const field = (text, name) => new RegExp(`<${name}>\\s*(.*?)\\s*</${name}>`, 's').exec(text)?.[1] ?? '';
   const licences = [...pom.matchAll(/<license>.*?<\/license>/gs)].map(([text]) => ({ name: field(text, 'name'), url: field(text, 'url') }));
   if (licences.length) return licences;
   const parent = field(pom, 'parent');
   return parent ? stated({ group: field(parent, 'groupId'), artifact: field(parent, 'artifactId'), version: field(parent, 'version') }) : [];
}

const texts = [];
const plain = (text) => text.replace(/\s+/g, ' ').trim();
const at = (text) => {
   const known = texts.findIndex((one) => plain(one) === plain(text));
   return known < 0 ? texts.push(text) - 1 : known;
};
const android = [];
const inside = new Map();
const apache = await read(APACHE);
for (const library of libraries) {
   const { group, artifact, version } = library;
   if (group === 'host.exp.exponent' || group.startsWith('expo.modules')) {
      // One of the npm packages, with the name written another way. VI: Là một trong các gói npm, chỉ viết tên kiểu khác.
      const name = readdirSync(modules).find((one) => one.startsWith('expo-') && one.replaceAll('-', '') === artifact.replace('expo.modules.', 'expo'));
      if (!name) throw new Error(`No npm package for ${group}:${artifact}`);
      npm.add(name);
      continue;
   }
   const files = Object.assign({}, ...cached(library, 'jar,aar').map(unzip));
   // Google's libraries hold the licences of what is inside them: of two texts for one name, the longer.
   // VI: Thư viện của Google mang theo giấy phép của những gì nằm trong nó: hai văn bản cùng một tên thì lấy bản dài hơn.
   if (files['third_party_licenses.json']) {
      const all = files['third_party_licenses.txt']();
      for (const [name, { start, length }] of Object.entries(JSON.parse(files['third_party_licenses.json']()))) {
         const text = tidy(all.toString('utf8', start, start + length));
         if (text.length > (inside.get(name)?.length ?? 0)) inside.set(name, text);
      }
   }
   const file = (name) => Object.keys(files).filter((one) => new RegExp(`^META-INF/(.*/)?${name}(\\.\\w+)?$`).test(one)).map((one) => tidy(files[one]().toString('utf8')))[0];
   const licences = await stated(library);
   if (!licences.length) throw new Error(`${group}:${artifact} states no licence`);
   const own = Object.entries(OWN).find(([name]) => `${group}:${artifact}`.startsWith(name))?.[1];
   const [, repository, path] = /^https:\/\/github\.com\/([^/]+\/[^/]+)\/blob\/(.+)$/.exec(licences[0].url) ?? [];
   let text = file('LICENSE');
   // The bare terms of Apache 2.0, without the page on how to use them, are the same licence. VI: Chỉ phần điều khoản của Apache 2.0, thiếu trang hướng dẫn cách dùng, vẫn là cùng một giấy phép.
   if (text && plain(apache).startsWith(plain(text).replace(/ END OF TERMS AND CONDITIONS$/, ''))) text = apache;
   text ??= own ? await read(own) : repository ? await read(`${RAW}${repository}/${path}`) : licences.some(({ name }) => /apache/i.test(name)) ? apache : undefined;
   const notice = file('NOTICE');
   const terms = !text && licences[0].url;
   if (!text && !terms) throw new Error(`${group}:${artifact} has neither a licence text nor a link`);
   android.push({ name: group, version, ...(text ? { text: at(notice ? `${text}\n\n${notice}` : text) } : { licence: licences[0].name, link: terms }) });
}
async function named(from) {
   const all = [];
   for (const [name, url] of Object.entries(from)) all.push({ name, text: at(await read(url)) });
   return all;
}

const sorted = [...npm].sort();
const lost = sorted.filter((path) => !existsSync(join(modules, path, 'package.json')));
if (lost.length) throw new Error(`Not in node_modules: ${lost.join(', ')}`);
writeFileSync(
   join(app, 'notices.json'),
   JSON.stringify({ npm: sorted, icons: await named(ICONS), android: [...android, ...(await named(NATIVE))], google: [...inside].sort().map(([name, text]) => ({ name, text: at(text) })), texts }, null, 1) + '\n'
);
console.log(`${sorted.length} npm packages, ${android.length} Android libraries, ${inside.size} inside Google's, ${texts.length} texts of ${texts.join('').length} characters`);
