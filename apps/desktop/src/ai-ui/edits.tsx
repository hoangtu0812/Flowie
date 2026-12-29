// Files being edited in their tabs (DTD-2015): what is typed, the file it began from, and the question about unsaved changes
// before a tab closes, a worktree goes or the app quits. Kept in this window only.
// VI: Các file đang sửa trong tab (DTD-2015): chữ đang gõ, file lúc bắt đầu sửa, và câu hỏi về thay đổi chưa lưu trước khi
// VI: đóng tab, xoá worktree hay thoát app. Chỉ giữ trong cửa sổ này.
// shortcut: a pane that crashes loses what was not saved; keep drafts on disk if that ever happens to someone.
import { create } from 'zustand';
import { api } from './api';
import type { Tab } from '../ai/types';
import { deskOf } from './desk-of';
import { activateTab, selectWorktree, showProblem, useApp, useSay } from './store';
import { Button, Dialog } from './ui';

export type Edit = {
   tab: Tab;
   // As it was read, and as it is typed. VI: Như lúc đọc, và như đang gõ.
   base: string;
   text: string;
   version: string;
   // The version found on disk when a save was refused. VI: Phiên bản thấy trên đĩa khi lần lưu bị từ chối.
   conflict?: string;
};
export const useEdits = create<Record<string, Edit>>(() => ({}));
export const isDirty = (edit?: Edit) => !!edit && edit.text !== edit.base;

const useQuestion = create<{ edit?: Edit; answer?: (answer: 'save' | 'drop' | 'stay') => void }>(() => ({}));

export const setEdit = (edit: Edit) => useEdits.setState({ [edit.tab.id]: edit });
export const changeEdit = (tabId: string, change: Partial<Edit>) =>
   useEdits.setState((edits) => (edits[tabId] ? { [tabId]: { ...edits[tabId], ...change } } : {}));
export const dropEdit = (tabId: string) =>
   useEdits.setState(({ [tabId]: _gone, ...rest }) => rest, true);

// Whether it was written. `over` saves over the version the person was shown.
// VI: Có ghi được không. `over` ghi đè lên phiên bản người dùng đã được báo.
export async function saveEdit(tabId: string, over = false) {
   const edit = useEdits.getState()[tabId];
   if (!edit) return true;
   const saved = await api.files.save(edit.tab.worktreeId, edit.tab.path!, edit.text, over ? (edit.conflict ?? edit.version) : edit.version);
   if (saved.conflict) {
      changeEdit(tabId, { conflict: saved.version });
      return false;
   }
   // Words typed while it was being written stay unsaved. VI: Chữ gõ thêm trong lúc ghi vẫn là chưa lưu.
   const now = useEdits.getState()[tabId];
   if (now && now.text !== edit.text) changeEdit(tabId, { base: edit.text, version: saved.version, conflict: undefined });
   else dropEdit(tabId);
   return true;
}

export const editsIn = (worktreeIds: string[]) =>
   Object.values(useEdits.getState()).filter(({ tab }) => worktreeIds.includes(tab.worktreeId)).map(({ tab }) => tab.id);

// Asks about each unsaved file in turn; false when the person stays, a save did not work or `stopped` says to ask no more.
// VI: Hỏi lần lượt từng file chưa lưu; false khi người dùng ở lại, không lưu được hoặc `stopped` báo đừng hỏi nữa.
export async function settleEdits(tabIds: string[], stopped = () => false) {
   // One question at a time. VI: Mỗi lúc một câu hỏi.
   if (useQuestion.getState().edit) return false;
   for (const id of tabIds) {
      if (stopped()) return false;
      const edit = useEdits.getState()[id];
      if (!edit) continue;
      if (isDirty(edit)) {
         const answer = await new Promise<'save' | 'drop' | 'stay'>((answer) => useQuestion.setState({ edit, answer }));
         useQuestion.setState({ edit: undefined, answer: undefined });
         if (answer === 'stay') return false;
         if (answer === 'save' && !(await saveEdit(id).catch((cause) => (showProblem(cause), false)))) {
            selectWorktree(deskOf(useApp.getState(), edit.tab));
            activateTab(edit.tab.worktreeId, id);
            return false;
         }
      }
      dropEdit(id);
   }
   return true;
}

export function listenForQuit() {
   let any = false;
   useEdits.subscribe((edits) => {
      const now = Object.values(edits).some(isDirty);
      if (now !== any) api.app.unsaved((any = now));
   });
   api.app.on('app:ask-unsaved', () => {
      // Asked again while the question is open: it is still the same question. VI: Bị hỏi lại khi câu hỏi đang mở: vẫn là câu hỏi đó.
      if (!useQuestion.getState().edit) void settleEdits(Object.keys(useEdits.getState())).then(api.app.answerUnsaved);
   });
}

export function UnsavedChanges() {
   const say = useSay();
   const { edit, answer } = useQuestion();
   const name = edit?.tab.path?.split('/').pop() ?? '';
   const worktree = useApp((state) => state.listings.flatMap(({ worktrees }) => worktrees).find(({ id }) => id === edit?.tab.worktreeId));
   return (
      <Dialog open={!!edit} onClose={() => answer?.('stay')} width="w-[460px]">
         <h2 className="m-0 text-lg font-semibold">{say({ vi: `Lưu thay đổi của ${name}?`, en: `Save changes to ${name}?` })}</h2>
         <p className="m-0 font-mono text-xs break-all text-muted-foreground">
            {[worktree?.displayName || worktree?.name, edit?.tab.path].filter(Boolean).join(' · ')}
         </p>
         <p className="m-0">{say({ vi: 'Không lưu thì các thay đổi của bạn sẽ mất.', en: 'Your changes are lost if you do not save them.' })}</p>
         <div className="flex gap-2">
            <Button className="mr-auto text-destructive" onClick={() => answer?.('drop')}>{say({ vi: 'Không lưu', en: 'Don’t save' })}</Button>
            <Button onClick={() => answer?.('stay')}>{say({ vi: 'Huỷ', en: 'Cancel' })}</Button>
            <Button primary onClick={() => answer?.('save')}>{say({ vi: 'Lưu', en: 'Save' })}</Button>
         </div>
      </Dialog>
   );
}
