// Settings › Flowie (DTD-2132): the server's address and a connection's token, tried before they are kept, and which Flowie
// project each folder is. All of it is optional: left empty, the app works as ever and asks no server anything.
// VI: Settings › Flowie (DTD-2132): địa chỉ server và token của một kết nối, được thử trước khi giữ, và mỗi thư mục ứng với dự án
// VI: Flowie nào. Tất cả là tuỳ chọn: để trống thì app chạy như thường và không hỏi server nào.
import { useState } from 'react';
import { api } from './api';
import { reasonOf } from './CodeView';
import { CARD, FIELD, Heading, Row, type Words } from './settings-ui';
import { linkOf, loadSettings, useApp, useSay } from './store';
import { forgetBoards } from './tasks';
import { Button, cn } from './ui';

export const FLOWIE_TEXT = {
   address: { vi: 'Địa chỉ Flowie web', en: 'Flowie web address' },
   addressAbout: { vi: 'Chỉ nhận HTTPS. HTTP chỉ dùng được với máy này.', en: 'HTTPS only. HTTP works for this computer only.' },
   token: { vi: 'Token kết nối', en: 'Connection token' },
   tokenAbout: { vi: 'Token của một kết nối MCP. Được mã hoá trên máy này; agent và terminal không nhận được nó.', en: 'The token of an MCP connection. Encrypted on this computer; agents and terminals are not given it.' },
   kept: { vi: 'Đang dùng token đã lưu', en: 'Using the saved token' },
   check: { vi: 'Kiểm tra kết nối', en: 'Check connection' },
   checking: { vi: 'Đang kiểm tra…', en: 'Checking…' },
   makeToken: { vi: 'Tạo token trên web', en: 'Create a token on the web' },
   disconnect: { vi: 'Ngắt kết nối', en: 'Disconnect' },
   unsealed: { vi: 'Hệ thống không cho mã hoá token, nên kết nối chỉ giữ tới khi thoát Flowie.', en: 'The system did not let Flowie encrypt the token, so the connection lasts only until you quit Flowie.' },
   projects: { vi: 'Dự án trên máy và dự án Flowie', en: 'Projects here and in Flowie' },
   projectsAbout: { vi: 'Liên kết để xem task của dự án ngay trong Desktop.', en: 'Link one to see its tasks in Desktop.' },
   noProjects: { vi: 'Chưa có dự án nào trên máy.', en: 'No projects on this computer yet.' },
   notLinked: { vi: 'Chưa liên kết', en: 'Not linked' },
   link: { vi: 'Liên kết', en: 'Link' },
   change: { vi: 'Đổi', en: 'Change' },
} satisfies Record<string, Words>;
const T = FLOWIE_TEXT;

export function FlowieSettings() {
   const say = useSay();
   const connection = useApp((state) => state.settings?.flowie);
   const listings = useApp((state) => state.listings);
   const [address, setAddress] = useState(connection?.address ?? '');
   const [token, setToken] = useState('');
   const [busy, setBusy] = useState(false);
   const [answer, setAnswer] = useState<{ good: boolean; text: string }>();
   const connectedTo = (now: NonNullable<typeof connection>) =>
      now.person?.name
         ? say({ vi: `Đã kết nối với tên ${now.person.name}, workspace ${now.workspace.name}.`, en: `Connected as ${now.person.name}, workspace ${now.workspace.name}.` })
         : say({ vi: `Đã kết nối, workspace ${now.workspace.name}.`, en: `Connected, workspace ${now.workspace.name}.` });
   const run = async (work: () => Promise<{ good: boolean; text: string } | undefined>) => {
      setBusy(true);
      setAnswer(undefined);
      try {
         setAnswer(await work());
      } catch (cause) {
         setAnswer({ good: false, text: reasonOf(cause) });
      } finally {
         await loadSettings();
         setBusy(false);
      }
   };
   const check = () =>
      run(async () => {
         const { connection: now, sealed } = await api.flowie.connect(address, token);
         forgetBoards();
         setAddress(now.address);
         setToken('');
         return { good: true, text: [connectedTo(now), !sealed && say(T.unsealed)].filter(Boolean).join(' ') };
      });
   const said = answer ?? (connection && !busy ? { good: true, text: connectedTo(connection) } : undefined);
   const field = cn(FIELD, 'h-8 w-full px-2.5 text-[13px]');
   return (
      <>
         <form
            className={CARD}
            onSubmit={(event) => {
               event.preventDefault();
               if (!busy) void check();
            }}
         >
            <label className="flex flex-col gap-1.5 px-3.5 py-3">
               <b>{say(T.address)}</b>
               <input data-flowie-address value={address} onChange={(event) => setAddress(event.target.value)} placeholder="https://" spellCheck={false} autoComplete="off" className={field} />
               <span className="text-xs text-muted-foreground">{say(T.addressAbout)}</span>
            </label>
            <label className="flex flex-col gap-1.5 px-3.5 py-3">
               <b>{say(T.token)}</b>
               <input data-flowie-token type="password" value={token} onChange={(event) => setToken(event.target.value)} placeholder={connection && connection.address === address.trim().replace(/\/+$/, '') ? say(T.kept) : 'flowie_mcp_…'} spellCheck={false} autoComplete="off" className={field} />
               <span className="text-xs text-muted-foreground">{say(T.tokenAbout)}</span>
            </label>
            <div className="flex flex-wrap items-center gap-2 px-3.5 py-3">
               <Button primary type="submit" disabled={busy || !address.trim()} className="h-7">
                  {say(busy ? T.checking : T.check)}
               </Button>
               <Button disabled={!address.trim()} className="h-7" onClick={() => void api.flowie.tokenPage(address).catch((cause) => setAnswer({ good: false, text: reasonOf(cause) }))}>
                  {say(T.makeToken)}
               </Button>
               {connection && (
                  <Button
                     disabled={busy}
                     className="h-7"
                     onClick={() =>
                        void run(async () => {
                           await api.flowie.disconnect();
                           forgetBoards();
                           setToken('');
                           return undefined;
                        })
                     }
                  >
                     {say(T.disconnect)}
                  </Button>
               )}
               <p role="status" data-flowie-answer={said && (said.good ? 'good' : 'bad')} className={cn('m-0 basis-full text-xs empty:hidden', said?.good ? 'text-agent-done' : 'text-destructive')}>
                  {said?.text}
               </p>
            </div>
         </form>
         <Heading title={say(T.projects)} about={say(T.projectsAbout)} />
         <div className={CARD}>
            {listings.map(({ repo }) => {
               const link = linkOf(repo, connection);
               return (
                  <div key={repo.id} data-linked-project={repo.id}>
                     <Row title={repo.displayName} about={link ? `${link.name} · ${link.identifier}` : say(T.notLinked)}>
                        <Button disabled={!connection} className="h-7" onClick={() => useApp.setState({ linking: { repoId: repo.id } })}>
                           {say(link ? T.change : T.link)}
                        </Button>
                     </Row>
                  </div>
               );
            })}
            {!listings.length && <Row title={<span className="font-normal text-muted-foreground">{say(T.noProjects)}</span>} />}
         </div>
      </>
   );
}
