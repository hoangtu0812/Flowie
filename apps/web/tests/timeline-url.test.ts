import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
   dateAtOffset,
   monthWidthOf,
   offsetFor,
   ZOOM_LEVELS,
} from '../components/common/timeline/timeline-scale';

test('the date at an offset round-trips through offsetFor at every zoom', () => {
   for (const { id } of ZOOM_LEVELS) {
      const width = monthWidthOf(id);
      for (const iso of ['2020-01-01', '2026-02-28', '2026-11-05', '2028-02-29', '2032-12-31'])
         assert.equal(dateAtOffset(offsetFor(iso, width), width), iso, `${id} ${iso}`);
   }
});

test('offsets outside the range clamp to its ends', () => {
   const width = monthWidthOf('week');
   assert.equal(dateAtOffset(-5000, width), '2020-01-01');
   assert.equal(dateAtOffset(10_000_000, width), '2032-12-31');
});
