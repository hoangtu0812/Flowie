// Stands in for gh and az: writes down how it was called and gives the answer the test prepared.
// VI: Đóng vai gh và az: ghi lại cách được gọi và trả về câu trả lời mà test đã chuẩn bị.
const { appendFileSync, readFileSync } = require('node:fs');
const { basename, join } = require('node:path');

// On Windows gh must be a real program, so it is a copy of node that loads this file first.
// VI: Trên Windows gh phải là chương trình thật, nên nó là bản sao của node nạp file này trước.
const renamed = basename(process.execPath).toLowerCase() === 'gh.exe';
if (renamed || require.main === module) {
   const [name, ...args] = renamed ? ['gh', ...process.argv.slice(1)] : process.argv.slice(2);
   if (renamed) args[0] = basename(args[0]);
   const input = name === 'gh' ? readFileSync(0, 'utf8') : '';
   const texts = args
      .filter((arg) => arg[0] === '@')
      .map((arg) => readFileSync(arg.slice(1), 'utf8'));
   appendFileSync(join(__dirname, 'calls'), `${JSON.stringify({ name, args, input, texts })}\n`);
   const answers = JSON.parse(readFileSync(join(__dirname, 'answers.json'), 'utf8'));
   const { stdout = '', stderr = '', code = 0 } = answers[args.find((arg) => arg in answers)] ?? {};
   process.stdout.write(stdout);
   process.stderr.write(stderr);
   process.exit(code);
}
