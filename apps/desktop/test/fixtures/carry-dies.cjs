// Carries files the way the app does and ends at the given step, as when the power goes: `node carry-dies.cjs <journal> <do|undo> <step>`.
// A step is one change to a file or to an index. Exit code 9: it ended there; 0: there was no such step.
// VI: Mang file theo như app làm rồi kết thúc ở bước đã cho, như khi mất điện. Một bước là một lần đổi file hoặc index. Mã thoát 9: đã
// VI: kết thúc ở đó; 0: không có bước đó.
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const ai = join(__dirname, '..', '..', 'dist', 'ai');
const [journal, way, last] = process.argv.slice(2);
let step = 0;
const dying = (module, name, counts = () => true) => {
   const exports = require(join(ai, module));
   const real = exports[name];
   exports[name] = (...args) => {
      if (!counts(args)) return real(...args);
      if (++step === Number(last)) process.exit(9);
      return real(...args);
   };
};
dying('whole-file.js', 'writeWhole');
dying('disk.js', 'remove');
dying('disk.js', 'setMode');
dying('git.js', 'gitBytes', ([, args]) => args[0] === 'update-index');
const { carryOut, putBack } = require(join(ai, 'carry.js'));
(way === 'do' ? carryOut : putBack)(JSON.parse(readFileSync(journal, 'utf8'))).then(() => process.exit(0), (error) => (console.error(error), process.exit(1)));
