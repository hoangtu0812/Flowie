// A made-up Flowie server for Chat between people: for check-people.mjs, and to look at the screens with. It answers the operations of Desktop's
// src/people.ts, tells of changes as the real one does, and can be made to lose or refuse what is sent. Everyone in it is invented.
// VI: Một máy chủ Flowie giả cho Chat giữa người với người: dành cho check-people.mjs và để xem các màn hình. Nó trả lời các hành động trong src/people.ts
// VI: của Desktop, báo thay đổi như máy chủ thật, và có thể được bảo làm mất hoặc từ chối tin gửi đi. Mọi người trong đó đều là bịa.
import type { ChatFile, Conversation, Known, Member, Message, PeopleAnswer, PeopleEvent, TaskPlace } from '../src/people-text.generated';
import type { PeopleState } from '../src/people-calls';

const PAGE = 50;
const CHANGES = ['send', 'react', 'edit', 'remove', 'create', 'add', 'rename', 'mute', 'takeOut', 'createTask', 'link'];
const MINUTE = 60_000;
const DAY = 1440 * MINUTE;
const PICTURE = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPj/HwADBwIAMCbHYQAAAABJRU5ErkJggg==';

export function fakeServer(now = Date.now()) {
   const person = (id: string, name: string, more: Partial<Member> = {}): Member => ({ id, name, title: null, active: true, isOnline: false, lastReadSeq: 0, ...more });
   const people = {
      me: person('me', 'Vũ Nam Phong', { isOnline: true }),
      an: person('an', 'Đỗ Hoài An', { isOnline: true, title: 'Thiết kế' }),
      binh: person('binh', 'Lý Thanh Bình', { isOnline: true }),
      chi: person('chi', 'Mạc Kim Chi'),
      dung: person('dung', 'Tạ Quang Dũng', { active: false }),
   };
   // Not in any chat yet; the second in another workspace only. VI: Chưa ở cuộc trò chuyện nào; người thứ hai chỉ ở một workspace khác.
   const others = [person('lan', 'Hồ Tuyết Lan', { title: 'Kiểm thử' }), person('khiem', 'Phan Gia Khiêm', { isOnline: true })];
   const known = (): Known[] => [...Object.values(people), ...others].filter(({ id, active }) => id !== 'me' && active).map(({ id, name, title, isOnline }) => ({ id, name, title, isOnline, at: [id === 'khiem' ? 'w2' : 'w1'] }));
   const messages = new Map<string, Message[]>();
   const conversations = new Map<string, Conversation>();
   let made = 0;
   const write = (id: string, by: Member, content: string, before: number, more: Partial<Message> = {}) => {
      const list = messages.get(id)!;
      const message: Message = {
         id: `m${++made}`, conversationId: id, seq: list.length + 1, author: { id: by.id, name: by.name }, content, mentionIds: [], replyTo: null, reactions: [], attachments: [], issues: [], clientKey: null,
         createdAt: new Date(now - before).toISOString(), editedAt: null, deletedAt: null, ...more,
      };
      list.push(message);
      return message;
   };
   const talk = (id: string, kind: Conversation['kind'], name: string | null, members: Member[], more: Partial<Conversation> = {}) => {
      messages.set(id, []);
      conversations.set(id, { id, workspaceId: 'w1', workspaceSlug: 'team', kind, name, lastMessageAt: '', lastReadSeq: 0, unread: 0, mentioned: false, muted: false, memberCount: members.length + 1, onlineCount: 0, members: [people.me, ...members].map((one) => ({ ...one })), lastMessage: null, ...more });
   };
   const { me, an, binh, chi, dung } = people;

   talk('release', 'group', 'Phát hành app', [an, binh, chi], { ownerId: 'me' });
   for (let at = 0; at < 70; at++) write('release', [an, binh, me][at % 3]!, `Ghi chú số ${at + 1} của tuần trước.`, 6 * DAY - at * 20 * MINUTE);
   write('release', binh, 'Bản mới đã lên máy chủ thử. @Vũ Nam Phong xem **TASK-12** giúp mình.', DAY + 50 * MINUTE, {
      mentionIds: ['me'], reactions: [{ emoji: '🎉', count: 3, reacted: true, userIds: ['me', 'an', 'chi'] }, { emoji: '👍', count: 1, reacted: false, userIds: ['an'] }],
      issues: [{ id: 't12', workspaceSlug: 'team', identifier: 'TASK-12', accessible: true, title: 'Hộp thư tải chậm khi có nhiều thông báo', dueDate: '2027-01-15', status: { name: 'In Progress', color: '#eab308' }, assignee: me }],
   });
   const asked = write('release', an, 'Nút **Tải thêm** bị lệch trên máy tính bảng, xem ảnh nhé.', DAY + 40 * MINUTE);
   write('release', an, '', DAY + 39 * MINUTE, { attachments: [{ id: 'p1', filename: 'nut-lech.png', mimeType: 'image/png', size: 48_200 }] });
   write('release', me, 'Mình thấy rồi, để mình sửa. Chi tiết ở https://example.com/issues/12.', DAY + 30 * MINUTE, { replyTo: { id: asked.id, authorId: 'an', authorName: an.name, excerpt: asked.content, filename: null, deleted: false } });
   write('release', me, 'Xong thì mình chạy `pnpm check` rồi báo.', DAY + 29 * MINUTE, { editedAt: new Date(now - DAY).toISOString() });
   write('release', chi, 'Cảm ơn mọi người!', 52 * MINUTE);
   write('release', chi, '🎉🎉', 51 * MINUTE);
   write('release', an, 'Chiều họp lúc 14 giờ, phòng 3.', 12 * MINUTE);

   talk('an', 'direct', null, [an]);
   write('an', me, 'Bạn gửi mình tài liệu nhé.', 3 * 60 * MINUTE);
   write('an', an, '', 2 * 60 * MINUTE, { attachments: [{ id: 'f1', filename: 'mo-ta-man-hinh.pdf', mimeType: 'application/pdf', size: 1_240_000 }] });
   write('an', an, 'Bạn xem giúp mình phần duyệt, mai mình cần gửi.', 119 * MINUTE);
   talk('chi', 'direct', null, [chi], { muted: true });
   write('chi', chi, 'Đã xoá', 2 * DAY, { content: '', deletedAt: new Date(now - DAY).toISOString() });
   write('chi', chi, 'Hẹn bạn tuần sau.', 2 * DAY - MINUTE);
   talk('dung', 'direct', null, [dung]);
   write('dung', dung, 'Mình bàn giao xong rồi, chúc cả nhóm làm tốt.', 20 * DAY);
   write('dung', me, 'Cảm ơn bạn nhiều 🙏', 20 * DAY - 5 * MINUTE);
   const read: Record<string, number> = { release: messages.get('release')!.length - 3, an: 1, chi: 0, dung: 2 };

   const of = (id: string): Conversation => {
      const one = conversations.get(id)!;
      const list = messages.get(id)!;
      const last = list.at(-1);
      const fresh = list.filter(({ seq, author }) => seq > read[id]! && author.id !== 'me');
      return {
         ...one, lastReadSeq: read[id]!, unread: fresh.length, mentioned: fresh.some(({ mentionIds }) => mentionIds.includes('me')), onlineCount: one.members.filter(({ isOnline }) => isOnline).length, lastMessageAt: last?.createdAt ?? '',
         lastMessage: last ? { id: last.id, authorId: last.author.id, authorName: last.author.name, excerpt: last.content, filename: last.attachments[0]?.filename ?? null, deleted: !!last.deletedAt, createdAt: last.createdAt } : null,
      };
   };
   const all = () => [...conversations.keys()].map(of).sort((one, other) => other.lastMessageAt.localeCompare(one.lastMessageAt));
   const find = (id: string) => [...messages.values()].flat().find((message) => message.id === id)!;
   const pageOf = (id: string, { before, after, around, limit = PAGE }: { before?: number; after?: number; around?: number; limit?: number }) => {
      const list = messages.get(id)!;
      const from = after !== undefined ? after : before !== undefined ? Math.max(0, before - 1 - limit) : around !== undefined ? Math.max(0, around - limit / 2) : Math.max(0, list.length - limit);
      const data = list.slice(from, before !== undefined ? before - 1 : from + limit);
      return { data, meta: { hasOlder: from > 0, hasNewer: from + data.length < list.length } };
   };

   let heard: (event: PeopleEvent) => void = () => {};
   let become: (state: PeopleState) => void = () => {};
   // What was asked for, and how the next sends end: `lost` is taken by the server while its answer never comes. VI: Những gì đã được hỏi, và các lần gửi kế tiếp kết thúc ra sao: `lost` là máy chủ đã nhận nhưng câu trả lời không tới.
   // A new object each time, as an answer over the network is. VI: Mỗi lần là một đối tượng mới, như câu trả lời qua mạng.
   const changed = (id: string, change: (message: Message) => Partial<Message>) => {
      const list = [...messages.values()].find((one) => one.some((message) => message.id === id))!;
      const at = list.findIndex((message) => message.id === id);
      return { data: (list[at] = { ...list[at]!, ...change(list[at]!) }) };
   };
   // Operations that get no answer until taken out. VI: Các hành động không được trả lời cho tới khi bỏ ra.
   const down: string[] = [];
   const calls: [string, ...unknown[]][] = [];
   const files = new Map<string, ChatFile>();
   const tasks: { id: string; identifier: string; title: string }[] = [];
   const next: ('lost' | 'off' | { status: number; message: string })[] = [];
   // `wait` holds the answer back that long, in ms. VI: `wait` giữ câu trả lời lại chừng đó ms.
   const next: ('lost' | 'off' | { status: number; message: string; wait?: number } | { wait: number })[] = [];
   const answers: Record<string, (...given: any[]) => unknown> = {
      list: () => ({ data: all() }),
      unread: () => ({ data: { messages: all().reduce((sum, { unread, muted }) => sum + (muted ? 0 : unread), 0) } }),
      conversation: (id) => (conversations.has(id) ? { data: of(id) } : { status: 404 }),
      messages: (id, page) => pageOf(id, page),
      message: (id) => ({ data: find(id) }),
      read: (id, seq) => ((read[id] = seq), { data: null }),
      send: (id, { content, clientKey, mentionIds, replyToId, attachmentIds = [] }) => {
         const there = messages.get(id)!.find((message) => message.clientKey === clientKey);
         const quoted = replyToId && find(replyToId);
         return { data: there ?? write(id, me, content, now - Date.now(), { clientKey, mentionIds, attachments: attachmentIds.map((one: string) => files.get(one)!), replyTo: quoted ? { id: quoted.id, authorId: quoted.author.id, authorName: quoted.author.name, excerpt: quoted.content, filename: null, deleted: false } : null }) };
      },
      search: (words, id) => ({ data: { conversations: [], messages: [...messages.values()].flat().filter(({ content, conversationId }) => content.toLowerCase().includes(words.toLowerCase()) && (!id || id === conversationId)).slice(-20).reverse() }, meta: {} }),
      upload: (_id, { name, type, bytes }) => {
         const file = { id: `u${++made}`, filename: name, mimeType: type, size: bytes.length };
         files.set(file.id, file);
         return { data: file };
      },
      people: (home) => ({ data: known().filter(({ at }) => !home || at.includes(home)), meta: { missing: false } }),
      // A chat of two is given back; a group is new each time. VI: Chat riêng đã có thì trả lại; nhóm thì mỗi lần một nhóm mới.
      create: (ids: string[], name: string, home = 'w1') => {
         const there = ids.length === 1 && [...conversations.values()].find(({ kind, members }) => kind === 'direct' && members.some(({ id }) => id === ids[0]));
         if (there) return { data: of(there.id) };
         const id = `c${++made}`;
         talk(id, ids.length > 1 ? 'group' : 'direct', name.trim() || null, [...Object.values(people), ...others].filter((one) => ids.includes(one.id)), { workspaceId: home, ...(ids.length > 1 && { ownerId: 'me' }) });
         read[id] = 0;
         return { data: of(id) };
      },
      rename: (id, name) => (Object.assign(conversations.get(id)!, { name: name.trim() || null }), { data: null }),
      mute: (id, muted) => (Object.assign(conversations.get(id)!, { muted }), { data: null }),
      add: (id, ids: string[]) => {
         const one = conversations.get(id)!;
         one.members = [...one.members, ...[...Object.values(people), ...others].filter((who) => ids.includes(who.id)).map((who) => ({ ...who }))];
         one.memberCount = one.members.length;
         return { data: null };
      },
      takeOut: (id, who) => {
         const one = conversations.get(id)!;
         one.members = one.members.filter((member) => member.id !== who);
         one.memberCount = one.members.length;
         if (who === 'me') conversations.delete(id);
         return { data: null };
      },
      files: (id) => ({ data: messages.get(id)!.filter(({ deletedAt }) => !deletedAt).flatMap((message) => message.attachments.map((file) => ({ ...file, createdAt: message.createdAt, messageId: message.id, uploadedBy: message.author }))).reverse(), meta: { hasMore: false } }),
      linked: (id) => ({ data: messages.get(id)!.flatMap((message) => message.issues.map((issue) => ({ ...issue, messageId: message.id }))) }),
      common: (who) => ({ data: all().filter(({ kind, members }) => kind === 'group' && members.some(({ id }) => id === who)) }),
      taskPlaces: (): { data: TaskPlace[] } => ({ data: [{ id: 'j1', name: 'Ứng dụng nội bộ', teamId: 'team1', people: [me, an] }, { id: 'j2', name: 'Trang giới thiệu', teamId: 'team1', people: [an] }] }),
      tasks: (words) => ({ data: tasks.filter(({ title }) => title.includes(words)) }),
      createTask: ({ title }) => {
         const task = { id: `t${++made}`, identifier: `TASK-${made}`, title };
         tasks.push(task);
         return { data: { id: task.id, identifier: task.identifier } };
      },
      link: (id, task) => changed(id, ({ issues }) => ({ issues: [...issues, { ...tasks.find((one) => one.id === task)!, workspaceSlug: 'team', accessible: true, dueDate: null, status: { name: 'To do', color: '#94a3b8' }, assignee: null }] })),
      takeBack: (id) => (files.delete(id), { data: null }),
      react: (id, emoji) => changed(id, ({ reactions }) => {
         const there = reactions.find((one) => one.emoji === emoji);
         const userIds = there?.userIds.includes('me') ? there.userIds.filter((one) => one !== 'me') : [...(there?.userIds ?? []), 'me'];
         return { reactions: [...reactions.filter((one) => one !== there), ...(userIds.length ? [{ emoji, count: userIds.length, reacted: userIds.includes('me'), userIds }] : [])] };
      }),
      edit: (id, { content, mentionIds }) => changed(id, () => ({ content, mentionIds, editedAt: new Date().toISOString() })),
      remove: (id) => changed(id, () => ({ content: '', reactions: [], attachments: [], deletedAt: new Date().toISOString() })),
      copyLink: () => ({ data: null }),
      picture: () => ({ data: PICTURE }),
      typing: () => ({ data: null }),
   };
   return {
      calls,
      down,
      next,
      // Somebody else writes. VI: Một người khác viết.
      says: (id: string, by: Exclude<keyof typeof people, 'me'>, content: string) => {
         const message = write(id, people[by], content, now - Date.now());
         heard({ type: 'chat.message.created', conversationId: id, messageId: message.id, seq: message.seq, authorId: by });
      },
      tells: (event: PeopleEvent) => heard(event),
      becomes: (state: PeopleState) => become(state),
      do: async <T>(name: string, ...given: unknown[]): Promise<PeopleAnswer<T>> => {
         calls.push([name, ...given]);
         if (down.includes(name)) return { status: 0 };
         const way = CHANGES.includes(name) ? next.shift() : undefined;
         if (way === 'off') return { status: 0 };
         if (way && way !== 'lost') {
            if (way.wait) await new Promise((done) => setTimeout(done, way.wait));
            if ('status' in way) return way;
         }
         const answer = answers[name] ? answers[name](...given) : { status: 404 };
         return (way === 'lost' ? { status: 0 } : answer) as PeopleAnswer<T>;
      },
      state: async (): Promise<PeopleState> => ({ stage: 'open', address: 'https://flowie.example', online: true, me: { id: 'me', name: me.name } }),
      watch: async (_ids: string[]) => {},
      onState: (tell: (state: PeopleState) => void) => void (become = tell),
      onEvent: (tell: (event: PeopleEvent) => void) => void (heard = tell),
      onShow: (_heard: (where: { conversationId: string; messageId?: string }) => void) => {},
   };
}
