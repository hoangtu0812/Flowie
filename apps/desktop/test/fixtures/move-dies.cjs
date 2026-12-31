// Moves a chat, or takes the move back, and ends the process at the given moment, as when the app is killed:
// `node move-dies.cjs <bundle> <home> <chat> <from> <to> <move|undo> <before|after>`. Exit code 9: it ended there.
// VI: Chuyển một chat, hoặc hoàn tác, rồi kết thúc tiến trình ở thời điểm đã cho, như khi app bị tắt. Mã thoát 9: đã kết thúc ở đó.
const [bundle, home, chatId, from, to, way, when] = process.argv.slice(2);
const { join } = require('node:path');
const { Chats, ChatMoves } = require(bundle);
const root = (id) => id.slice(id.indexOf('::') + 2);
const chats = new Chats(join(home, 'chats'), () => {}, async (id) => root(id));
const moves = new ChatMoves(join(home, 'moves'), { chats, folderOf: root, placeFor: async (id) => root(id), holds: () => undefined, moved: () => {}, placed: () => {} });
chats.open(chatId, from, 'claude');
// Saves the chat, as anything said in it would have. VI: Lưu chat, như khi trong đó đã nói gì.
chats.planMove(chatId);
const place = chats.place.bind(chats);
const dies = () => {
   chats.place = (...args) => {
      if (when === 'after') place(...args);
      process.exit(9);
   };
};
if (way === 'move') dies();
moves
   .move(chatId, { to, keep: 'take', files: ['a.txt', 'new.txt'] })
   .then(() => (dies(), moves.undo(chatId)))
   .then(() => process.exit(0), (error) => (console.error(error), process.exit(1)));
