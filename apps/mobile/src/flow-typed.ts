// What is typed about a flow goes onto the board a moment after the last letter, so the chart is not drawn anew for each one (DTD-2284). Whatever
// else is done to the board comes after it: a flow that is removed, duplicated or left behind never passes its words on to another one.
// VI: Chữ gõ cho một quy trình được đưa lên bảng sau chữ cuối một chút, để sơ đồ không phải vẽ lại theo từng chữ (DTD-2284). Mọi việc khác với bảng đều
// VI: đi sau nó: quy trình bị xoá, nhân bản hay rời đi không bao giờ để chữ của mình rơi sang quy trình khác.
import * as board from './flow-setup.generated';

const PAUSE = 300;
let waits: { field: string; put: () => void; timer: ReturnType<typeof setTimeout> } | undefined;
export function settle() {
   if (!waits) return;
   const { put, timer } = waits;
   clearTimeout(timer);
   waits = undefined;
   put();
}
export function typed(field: string, put: () => void) {
   if (waits?.field === field) clearTimeout(waits.timer);
   else settle();
   waits = { field, put, timer: setTimeout(settle, PAUSE) };
}

const settled = <A extends unknown[], R>(work: (...given: A) => R) => (...given: A) => {
   settle();
   return work(...given);
};
export const edit = settled(board.edit);
export const undo = settled(board.undo);
export const goTo = settled(board.goTo);
export const load = settled(board.load);
export const save = settled(board.save);
export const build = settled(board.build);
export const startTrial = settled(board.startTrial);
