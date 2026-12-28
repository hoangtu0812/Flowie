// Runs one function of code-colours.js in a thread of its own, with a time to be done by: some text takes seconds to colour, C++ with many
// plain words above all, and neither a window nor the daemon may stand still for it. Past the time, or on an error, there is no answer.
// VI: Chạy một hàm của code-colours.js trong luồng riêng, có hạn giờ: có những đoạn chữ mất vài giây để tô màu, nhất là C++ có nhiều từ
// VI: thường, mà cả cửa sổ lẫn daemon đều không được đứng chờ. Quá giờ, hoặc có lỗi, thì không có câu trả lời.
import { join } from 'node:path';
import { Worker } from 'node:worker_threads';
import type * as Colours from '../ai-ui/code-colours';

const COLOUR_MS = 2000;
const COLOURS = `const { parentPort, workerData: { from, name, args } } = require('node:worker_threads'); parentPort.postMessage(require(from)[name](...args));`;
export async function inThread<Name extends 'inkedRows' | 'colourRuns'>(name: Name, args: Parameters<(typeof Colours)[Name]>, most = COLOUR_MS) {
   // A thread cannot read inside the app's archive (electron-builder.yml). VI: Luồng không đọc được bên trong gói của app (electron-builder.yml).
   const from = join(__dirname, '..', 'ai-ui', 'code-colours.js').replace(/app\.asar([\\/])/, 'app.asar.unpacked$1');
   const worker = new Worker(COLOURS, { eval: true, workerData: { from, name, args } });
   const answer = await new Promise<ReturnType<(typeof Colours)[Name]> | undefined>((done) => {
      const timer = setTimeout(done, most, undefined);
      worker.once('message', done).once('error', () => done(undefined)).once('exit', () => (clearTimeout(timer), done(undefined)));
   });
   void worker.terminate();
   return answer;
}
