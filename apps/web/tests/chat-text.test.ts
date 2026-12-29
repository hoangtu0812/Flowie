import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
   conversationTitle,
   dayLabel,
   fileSize,
   listTime,
   mergeMessages,
   messageParts,
   oneLine,
   shortName,
} from '../features/chat/chat-text';
import type { ChatMessage, Conversation } from '../features/chat/chat-types';

test('messageParts finds bold, code, links and the mentioned people only', () => {
   assert.deepEqual(
      messageParts('Xem **Load more** ở `a.ts`, https://bsr.vn/x?a=1). @Phạm Hoàng Tú @Lạ', [
         'Phạm Hoàng Tú',
      ]),
      [
         { kind: 'text', text: 'Xem ' },
         { kind: 'bold', text: 'Load more' },
         { kind: 'text', text: ' ở ' },
         { kind: 'code', text: 'a.ts' },
         { kind: 'text', text: ', ' },
         { kind: 'link', text: 'https://bsr.vn/x?a=1' },
         { kind: 'text', text: '). ' },
         { kind: 'mention', text: '@Phạm Hoàng Tú' },
         { kind: 'text', text: ' @Lạ' },
      ]
   );
   // Only http links open; markup stays text. VI: Chỉ mở link http; thẻ HTML vẫn là chữ.
   const unsafe = '<img src=x onerror=alert(1)> javascript:alert(1)';
   assert.deepEqual(messageParts(unsafe, []), [{ kind: 'text', text: unsafe }]);
   assert.equal(oneLine('**a**\n`b`  c'), 'a b c');
});

test('names are short the way people call each other', () => {
   assert.equal(shortName('Lê Thu Hà'), 'Hà');
   assert.equal(shortName('Nguyễn Minh Anh'), 'Minh Anh');
   assert.equal(shortName('Pham Hoang Tu (P.CDS)'), 'Tu');
   const members = ['Lê Thu Hà', 'Trần Quốc Bảo', 'Phạm Hoàng Tú'].map((name, index) => ({
      id: `u${index}`,
      name,
   }));
   const room = { kind: 'group', name: null, memberCount: 7, members } as unknown as Conversation;
   assert.equal(conversationTitle(room, 'u2'), 'Hà, Bảo, +4');
   assert.equal(conversationTitle({ ...room, name: 'Phát hành' }, 'u2'), 'Phát hành');
   assert.equal(conversationTitle({ ...room, kind: 'direct' }, 'u2'), 'Lê Thu Hà');
});

test('times follow the account time zone, not the clock of the machine', () => {
   const options = {
      timezone: 'Asia/Ho_Chi_Minh',
      locale: 'en-US',
      today: 'Today',
      yesterday: 'Yesterday',
   };
   const now = new Date('2026-12-29T03:00:00Z');
   // 17:30 UTC is already the next day in Vietnam. VI: 17:30 UTC đã là ngày hôm sau ở Việt Nam.
   assert.equal(dayLabel('2026-12-28T17:30:00Z', options, now), 'Today');
   assert.equal(listTime('2026-12-28T17:30:00Z', options, now), '00:30');
   assert.equal(listTime('2026-12-28T16:30:00Z', options, now), 'Yesterday');
   assert.equal(listTime('2026-12-25T05:00:00Z', options, now), 'Fri');
   assert.equal(listTime('2026-12-01T05:00:00Z', { ...options, locale: 'vi-VN' }, now), '01/12');
   assert.equal(fileSize(214 * 1024), '214 KB');
});

test('mergeMessages keeps order, replaces by id and updates quotes of a deleted message', () => {
   const message = (seq: number, more: Partial<ChatMessage> = {}) =>
      ({
         id: `m${seq}`,
         seq,
         content: `t${seq}`,
         attachments: [],
         replyTo: null,
         ...more,
      }) as ChatMessage;
   const quote = { id: 'm1', excerpt: 't1', deleted: false } as ChatMessage['replyTo'];
   const merged = mergeMessages(
      [message(1), message(3, { replyTo: quote })],
      [message(2), message(1, { content: '', deletedAt: '2026-12-29T00:00:00Z' })]
   );
   assert.deepEqual(
      merged.map((item) => item.id),
      ['m1', 'm2', 'm3']
   );
   assert.deepEqual([merged[2].replyTo?.excerpt, merged[2].replyTo?.deleted], ['', true]);
});
