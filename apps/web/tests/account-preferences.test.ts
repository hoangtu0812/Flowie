import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
   formatDate,
   formatDay,
   parseDay,
   reportWeekStart,
   wallClock,
   wallClockInstant,
} from '../features/shared/date-format';
import { messageText } from '../features/shared/messages';
import { initialAssignee } from '../features/issues/create-defaults';
test('account formatting separates date-only values from instants across timezones', () => {
   assert.equal(formatDate('2026-10-15', 'en-US', 'America/Los_Angeles'), 'Oct 15, 2026');
   assert.equal(
      formatDate('2026-10-15T00:30:00Z', 'en-US', 'America/Los_Angeles'),
      'Oct 14, 2026, 5:30 PM'
   );
   assert.equal(
      formatDate('2026-10-15T00:30:00', 'en-US', 'America/Los_Angeles'),
      'Oct 14, 2026, 5:30 PM'
   );
   assert.equal(
      formatDate('2026-10-15T00:30:00Z', 'vi-VN', 'Asia/Ho_Chi_Minh'),
      '15/10/2026 07:30'
   );
   assert.equal(formatDate('invalid', 'en-US', 'UTC'), '—');
});
test('a calendar day reads the same everywhere and a typed day comes back unchanged', () => {
   assert.equal(formatDay('2026-12-04T00:00:00', 'vi-VN'), '04/12/2026');
   assert.equal(formatDay('2026-12-04', 'en-US'), 'Dec 4, 2026');
   assert.equal(formatDay('2026-12-04', 'vi-VN', true), '04/12');
   assert.equal(formatDay('2026-12-04', 'en-US', true), 'Dec 4');
   assert.equal(formatDay(null, 'vi-VN'), '—');
   for (const locale of ['vi-VN', 'en-US'])
      for (const day of ['2026-01-31', '2026-09-04', '2028-02-29'])
         assert.equal(parseDay(formatDay(day, locale), locale), day);
   assert.equal(parseDay('4/12/2026', 'vi-VN'), '2026-12-04');
   assert.equal(parseDay('4/12/2026', 'en-US'), '2026-04-12');
   assert.equal(parseDay('04122026', 'vi-VN'), '2026-12-04');
   assert.equal(parseDay('2026-12-04', 'vi-VN'), '2026-12-04');
   for (const text of ['', '4/12', '4/12/20', '31/02/2026', '15/13/2026', 'abc', '01/01/0026'])
      assert.equal(parseDay(text, 'vi-VN'), undefined);
});
test('a wall clock and its instant convert both ways in any time zone', () => {
   for (const [zone, wall, instant] of [
      ['Asia/Ho_Chi_Minh', '2026-12-26T06:30', '2026-12-25T23:30:00.000Z'],
      ['America/New_York', '2026-03-08T01:30', '2026-03-08T06:30:00.000Z'],
      ['America/New_York', '2026-03-08T03:30', '2026-03-08T07:30:00.000Z'],
      ['UTC', '2026-12-26T00:00', '2026-12-26T00:00:00.000Z'],
   ]) {
      assert.equal(wallClockInstant(wall, zone).toISOString(), instant);
      assert.equal(wallClock(zone, new Date(instant)), wall);
   }
   assert.ok(Number.isNaN(wallClockInstant('2026-12-26T', 'UTC').getTime()));
});
test('UI interpolation preserves user text without recursively translating it', () => {
   const text = { 'Archived {title}': 'Đã lưu trữ {title}' };
   assert.equal(
      messageText('vi', text, 'Archived {title}', { title: 'Archived {title} <script>' }),
      'Đã lưu trữ Archived {title} <script>'
   );
   assert.equal(
      messageText('en', text, 'Archived {title}', { title: 'Tài liệu' }),
      'Archived Tài liệu'
   );
});
test('optional self-assignment only picks the current eligible member', () => {
   const members = [
      { id: 'me', name: 'Account', email: 'me@example.test' },
      { id: 'other', name: 'Other', email: 'other@example.test' },
   ];
   assert.equal(initialAssignee(members, 'me', false, 'GEN'), null);
   assert.equal(initialAssignee(members, 'lost', true, 'GEN'), null);
   assert.equal(initialAssignee(members, 'me', true, 'GEN')?.id, 'me');
});

test('calendar and report weekday conventions describe the same selected day', () => {
   assert.equal(reportWeekStart(1), 0);
   assert.equal(reportWeekStart(0), 6);
   assert.equal(reportWeekStart(6), 5);
});
