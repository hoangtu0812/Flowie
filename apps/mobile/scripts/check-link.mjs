// Checks src/link.ts against a computer that answers slowly, goes silent, or never greets the phone: a long answer on a slow
// network is waited for, and a dead connection is noticed.
// VI: Kiểm tra src/link.ts với một máy tính trả lời chậm, im lặng hẳn, hoặc không chào điện thoại: câu trả lời dài trên mạng chậm
// VI: thì được chờ, còn kết nối đã chết thì được nhận ra.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { mock } from 'node:test';
import ts from 'typescript';

// Node only strips types, and these files declare fields in a constructor. VI: Node chỉ bỏ kiểu, mà các file này khai báo trường ngay trong constructor.
registerHooks({
   load: (url, context, next) =>
      url.endsWith('.ts')
         ? { format: 'module', shortCircuit: true, source: ts.transpileModule(readFileSync(new URL(url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ESNext } }).outputText }
         : next(url, context),
});
const { LostAnswer, Link } = await import('../src/link.ts');
const { Channel, deriveKeys, fromBase64, newKeyPair, randomBytes, toBase64 } = await import('../src/protocol.ts');

mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 });
// Time goes by in steps, so what is waiting gets its turn. VI: Thời gian trôi từng bước, để việc đang chờ được tới lượt.
const pass = async (seconds) => {
   for (let step = 0; step < seconds * 10; step++) {
      mock.timers.tick(100);
      await new Promise(setImmediate);
   }
};

const desk = newKeyPair();
let net, sockets;
// The computer's side. `net.reach`: new connections open. `net.greets`: it answers the hello. `net.answers(method)`: seconds until
// the answer is here, which holds back all after it; undefined is never. A dead network closes nothing.
// VI: Phía máy tính. `net.reach`: mở được kết nối mới. `net.greets`: có trả lời lời chào. `net.answers(method)`: số giây tới khi câu trả
// VI: lời về đủ, và mọi thứ sau nó phải chờ; undefined là không bao giờ. Mạng đã chết thì không đóng gì.
globalThis.WebSocket = class {
   constructor(url) {
      Object.assign(this, { url, dead: false, free: 0 });
      sockets.push(this);
      if (net.reach) setTimeout(() => this.closed || this.onopen?.(), 50);
      if (net.none) setTimeout(() => (this.onerror?.({ message: 'failed to connect to /10.0.0.2 (port 1): connect failed: ENETUNREACH (Network is unreachable)' }), this.onclose?.({ code: 1006 })), 50);
   }
   say(frame, after = 0.05) {
      this.free = Math.max(this.free, Date.now()) + after * 1000;
      setTimeout(() => this.dead || this.closed || this.onmessage?.({ data: frame() }), this.free - Date.now());
   }
   send(text) {
      assert.ok(!this.closed);
      if (!net.greets) return;
      if (!this.channel) {
         const hello = JSON.parse(text);
         const [ephemeral, nonce] = [newKeyPair(), randomBytes(16)];
         this.channel = new Channel(
            deriveKeys({
               side: 'desktop',
               ourStatic: desk.secret,
               theirStatic: fromBase64(hello.key),
               ourEphemeral: ephemeral.secret,
               theirEphemeral: fromBase64(hello.eph),
               phoneNonce: fromBase64(hello.nonce),
               desktopNonce: nonce,
            })
         );
         return this.say(() => JSON.stringify({ t: 'challenge', eph: toBase64(ephemeral.public), nonce: toBase64(nonce) }));
      }
      const { t, id, method } = this.channel.open(text);
      if (t === 'auth') return this.say(() => this.channel.seal({ t: 'welcome' }));
      const time = method === 'ping' ? 0.05 : net.answers(method);
      if (time !== undefined) this.say(() => this.channel.seal({ type: 'result', id, value: method }), time);
   }
   close() {
      this.closed = true;
      if (!this.dead && net.reach) setTimeout(() => this.onclose?.({ code: 1000 }), 50);
   }
};
const start = async (given = {}) => {
   sockets = [];
   net = { reach: true, greets: true, answers: () => 0.05, ...given };
   const keys = newKeyPair();
   const seen = [];
   const link = new Link({ endpoints: ['ws://desk'], desktopKey: toBase64(desk.public), secret: toBase64(keys.secret), public: toBase64(keys.public) }, () => {}, (status, noNetwork) => (seen.push(status), (net.said = noNetwork)));
   const first = link.connect();
   await pass(1);
   return { link, seen, first };
};
const outcome = (call) => {
   const result = {};
   call.then((value) => (result.value = value), (error) => (result.error = error));
   return result;
};

