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
const { addressesFrom, LostAnswer, Link } = await import('../src/link.ts');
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
// the answer is here, which holds back all after it; undefined is never. `net.gone`: addresses nobody is at. `net.strangers`: those where another
// computer refuses this phone. `net.now`: the addresses it says it has. `net.removed`: it took this phone off the list. A dead network closes nothing.
// VI: Phía máy tính. `net.reach`: mở được kết nối mới. `net.greets`: có trả lời lời chào. `net.answers(method)`: số giây tới khi câu trả
// VI: lời về đủ, và mọi thứ sau nó phải chờ; undefined là không bao giờ. `net.gone`: địa chỉ không có ai. `net.strangers`: nơi một máy tính khác
// VI: từ chối điện thoại này. `net.now`: các địa chỉ nó nói là đang có. `net.removed`: nó đã gỡ điện thoại này. Mạng đã chết thì không đóng gì.
globalThis.WebSocket = class {
   constructor(url) {
      Object.assign(this, { url, dead: false, free: 0 });
      sockets.push(this);
      if (net.reach && !net.gone.includes(url)) setTimeout(() => this.closed || this.onopen?.(), 50);
   }
   say(frame, after = 0.05) {
      this.free = Math.max(this.free, Date.now()) + after * 1000;
      setTimeout(() => this.dead || this.closed || this.onmessage?.({ data: frame() }), this.free - Date.now());
   }
   send(text) {
      assert.ok(!this.closed);
      if (!net.greets) return;
      if (net.strangers.includes(this.url)) return void setTimeout(() => this.onclose?.({ code: 4000 }), 50);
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
      if (t === 'auth' && net.removed) {
         // Sealed with this connection's keys, or with those of an earlier one. VI: Niêm bằng khoá của kết nối này, hoặc của một kết nối trước.
         const frame = net.replayed ?? this.channel.seal({ t: 'refused' });
         net.seen = frame;
         this.say(() => frame);
         return void setTimeout(() => this.closed || this.onclose?.({ code: 4000 }), 200);
      }
      if (t === 'auth') return this.say(() => this.channel.seal({ t: 'welcome', endpoints: net.now }));
      const time = method === 'ping' ? 0.05 : net.answers(method);
      if (time !== undefined) this.say(() => this.channel.seal({ type: 'result', id, value: method }), time);
   }
   close() {
      this.closed = true;
      if (!this.dead && net.reach) setTimeout(() => this.onclose?.({ code: 1000 }), 50);
   }
};
const start = async (given = {}, endpoints = ['ws://desk'], ticket) => {
   sockets = [];
   net = { reach: true, greets: true, answers: () => 0.05, gone: [], strangers: [], ...given };
   const keys = newKeyPair();
   const seen = [];
   const kept = {};
   const link = new Link({ endpoints, desktopKey: toBase64(desk.public), secret: toBase64(keys.secret), public: toBase64(keys.public) }, () => {}, (status) => seen.push(status), (list) => (kept.list = list));
   const first = link.connect(ticket);
   await pass(1);
   return { link, seen, first, kept };
};
const outcome = (call) => {
   const result = {};
   call.then((value) => (result.value = value), (error) => (result.error = error));
   return result;
};

// Asked from outside while the app is away: a computer that answers is kept, one that no longer does is given up the time after.
// VI: Được hỏi từ bên ngoài khi app ở nền: máy tính còn trả lời thì giữ, máy không còn trả lời thì lần sau bị bỏ.
{
   const { link, seen } = await start();
   for (let time = 0; time < 3; time++) {
      await pass(30);
      assert.equal(link.pulse(), true);
   }
   await pass(30);
   sockets[0].dead = true;
   assert.equal(link.pulse(), true);
   await pass(30);
   assert.equal(link.pulse(), false);
   assert.deepEqual(seen, ['connecting', 'online']);
   link.close();
}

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

