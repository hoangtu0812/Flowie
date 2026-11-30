import assert from 'node:assert/strict';
import test from 'node:test';
import {
   OTHER_AREA,
   areaOf,
   areas,
   connections,
   groupOf,
   groups,
   tidy,
} from '../lib/ui-map-layout';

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

test('tidy lays the screens out in one block per product area, small areas together', () => {
   const card = (key: string) => ({ id: key, key, x: 0, y: 0, links: [] });
   const cards = [
      ...['a', 'b', 'c', 'd', 'e'].map((name) => card(`/modules/turnaround/${name}`)),
      ...['x', 'y', 'z'].map((name) => card(`/[orgId]/data/${name}`)),
      card('/home'),
      card('/news'),
   ];
   const grid = tidy(cards, 320, 240);
   // /data (3 screens) is one column; /modules/turnaround (5) two columns; the rest share a block.
   // VI: /data (3 màn hình) một cột; /modules/turnaround (5) hai cột; phần còn lại chung một khối.
   assert.deepEqual(Object.fromEntries(grid), {
      '/[orgId]/data/x': { x: 0, y: 0 },
      '/[orgId]/data/y': { x: 0, y: 360 },
      '/[orgId]/data/z': { x: 0, y: 720 },
      '/modules/turnaround/a': { x: 560, y: 0 },
      '/modules/turnaround/b': { x: 960, y: 0 },
      '/modules/turnaround/c': { x: 560, y: 360 },
      '/modules/turnaround/d': { x: 960, y: 360 },
      '/modules/turnaround/e': { x: 560, y: 720 },
      '/home': { x: 1520, y: 0 },
      '/news': { x: 1520, y: 360 },
   });
   const tidied = cards.map((c) => ({ ...c, ...grid.get(c.id) }));
   assert.deepEqual(
      areas(tidied, 320, 240).map((area) => [area.name, area.ids.length, area.x]),
      [
         ['/data', 3, -40],
         ['/modules/turnaround', 5, 520],
         [OTHER_AREA, 2, 1480],
      ]
   );
   // A hand-made layout where areas overlap gets no area frames.
   // VI: Bố cục tự sắp có các khu vực chồng lên nhau thì không có khung khu vực.
   assert.deepEqual(areas(cards, 320, 240), []);
   assert.equal(areaOf('/[orgId]/project/[projectId]/issues'), '/project');
   // Module roots share the parent /modules but belong to different areas, so they are no page group.
   // VI: Các trang gốc module cùng cha /modules nhưng thuộc khu vực khác nhau, nên không là nhóm trang.
   assert.equal(
      groupOf(
         ['/modules/documents', '/modules/meetings', '/modules/survey'].map((key) => ({
            id: key,
            key,
         }))
      ).size,
      0
   );
   assert.equal(areaOf('/'), '/');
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
   // The page's tabs start a row of their own in the /orders block; /catalogue sits with the others.
   // VI: Các tab của trang bắt đầu hàng riêng trong khối /orders; /catalogue nằm cùng các trang lẻ.
   const grid = tidy(cards, 320, 240);
   assert.deepEqual(
      [grid.get('list'), grid.get('assign'), grid.get('general'), grid.get('catalogue')],
      [
         { x: 0, y: 0 },
         { x: 0, y: 360 },
         { x: 0, y: 720 },
         { x: 560, y: 0 },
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
