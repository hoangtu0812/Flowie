import assert from 'node:assert/strict';
import { tableHeader, tableRow } from '../src/table.ts';

const header = tableHeader('| Kho | Số phiếu | Chênh lệch |', '|:---|---:|:---:|');
assert.deepEqual(header, ['Kho', 'Số phiếu', 'Chênh lệch']);
for (const line of ['|-|-|', '|--|--|', '--- | --']) {
   assert.deepEqual(tableHeader('Kho | Tổng', line), ['Kho', 'Tổng']);
}
assert.equal(tableHeader('Kho | Tổng', '--- | '), undefined);
assert.equal(tableHeader('| Kho | Tổng |', '|---|'), undefined);
assert.equal(tableHeader('Kho | Tổng'), undefined);
assert.deepEqual(tableRow('| **Bắc** | `a|b` |', header), ['**Bắc**', '`a|b`', '']);
assert.deepEqual(tableRow('A\\|B | 2 | 0', header), ['A|B', '2', '0']);
assert.deepEqual(tableRow('| Miền', header), ['Miền', '', '']);