// The addresses to try next time (DTD-2289). VI: Các địa chỉ để thử lần sau (DTD-2289).
const [WIFI, OFFICE, TAIL, OTHER_TAIL] = ['ws://192.168.1.5:6780', 'ws://10.1.2.3:6780', 'ws://100.101.102.103:6780', 'ws://100.64.0.9:6780'];
{
   // A phone paired with one kind learns the other. VI: Điện thoại ghép bằng một loại thì biết thêm loại kia.
   assert.deepEqual(addressesFrom([TAIL, WIFI], WIFI, [WIFI]), [WIFI, TAIL]);
   // Tailscale is off there now: its address is kept, and gives way to a new one. VI: Tailscale ở đó đang tắt: vẫn nhớ địa chỉ, và nhường cho địa chỉ mới.
   assert.deepEqual(addressesFrom([WIFI], WIFI, [WIFI, TAIL]), [WIFI, TAIL]);
   assert.deepEqual(addressesFrom([OTHER_TAIL, WIFI], WIFI, [WIFI, TAIL]), [WIFI, OTHER_TAIL]);
   // 100.x outside Tailscale's range is not kept. VI: 100.x ngoài dải của Tailscale thì không được giữ.
   assert.deepEqual(addressesFrom([WIFI], WIFI, ['ws://100.128.0.1:6780', 'ws://100.63.0.1:6780']), [WIFI]);
   // Another Wi-Fi each time does not make the list grow. VI: Mỗi lần một Wi-Fi khác thì danh sách không dài ra.
   let known = [TAIL];
   for (let at = 1; at < 50; at++) known = addressesFrom([TAIL, `ws://192.168.${at}.5:6780`], TAIL, known);
   assert.deepEqual(known, [TAIL, 'ws://192.168.49.5:6780']);
   assert.equal(addressesFrom(Array.from({ length: 500 }, (_, at) => `ws://10.0.${at % 250}.1:${at + 1}`), WIFI, []).length, 9);
   // An older computer sends none, and nonsense counts for nothing. VI: Máy tính cũ không gửi gì, và thứ sai dạng thì không được tính.
   for (const given of [undefined, null, 'x', {}, [], [1, null, '', 'http://10.0.0.1:1', 'ws://10.0.0.1', 'ws://10.0.0.1:0', 'ws://10.0.0.1:65536', 'ws://10.0.0.1:1/x', 'ws://a b:1', 'ws://999.1.1.1:1', 'ws://1.2.3.256:1', 'ws://1.2.3:1', 'ws://1.2.3.4.5:1', `${WIFI}\n`]])
      assert.deepEqual(addressesFrom(given, WIFI, [TAIL, WIFI]), [WIFI, TAIL]);
   assert.deepEqual(addressesFrom([OFFICE, 'nonsense'], WIFI, []), [WIFI, OFFICE]);
}

// Paired on the same Wi-Fi, then away: it comes back through Tailscale, which it tries first from then on; and the other way round.
// VI: Ghép ở cùng Wi-Fi rồi đi xa: tự nối lại qua Tailscale, và từ đó thử nó trước; chiều ngược lại cũng vậy.
for (const [here, there] of [[WIFI, TAIL], [TAIL, WIFI]]) {
   const { link, seen, kept } = await start({ now: [TAIL, WIFI], gone: [there] }, [here]);
   assert.deepEqual([seen.at(-1), kept.list], ['online', [here, there]]);
   net.gone = [here];
   for (const one of sockets) one.dead = true;
   const lost = outcome(link.call('any'));
   await pass(18);
   assert.ok(lost.error instanceof LostAnswer);
   assert.deepEqual([seen.at(-1), kept.list], ['online', [there, here]]);
   link.close();
}

// Someone else's Flowie Desktop at the old address refuses this phone, which goes on to the next address. With none left to
// answer it is offline and tries again; only while pairing does that mean the code is spent. VI: Flowie Desktop của người khác ở địa chỉ cũ từ chối điện thoại, và nó thử tiếp địa chỉ sau. Không còn địa chỉ
// VI: nào trả lời thì là mất kết nối và sẽ thử lại; chỉ khi đang ghép đôi thì đó mới là mã đã dùng.
{
   const { link, seen, first } = await start({ now: [TAIL], strangers: [WIFI] }, [WIFI, TAIL]);
   assert.equal(await first, 'welcome');
   link.close();
   const away = await start({ now: [TAIL], strangers: [WIFI], gone: [TAIL] }, [WIFI, TAIL]);
   await pass(6);
   assert.deepEqual([await away.first, away.seen], ['unreachable', ['connecting', 'offline']]);
   net.gone = [];
   await pass(6);
   assert.deepEqual(away.seen, ['connecting', 'offline', 'connecting', 'online']);
   away.link.close();
   const pairing = await start({ strangers: [WIFI], gone: [TAIL] }, [WIFI, TAIL], 'spent');
   await pass(6);
   assert.equal(await pairing.first, 'refused');
   pairing.link.close();
   assert.deepEqual(seen, ['connecting', 'online']);
}

// The computer says itself that this phone is off its list: it stops at once, though another address cannot be reached (DTD-2289). The same
// frame from an earlier connection does not open on this one, so it stops nothing.
// VI: Chính máy tính nói điện thoại này không còn trong danh sách: dừng ngay, dù còn một địa chỉ không tới được (DTD-2289). Cùng khung đó lấy từ
// VI: một kết nối trước thì không mở được ở kết nối này, nên không làm dừng gì.
{
   const { link, seen, first } = await start({ removed: true, gone: [TAIL] }, [WIFI, TAIL]);
   assert.equal(await first, 'refused');
   await pass(120);
   assert.deepEqual([seen, sockets.length], [['connecting', 'refused'], 1]);
   link.close();
   const again = await start({ removed: true, replayed: net.seen, gone: [TAIL] }, [WIFI, TAIL]);
   await pass(6);
   assert.deepEqual([await again.first, again.seen], ['unreachable', ['connecting', 'offline']]);
   Object.assign(net, { removed: false, gone: [] });
   await pass(8);
   assert.equal(again.seen.at(-1), 'online');
   again.link.close();
}

// Refused everywhere, it was taken off the list: it does not ask again. VI: Nơi nào cũng từ chối, tức là đã bị gỡ khỏi danh sách: không hỏi lại nữa.
{
   const { link, seen, first } = await start({ strangers: [WIFI, TAIL] }, [WIFI, TAIL]);
   assert.equal(await first, 'refused');
   await pass(120);
   assert.deepEqual([seen, sockets.length], [['connecting', 'refused'], 2]);
   link.close();
}
console.log('ok: link');
