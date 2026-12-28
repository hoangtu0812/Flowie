// Runs one function of code-colours.js in a thread of its own, with a time to be done by: some text takes seconds to colour, C++ with many
// plain words above all, and neither a window nor the daemon may stand still for it. Past the time, or on an error, there is no answer.
// VI: Chạy một hàm của code-colours.js trong luồng riêng, có hạn giờ: có những đoạn chữ mất vài giây để tô màu, nhất là C++ có nhiều từ
// VI: thường, mà cả cửa sổ lẫn daemon đều không được đứng chờ. Quá giờ, hoặc có lỗi, thì không có câu trả lời.
import { join } from 'node:path';
import { Worker } from 'node:worker_threads';
import type * as Colours from '../ai-ui/code-colours';

const COLOUR_MS = 2000;
// Starting the thread and loading the library has a limit of its own, as a computer that has just opened the app can take seconds for it.
// VI: Mở luồng và nạp thư viện có hạn giờ riêng, vì máy vừa mở app có thể mất vài giây cho việc này.
const LOAD_MS = 20_000;
const COLOURS = `const { parentPort, workerData } = require('node:worker_threads'); const colours = require(workerData); parentPort.on('message', ({ name, args }) => parentPort.postMessage(colours[name](...args))); parentPort.postMessage('loaded');`;
// One thread that is done is kept for the next text: starting one and loading the library takes longer than colouring a usual file.
// VI: Giữ lại một luồng đã xong cho đoạn chữ sau: mở luồng và nạp thư viện lâu hơn việc tô màu một file thông thường.
let spare: Worker | undefined;
export async function inThread<Name extends 'inkedRows' | 'colourRuns'>(name: Name, args: Parameters<(typeof Colours)[Name]>, most = COLOUR_MS) {
   // A thread cannot read inside the app's archive (electron-builder.yml). VI: Luồng không đọc được bên trong gói của app (electron-builder.yml).
   const from = join(__dirname, '..', 'ai-ui', 'code-colours.js').replace(/app\.asar([\\/])/, 'app.asar.unpacked$1');
   const kept = !!spare;
   const worker = spare ?? new Worker(COLOURS, { eval: true, workerData: from });
   spare = undefined;
   worker.removeAllListeners();
   return new Promise<ReturnType<(typeof Colours)[Name]> | undefined>((done) => {
      const end = () => {
         clearTimeout(timer);
         void worker.terminate();
         done(undefined);
      };
      let timer = setTimeout(end, kept ? most : LOAD_MS);
      worker.once('error', end).once('exit', end).on('message', (answer) => {
         clearTimeout(timer);
         if (answer === 'loaded') return void (timer = setTimeout(end, most));
         done(answer);
         if (spare) return void worker.terminate();
         worker.removeAllListeners().once('error', () => undefined).once('exit', () => spare === worker && (spare = undefined));
         worker.unref();
         spare = worker;
      });
      worker.ref();
      worker.postMessage({ name, args });
   });
}
