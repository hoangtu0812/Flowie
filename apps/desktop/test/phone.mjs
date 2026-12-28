import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
export const P = require('../dist/mobile/protocol.js');
const WebSocket = require('ws');

// A phone: its own keys, the handshake, sealed calls and the events it hears.
// VI: Một điện thoại: khoá riêng, bắt tay, lời gọi đã niêm và các sự kiện nó nghe.
export function phone(port, offer, keys = P.newKeyPair(), { ticket = offer.ticket, name = 'Test phone' } = {}) {
   return new Promise((resolve) => {
      const socket = new WebSocket(`ws://127.0.0.1:${port}`);
      const ephemeral = P.newKeyPair();
      const nonce = P.randomBytes(16);
      const events = [];
      const waiting = new Map();
      let channel;
      let next = 1;
      const client = {
         socket,
         keys,
         events,
         frames: [],
         closed: new Promise((done) => socket.on('close', (code) => done(code))),
         call: (method, ...args) =>
            new Promise((done, fail) => {
               const id = next++;
               waiting.set(id, { done, fail });
               const frame = channel.seal({ type: 'call', id, method, args });
               client.frames.push(frame);
               socket.send(frame);
            }),
      };
      socket.on('close', (code) => resolve({ ...client, refused: code }));
      socket.on('open', () =>
         socket.send(
            JSON.stringify({ t: 'hello', v: 1, key: P.toBase64(keys.public), eph: P.toBase64(ephemeral.public), nonce: P.toBase64(nonce) })
         )
      );
      socket.on('message', (data) => {
         const text = data.toString();
         if (!channel) {
            const challenge = JSON.parse(text);
            channel = new P.Channel(
               P.deriveKeys({
                  side: 'phone',
                  ourStatic: keys.secret,
                  theirStatic: P.fromBase64(offer.key),
                  ourEphemeral: ephemeral.secret,
                  theirEphemeral: P.fromBase64(challenge.eph),
                  phoneNonce: nonce,
                  desktopNonce: P.fromBase64(challenge.nonce),
               })
            );
            client.channel = channel;
            return socket.send(channel.seal({ t: 'auth', ticket, name }));
         }
         const message = channel.open(text);
         if (message.t === 'welcome') resolve({ ...client, welcome: message });
         else if (message.type === 'event') events.push(message);
         else if (waiting.has(message.id)) {
            const { done, fail } = waiting.get(message.id);
            waiting.delete(message.id);
            if (message.type === 'result') done(message.value);
            else fail(new Error(message.error?.message));
         }
      });
   });
}
