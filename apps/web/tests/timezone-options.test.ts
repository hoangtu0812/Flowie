import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matchesTimezone, timezoneOptions } from '../features/identity/timezone-options';

test('the list runs west to east, uses current names and keeps the saved value', () => {
   const options = timezoneOptions('Asia/Saigon');
   const zones = options.map((option) => option.zone);
   assert.equal(new Set(zones).size, zones.length);
   assert.ok(zones.includes('Asia/Ho_Chi_Minh') && !zones.includes('Asia/Saigon'));
   assert.ok(zones.includes('UTC'));
   assert.ok(zones.indexOf('America/Los_Angeles') < zones.indexOf('UTC'));
   assert.ok(zones.indexOf('UTC') < zones.indexOf('Asia/Kolkata'));
   assert.ok(zones.indexOf('Asia/Kolkata') < zones.indexOf('Asia/Ho_Chi_Minh'));
   assert.ok(
      timezoneOptions('US/Pacific').some((option) => option.zone === 'US/Pacific'),
      'a saved name the browser does not list stays selectable'
   );
});

test('search reads the city, the offset and Vietnamese spelling', () => {
   const find = (query: string) =>
      timezoneOptions(null)
         .filter((option) => matchesTimezone(option, query))
         .map((option) => option.zone);
   for (const query of ['ho chi minh', 'Hồ Chí Minh', 'saigon', 'Hà Nội', 'Việt Nam', 'gmt+7 minh'])
      assert.deepEqual(find(query), ['Asia/Ho_Chi_Minh'], query);
   assert.ok(find('GMT+7').includes('Asia/Bangkok'));
   assert.deepEqual(find('los angeles'), ['America/Los_Angeles']);
   assert.deepEqual(find('nowhere'), []);
});
