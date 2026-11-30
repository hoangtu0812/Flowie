import assert from 'node:assert/strict';
import test from 'node:test';
import { connections, groups, tidy } from '../lib/ui-map-layout';

const card = (id: string, x: number, y: number, links: string[]) => ({
   id,
   key: `/${id}`,
   x,
   y,
   links,
});

test('screens that link to each other share one line, and lines leave from facing sides', () => {
   const lines = connections(
      [
         card('a', 0, 0, ['/b', '/c', '/missing', '/a']),
         card('b', 400, 0, ['/a']),
         card('c', 0, 400, []),
      ],
      320,
      240
   );
   assert.deepEqual(
      lines.map(({ from, to, both }) => [from, to, both]),
      [
         ['a', 'b', true],
         ['a', 'c', false],
      ]
   );
   // a → b side by side: from a's right edge to b's left edge, at mid height.
   assert.match(lines[0].d, /^M320,120 C.* 400,120$/);
   // a → c one above the other: from a's bottom edge to c's top edge, at mid width.
   assert.match(lines[1].d, /^M160,240 C.* 160,400$/);
});

test('tidy keeps reading order on a grid sized to the cards', () => {
   const grid = tidy(
      [
         { id: 'late', key: '/late', x: 0, y: 900 },
         { id: 'right', key: '/right', x: 700, y: 0 },
         { id: 'left', key: '/left', x: 10, y: 0 },
      ],
      320,
      240,
      2
   );
   assert.deepEqual(Object.fromEntries(grid), {
      left: { x: 0, y: 0 },
      right: { x: 400, y: 0 },
      late: { x: 0, y: 360 },
   });
});

test('tabs of one page form a framed group without lines between the tabs', () => {
   const tab = (name: string, x: number) => ({
      id: name,
      key: `/orders/[id]/${name}`,
      x,
      y: 400,
      links: ['/orders/[id]/general', '/orders/[id]/plan', '/orders/[id]/assign', '/catalogue'],
   });
   const cards = [
      { id: 'list', key: '/orders', x: 0, y: 0, links: ['/orders/[id]/general'] },
      { id: 'catalogue', key: '/catalogue', x: 400, y: 0, links: [] },
      tab('general', 0),
      tab('plan', 400),
      tab('assign', 800),
   ];
   const lines = connections(cards, 320, 240).map(({ from, to }) => `${from}>${to}`);
   assert.deepEqual(lines.sort(), [
      'assign>catalogue',
      'general>catalogue',
      'list>general',
      'plan>catalogue',
   ]);
   assert.deepEqual(groups(cards, 320, 240), [
      {
         prefix: '/orders/[id]',
         ids: ['general', 'plan', 'assign'],
         x: -20,
         y: 356,
         width: 1160,
         height: 304,
      },
   ]);
   // Tidy puts the group on its own row after the loose screens.
   // VI: Tidy đặt nhóm trên hàng riêng sau các màn hình lẻ.
   const grid = tidy(cards, 320, 240);
   assert.deepEqual(
      [grid.get('catalogue'), grid.get('general'), grid.get('assign')],
      [
         { x: 400, y: 0 },
         { x: 0, y: 360 },
         { x: 800, y: 360 },
      ]
   );
});
