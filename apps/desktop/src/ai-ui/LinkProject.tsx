// Chooses the Flowie project a folder's project is (DTD-2132). A project with the folder's own repository is named and stands
// first, but nothing is linked until the person says so.
// VI: Chọn dự án Flowie ứng với dự án của một thư mục (DTD-2132). Dự án có đúng repository của thư mục được nêu rõ và đứng đầu,
// VI: nhưng không gì được liên kết cho tới khi người dùng xác nhận.
import { useEffect, useState } from 'react';
import type { FlowieProject, FlowieRepository } from '../ai/types';
import { api } from './api';
import { reasonOf } from './CodeView';
import { plain } from './palette-match';
import { linkOf, openSettings, refresh, useApp, useSay } from './store';
import { Button, cn, Dialog } from './ui';

export function LinkProject() {
   const linking = useApp((state) => state.linking);
   return linking ? <Chooser key={linking.repoId} {...linking} /> : null;
}

const ABOUT: Record<FlowieRepository, { vi: string; en: string }> = {
   same: { vi: 'Khớp với repository của thư mục này', en: 'Has this folder’s repository' },
   other: { vi: 'Repository khác', en: 'Another repository' },
   none: { vi: 'Chưa khai repository', en: 'No repository set' },
};

function Chooser({ repoId, added }: { repoId: string; added?: boolean }) {
   const say = useSay();
   const repo = useApp((state) => state.listings.find((one) => one.repo.id === repoId)?.repo);
   const connection = useApp((state) => state.settings?.flowie);
   const now = repo && linkOf(repo, connection);
   const [projects, setProjects] = useState<FlowieProject[]>();
   const [repositories, setRepositories] = useState<Record<string, FlowieRepository>>({});
   const [typed, setTyped] = useState('');
   const [picked, setPicked] = useState<string>();
   const [busy, setBusy] = useState(false);
   const [problem, setProblem] = useState('');
   const [asked, ask] = useState(0);
   const close = () => useApp.setState({ linking: undefined });
   useEffect(() => {
      let gone = false;
      setProblem('');
      void (async () => {
         try {
            const found = await api.flowie.projects();
            if (gone) return;
            setProjects(found);
            const theirs = await api.flowie.repositories(repoId).catch(() => ({}));
            if (!gone) setRepositories(theirs);
         } catch (cause) {
            if (!gone) setProblem(reasonOf(cause));
         }
      })();
      return () => void (gone = true);
   }, [repoId, asked]);

   const same = projects?.filter(({ id }) => repositories[id] === 'same') ?? [];
   // One clear match is chosen beforehand, as is the project linked now. VI: Chỉ một dự án khớp thì được chọn sẵn, dự án đang liên kết cũng vậy.
   const chosen = picked ?? now?.projectId ?? (same.length === 1 ? same[0].id : undefined);
   const words = plain(typed.trim());
   const rows = [...same, ...(projects ?? []).filter((one) => !same.includes(one))].filter((one) => plain(`${one.name} ${one.identifier}`).includes(words));
   const save = async (projectId: string | null) => {
      if (busy) return;
      setBusy(true);
      try {
         await api.flowie.link(repoId, projectId);
         await refresh();
         close();
      } catch (cause) {
         setProblem(reasonOf(cause));
         setBusy(false);
      }
   };
   const ready = chosen && rows.some(({ id }) => id === chosen) && chosen !== now?.projectId;
   return (
      <Dialog open onClose={close} width="w-[480px]">
         <form
            className="contents"
            onSubmit={(event) => {
               event.preventDefault();
               if (ready) void save(chosen);
            }}
         >
            <h2 className="m-0 text-lg font-semibold">{say({ vi: 'Liên kết với dự án Flowie', en: 'Link to a Flowie project' })}</h2>
            <p className="m-0 text-muted-foreground">
               {added
                  ? say({ vi: `Thư mục ${repo?.displayName} vừa được thêm. Chọn dự án để xem task của nó ở đây.`, en: `The folder ${repo?.displayName} was just added. Choose its project to see the tasks here.` })
                  : say({ vi: `Chọn dự án Flowie ứng với thư mục ${repo?.displayName}.`, en: `Choose the Flowie project the folder ${repo?.displayName} belongs to.` })}
            </p>
            <input
               autoFocus
               value={typed}
               onChange={(event) => setTyped(event.target.value)}
               aria-label={say({ vi: 'Tìm dự án', en: 'Find a project' })}
               placeholder={say({ vi: 'Tìm dự án', en: 'Find a project' })}
               className="h-9 rounded-md border border-border bg-transparent px-3 text-[13px] outline-none focus:border-ring"
            />
            {problem && (
               <div role="alert" className="flex flex-wrap items-center gap-2 text-destructive">
                  <span className="min-w-0 flex-1">{problem}</span>
                  <Button className="h-7" onClick={() => ask(asked + 1)}>{say({ vi: 'Thử lại', en: 'Try again' })}</Button>
                  <Button className="h-7" onClick={() => (close(), openSettings('flowie'))}>{say({ vi: 'Mở cài đặt Flowie', en: 'Open Flowie settings' })}</Button>
               </div>
            )}
            <div role="radiogroup" aria-label={say({ vi: 'Dự án Flowie', en: 'Flowie projects' })} data-flowie-projects className="flex max-h-72 flex-col gap-0.5 overflow-auto">
               {rows.map((one) => (
                  <label key={one.id} className={cn('flex min-h-9 cursor-pointer items-center gap-2 rounded-md px-2 py-1 text-[13px] hover:bg-foreground/6 has-focus-visible:outline-2 has-focus-visible:outline-ring', chosen === one.id && 'bg-foreground/10')}>
                     <input type="radio" name="flowie-project" value={one.id} checked={chosen === one.id} onChange={() => setPicked(one.id)} className="accent-primary" />
                     <span className="min-w-0 flex-1 truncate" title={one.name}>{one.name}</span>
                     <span className={cn('shrink-0 text-xs', repositories[one.id] === 'same' ? 'text-agent-done' : 'text-muted-foreground')}>{repositories[one.id] ? say(ABOUT[repositories[one.id]]) : one.identifier}</span>
                  </label>
               ))}
               {projects && !rows.length && <p className="m-0 py-2 text-muted-foreground">{projects.length ? say({ vi: 'Không có dự án nào khớp.', en: 'No project matches.' }) : say({ vi: 'Token này không đọc được dự án nào.', en: 'This token can read no projects.' })}</p>}
               {!projects && !problem && <p className="m-0 py-2 text-muted-foreground">{say({ vi: 'Đang đọc danh sách dự án…', en: 'Reading the projects…' })}</p>}
            </div>
            <div className="flex justify-end gap-2">
               {now && (
                  <Button disabled={busy} className="mr-auto" onClick={() => void save(null)}>
                     {say({ vi: 'Bỏ liên kết', en: 'Unlink' })}
                  </Button>
               )}
               <Button onClick={close}>{added ? say({ vi: 'Bỏ qua', en: 'Skip' }) : say({ vi: 'Huỷ', en: 'Cancel' })}</Button>
               <Button primary type="submit" disabled={busy || !ready}>
                  {say({ vi: 'Liên kết', en: 'Link' })}
               </Button>
            </div>
         </form>
      </Dialog>
   );
}