// A long answer on a slow network arrives, on the connection it was asked on. VI: Câu trả lời dài trên mạng chậm vẫn về, trên đúng kết nối đã hỏi.
{
   const { link, seen } = await start({ answers: (method) => (method === 'long' ? 45 : 0.05) });
   const [long, short] = [outcome(link.call('long')), outcome(link.call('short'))];
   await pass(50);
   assert.deepEqual([long.value, short.value], ['long', 'short']);
   assert.deepEqual(seen, ['connecting', 'online']);
   link.close();
}

// One that takes longer than the longest wait is cut, then given twice the time. VI: Câu lâu hơn mức chờ tối đa thì bị cắt, rồi được gấp đôi thời gian.
{
   const { link } = await start({ answers: () => 100 });
   const first = outcome(link.call('long'));
   await pass(75);
   assert.ok(first.error instanceof LostAnswer);
   const again = outcome(link.call('long'));
   await pass(105);
   assert.equal(again.value, 'long');
   link.close();
}

// A call that takes the computer long is not cut: it still answers the ping. VI: Lệnh chạy lâu ở máy tính thì không bị cắt: máy vẫn trả lời ping.
{
   const { link, seen } = await start({ answers: () => undefined });
   const slow = outcome(link.call('push'));
   await pass(300);
   assert.deepEqual([slow, seen], [{}, ['connecting', 'online']]);
   link.close();
}

// A dead network is noticed within about ten seconds, and the phone is back once the network is. VI: Mạng chết được nhận ra trong khoảng mười giây, và điện thoại nối lại khi có mạng.
{
   const { link, seen } = await start();
   net.reach = false;
   for (const one of sockets) one.dead = true;
   const lost = outcome(link.call('any'));
   await pass(10.5);
   assert.ok(lost.error instanceof LostAnswer);
   await pass(20);
   assert.equal(seen.at(-1) === 'online', false);
   net.reach = true;
   await pass(12);
   assert.equal(seen.at(-1), 'online');
   const back = outcome(link.call('any'));
   await pass(1);
   assert.equal(back.value, 'any');
   link.close();
}

// A computer that opens the connection and never greets does not hold the phone: it tries again, and a late greeting counts for nothing.
// VI: Máy tính mở kết nối mà không chào thì không giữ chân điện thoại: nó thử lại, và lời chào đến muộn không được tính.
{
   const { link, seen, first } = await start({ greets: false });
   net.reach = false;
   await pass(6);
   assert.equal(await first, 'unreachable');
   assert.equal(seen.at(-1), 'offline');
   Object.assign(net, { reach: true, greets: true });
   await pass(12);
   assert.equal(seen.at(-1), 'online');
   link.close();
}
// A phone without any network is told apart from a computer that is away. VI: Điện thoại không có mạng được phân biệt với máy tính đang vắng.
{
   const { link, seen } = await start({ reach: false, none: true });
   assert.deepEqual([seen.at(-1), net.said], ['offline', true]);
   net.none = false;
   await pass(15);
   assert.deepEqual([seen.at(-1) === 'online', net.said], [false, false]);
   net.reach = true;
   await pass(12);
   assert.deepEqual([seen.at(-1), net.said], ['online', false]);
   link.close();
}
console.log('ok: link');
