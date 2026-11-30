import assert from 'node:assert/strict';
import test from 'node:test';
import { connections, groupOf, groups, tidy } from '../lib/ui-map-layout';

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
   // The three tabs all link to /catalogue, which draws one line from the group.
   // VI: Cả ba tab đều link tới /catalogue, chỉ vẽ một đường từ nhóm.
   assert.deepEqual(lines.sort(), ['general>catalogue', 'list>general']);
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

test('query tabs and sub-pages of one page form a group with one line to each outside screen', () => {
   const tabs = ['', '?tab=plan', '?tab=assets', '?tab=approval'].map(
      (tab) => `/orders/[id]${tab}`
   );
   const cards = [
      ...tabs.map((key, i) => ({
         id: `tab${i}`,
         key,
         x: i * 400,
         y: 400,
         links: [...tabs, '/orders/[id]/assign', '/catalogue'],
      })),
      { id: 'assign', key: '/orders/[id]/assign', x: 0, y: 800, links: ['/orders/[id]'] },
      { id: 'catalogue', key: '/catalogue', x: 0, y: 0, links: [] },
      { id: 'list', key: '/orders', x: 400, y: 0, links: ['/orders/[id]'] },
   ];
   assert.deepEqual(
      [...new Set(groupOf(cards).values())],
      ['/orders/[id]'],
      'the tabs, the page itself and its assign sub-page share one group'
   );
   assert.equal(groupOf(cards).get('assign'), '/orders/[id]');
   assert.deepEqual(
      connections(cards, 320, 240).map(({ from, to }) => `${from}>${to}`),
      ['tab0>catalogue', 'list>tab0']
   );
});
