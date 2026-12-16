// Settings, after prototype v3 and Orca's agent settings: one row per agent in the catalog with its
// version, whether it is signed in and on which plan, whether Flowie's MCP server is set up, and the
// Default tag; an agent not installed is dimmed with how to install it. Orchestration and usage come
// with their own steps.
// VI: Settings, theo prototype v3 và phần cài đặt agent của Orca: mỗi agent trong danh mục một dòng với phiên
// VI: bản, đã đăng nhập chưa và gói gì, MCP server của Flowie đã cài chưa, và nhãn Default; agent chưa cài
// VI: thì mờ kèm cách cài. Điều phối và usage có ở các bước riêng.
import { X } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { AgentAccount, AgentId } from '../ai/types';
import { api } from './api';
import { setDefaultAgent, showProblem, useApp, useSay } from './store';
import { AgentLogo, Button, cn, IconButton } from './ui';

export function SettingsPage() {
   const say = useSay();
   const agents = useApp((state) => state.agents);
   const defaultAgent = useApp((state) => state.settings?.defaultAgent);
   const [accounts, setAccounts] = useState<Partial<Record<AgentId, AgentAccount>>>({});

   // Each installed agent is asked about its account once the page opens; slow agents fill in later.
   // VI: Mỗi agent đã cài được hỏi về tài khoản khi trang mở; agent chậm thì điền sau.
   useEffect(() => {
      for (const { id, installed } of agents) {
         if (!installed) continue;
         void api.agents.inspect(id).then(
            (account) => setAccounts((before) => ({ ...before, [id]: account })),
            () => {}
         );
      }
   }, [agents]);

   return (
      <div className="flex-1 overflow-auto px-8 py-6" data-settings>
         <div className="flex max-w-[760px] flex-col gap-3">
            <div className="flex items-center">
               <h1 className="m-0 flex-1 text-xl font-semibold">Settings</h1>
               <IconButton
                  label={say({ vi: 'Đóng', en: 'Close' })}
                  onClick={() => useApp.setState({ view: 'workspace' })}
               >
                  <X />
               </IconButton>
            </div>
            <h3 className="mt-3 mb-0 text-2xs font-semibold tracking-[0.05em] text-muted-foreground uppercase">
               {say({ vi: 'Agent trên máy này', en: 'Agents on this computer' })}
            </h3>
            {agents.map(({ id, name, installed, version, install }) => {
               const account = accounts[id];
               const parts = !installed
                  ? []
                  : !account
                    ? [say({ vi: 'Đang kiểm tra…', en: 'Checking…' })]
                    : [
                         account.signedIn === null
                            ? say({
                                 vi: 'Đăng nhập: biết khi mở chat',
                                 en: 'Sign-in: known once a chat runs',
                              })
                            : account.signedIn
                              ? say({ vi: 'Đã đăng nhập', en: 'Signed in' })
                              : say({
                                   vi: `Chưa đăng nhập — chạy \`${id === 'antigravity' ? 'agy' : id}\` để đăng nhập`,
                                   en: `Not signed in — run \`${id === 'antigravity' ? 'agy' : id}\` to sign in`,
                                }),
                         ...(account.plan ? [account.plan] : []),
                         account.mcp
                            ? say({ vi: 'Flowie MCP đã cài', en: 'Flowie MCP set up' })
                            : say({ vi: 'Chưa cài Flowie MCP', en: 'Flowie MCP not set up' }),
                      ];
               return (
                  <div
                     key={id}
                     data-agent={id}
                     className={cn(
                        'group/agent flex items-center gap-3 rounded-[10px] border border-border px-3.5 py-3',
                        !installed && 'opacity-60'
                     )}
                  >
                     <AgentLogo agent={id} className="size-[22px]" />
                     <div className="min-w-0 flex-1">
                        <b>{name}</b>{' '}
                        {version && (
                           <span className="font-mono text-xs text-muted-foreground">
                              v{version}
                           </span>
                        )}
                        <div className="text-[12.5px] text-muted-foreground">
                           {installed ? (
                              parts.join(' · ')
                           ) : (
                              <>
                                 {say({ vi: 'Chưa cài', en: 'Not installed' })} ·{' '}
                                 <button
                                    type="button"
                                    className="underline"
                                    onClick={() => void api.app.openLink(install.url)}
                                 >
                                    {say({ vi: 'Hướng dẫn cài', en: 'How to install' })}
                                 </button>
                                 {install.command && (
                                    <>
                                       {' · '}
                                       <code className="font-mono">{install.command}</code>
                                    </>
                                 )}
                              </>
                           )}
                        </div>
                     </div>
                     {defaultAgent === id ? (
                        <span className="rounded-md bg-foreground/9 px-2 py-0.5 text-xs">
                           Default
                        </span>
                     ) : (
                        installed && (
                           <Button
                              className="h-7 opacity-0 group-hover/agent:opacity-100 focus:opacity-100"
                              onClick={() => void setDefaultAgent(id).catch(showProblem)}
                           >
                              {say({ vi: 'Đặt mặc định', en: 'Make default' })}
                           </Button>
                        )
                     )}
                  </div>
               );
            })}
            <h3 className="mt-3 mb-0 text-2xs font-semibold tracking-[0.05em] text-muted-foreground uppercase">
               Orchestration · Usage
            </h3>
            <p className="m-0 text-muted-foreground">
               {say({
                  vi: 'Điều phối nhiều agent (DTD-1678) và hạn mức sử dụng (DTD-1661) sẽ có ở các bước sau.',
                  en: 'Orchestration (DTD-1678) and usage limits (DTD-1661) come in later steps.',
               })}
            </p>
         </div>
      </div>
   );
}
