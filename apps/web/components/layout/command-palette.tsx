'use client';

import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import {
   Command,
   CommandEmpty,
   CommandGroup,
   CommandInput,
   CommandItem,
   CommandList,
} from '@/components/ui/command';
import { Issue } from '@/types/issues';
import { priorities } from '@/lib/priority-presentations';
import { status as allStatus } from '@/lib/status-presentations';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { useCreateIssueStore } from '@/store/create-issue-store';
import { useIssuesStore } from '@/store/issues-store';
import {
   Box,
   CalendarPlus,
   Check,
   CircleDot,
   Clipboard,
   ClipboardList,
   ClipboardType,
   Compass,
   ContactRound,
   FileText,
   GitBranch,
   Inbox,
   Layers,
   MessagesSquare,
   Link2,
   PackagePlus,
   SquarePen,
   Tags,
   Type,
   UserRound,
   UserRoundMinus,
   UserRoundPlus,
   Users,
} from 'lucide-react';
import { usePathname, useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { mergeHits } from '@/features/issues/search';
import { useIssueHits } from '@/features/search/use-issue-hits';
import { useModifierKey } from '@/features/shared/use-modifier-key';
import { toast } from 'sonner';
import { withBasePath } from '@/lib/base-path';
import { ADMIN_ONLY, settingsNav } from '@/components/layout/sidebar/nav-settings';
import { loadCurrentWorkspaceMembership } from '@/lib/workspaces';

/**
 * Window event that opens the palette from controls outside its tree, such as the sidebar search
 * button. The palette is mounted once per workspace layout, so one listener serves every page.
 * VI: Sự kiện window mở palette từ control nằm ngoài cây component của nó, ví dụ nút tìm kiếm
 * VI: ở sidebar. Palette chỉ mount một lần trong layout workspace nên một listener phục vụ mọi trang.
 */
const OPEN_EVENT = 'flowie:open-command-palette';

export const openCommandPalette = () => window.dispatchEvent(new Event(OPEN_EVENT));

// Typed matches stay short so the palette remains a launcher; /search covers full results.
// VI: Kết quả khi gõ được giới hạn để palette vẫn gọn; /search trả đầy đủ kết quả.
const MATCH_LIMIT = 8;

const ISSUE_VALUE = 'issue:';

type PaletteRoute =
   | 'root'
   | 'assign'
   | 'status'
   | 'priority'
   | 'labels'
   | 'project'
   | 'cycle'
   | 'release'
   | 'team'
   | 'due-date';

const dateValue = (date: Date) =>
   `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(
      date.getDate()
   ).padStart(2, '0')}`;

const formatCycleDateRange = (cycle: { startDate?: string | null; endDate?: string | null }) => {
   if (!cycle.startDate && !cycle.endDate) return 'No dates';
   return [cycle.startDate, cycle.endDate].filter(Boolean).join(' – ');
};

/** Small keyboard hint chips on the right of a command row. */
function Keys({ keys }: { keys: string[] }) {
   const modifier = useModifierKey();
   return (
      <span className="ml-auto flex items-center gap-1">
         {keys.map((key, index) => (
            <kbd
               key={index}
               className="min-w-5 h-5 px-1 inline-flex items-center justify-center rounded border bg-muted/50 text-[11px] text-muted-foreground font-sans"
            >
               {key === '⌘' ? modifier : key === '⌥' && modifier === 'Ctrl' ? 'Alt' : key}
            </kbd>
         ))}
      </span>
   );
}

/** ⌘K command palette — Linear-style, aware of the issue in context. */
export function CommandPalette() {
   const [open, setOpen] = useState(false);
   const [route, setRoute] = useState<PaletteRoute>('root');
   const [query, setQuery] = useState('');
   /** When true, the issue context chip was dismissed with ⌫. */
   const [contextCleared, setContextCleared] = useState(false);
   const [isAdmin, setIsAdmin] = useState(false);

   const pathname = usePathname();
   const router = useRouter();
   const {
      issues,
      members,
      labels,
      projects,
      cycles,
      releases,
      teams,
      updateIssueStatus,
      updateIssuePriority,
      updateIssueAssignee,
      addIssueLabel,
      removeIssueLabel,
      updateIssueProject,
      updateIssueDueDate,
      setIssueCycle,
      setIssueReleases,
      moveIssue,
      retryIssues,
   } = useIssuesStore();
   const { openModal } = useCreateIssueStore();

   const orgId = pathname.split('/')[1] || 'lndev-ui';

   const contextIssue = useMemo<Issue | undefined>(() => {
      const match = pathname.match(/^\/[^/]+\/issue\/([^/]+)/);
      if (!match) return undefined;
      return issues.find((issue) => issue.identifier === match[1]);
   }, [pathname, issues]);

   const issue = contextCleared ? undefined : contextIssue;

   const [selected, setSelected] = useState('');
   const reset = useCallback(() => {
      setSelected('');
      setRoute('root');
      setQuery('');
      setContextCleared(false);
   }, []);

   const close = useCallback(() => {
      setOpen(false);
      reset();
   }, [reset]);

   // ⌘K / Ctrl+K
   useEffect(() => {
      const onKeyDown = (event: KeyboardEvent) => {
         if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
            event.preventDefault();
            setOpen((value) => {
               if (value) reset();
               return !value;
            });
         }
      };
      const onOpen = () => setOpen(true);
      window.addEventListener('keydown', onKeyDown);
      window.addEventListener(OPEN_EVENT, onOpen);
      return () => {
         window.removeEventListener('keydown', onKeyDown);
         window.removeEventListener(OPEN_EVENT, onOpen);
      };
   }, [reset]);

   // Admin-only settings pages are hidden from members, as in the Settings sidebar; a failed
   // membership load hides them too. The API still enforces access on those pages.
   // VI: Trang settings chỉ dành cho admin bị ẩn với thành viên, giống sidebar Settings; tải
   // VI: membership lỗi cũng ẩn chúng. API vẫn kiểm tra quyền ở các trang đó.
   useEffect(() => {
      if (!open) return;
      let current = true;
      void loadCurrentWorkspaceMembership(orgId)
         .then((member) => {
            if (current) setIsAdmin(member.role !== 'MEMBER');
         })
         .catch(() => {
            if (current) setIsAdmin(false);
         });
      return () => {
         current = false;
      };
   }, [open, orgId]);

   const needle = query.trim().toLowerCase();
   // Loaded issues show at once; the server adds the rest of the workspace.
   // VI: Issue đã tải hiện ngay; máy chủ bổ sung phần còn lại của workspace.
   const { hits, searching, failed } = useIssueHits(
      open && route === 'root' ? query : '',
      MATCH_LIMIT
   );
   const issueMatches = useMemo(
      () =>
         needle
            ? mergeHits(
                 needle,
                 issues.filter(
                    (item) =>
                       item.identifier.toLowerCase().includes(needle) ||
                       item.title.toLowerCase().includes(needle)
                 ),
                 hits
              ).slice(0, MATCH_LIMIT)
            : [],
      [issues, needle, hits]
   );
   // The issue whose identifier was typed is selected, so Enter opens it.
   // VI: Issue đúng mã vừa gõ được chọn sẵn để Enter mở ngay.
   const exactId =
      issueMatches[0]?.identifier.toLowerCase() === needle ? issueMatches[0].id : undefined;
   useEffect(() => {
      if (exactId) setSelected(`${ISSUE_VALUE}${exactId}`);
   }, [exactId]);
   const projectMatches = useMemo(
      () =>
         needle
            ? projects
                 .filter((project) => project.name.toLowerCase().includes(needle))
                 .slice(0, MATCH_LIMIT)
            : [],
      [projects, needle]
   );

   const copy = useCallback(
      async (label: string, text: string) => {
         try {
            await navigator.clipboard.writeText(text);
            toast.success(`${label} copied to clipboard`);
         } catch {
            toast.error('Could not access the clipboard');
         }
         close();
      },
      [close]
   );

   const issueUrl = issue
      ? `${typeof window !== 'undefined' ? window.location.origin : ''}${withBasePath(`/${orgId}/issue/${issue.identifier}`)}`
      : '';
   const branchName = issue
      ? `${(members[0]?.name ?? 'user').toLowerCase()}/${issue.identifier.toLowerCase()}-${issue.title
           .toLowerCase()
           .replace(/[^a-z0-9]+/g, '-')
           .replace(/^-|-$/g, '')
           .slice(0, 40)}`
      : '';
   const dueDateOptions = useMemo(() => {
      const today = new Date();
      const tomorrow = new Date(today);
      tomorrow.setDate(tomorrow.getDate() + 1);
      const endOfWeek = new Date(today);
      endOfWeek.setDate(today.getDate() + ((7 - today.getDay()) % 7));
      const nextWeek = new Date(today);
      nextWeek.setDate(today.getDate() + 7);
      return [
         ['Today', dateValue(today)],
         ['Tomorrow', dateValue(tomorrow)],
         ['End of this week', dateValue(endOfWeek)],
         ['In one week', dateValue(nextWeek)],
      ] as const;
   }, []);

   const go = (path: string) => {
      router.push(`/${orgId}${path}`);
      close();
   };

   const input = (
      <div className="relative">
         <CommandInput
            autoFocus
            placeholder="Type a command or search…"
            value={query}
            onValueChange={setQuery}
            onKeyDown={(event) => {
               if (event.key === 'Escape' && route !== 'root') {
                  event.preventDefault();
                  event.stopPropagation();
                  setRoute('root');
                  setQuery('');
               }
               if (event.key === 'Backspace' && query === '' && route !== 'root') {
                  setRoute('root');
               }
            }}
         />
      </div>
   );

   return (
      <Dialog
         open={open}
         onOpenChange={(value) => {
            setOpen(value);
            if (!value) reset();
         }}
      >
         <DialogContent
            showCloseButton={false}
            className="overflow-hidden p-0 sm:max-w-2xl top-[22%] translate-y-0 gap-0"
         >
            <DialogTitle className="sr-only">Command menu</DialogTitle>
            <DialogDescription className="sr-only">Type a command or search</DialogDescription>
            <Command
               value={selected}
               onValueChange={setSelected}
               className="[&_[cmdk-group-heading]]:text-muted-foreground [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group]]:px-2 [&_[cmdk-item]]:px-2 [&_[cmdk-item]]:py-2.5"
            >
               {issue && (
                  <div className="flex items-center gap-1.5 px-3 pt-3 pb-1">
                     <span className="inline-flex items-center gap-1.5 max-w-full rounded-md bg-muted/70 border border-border/60 px-2 py-1 text-xs">
                        <span className="text-muted-foreground shrink-0">{issue.identifier} ⋅</span>
                        <span className="truncate">{issue.title}</span>
                        <button
                           tabIndex={-1}
                           onClick={() => setContextCleared(true)}
                           className="text-muted-foreground hover:text-foreground transition-colors shrink-0"
                           aria-label="Clear issue context"
                        >
                           ⌫
                        </button>
                     </span>
                  </div>
               )}
               {input}
               <CommandList className="max-h-96">
                  <CommandEmpty>No results found.</CommandEmpty>
                  {route === 'root' && (
                     <CommandGroup heading="Workspace search">
                        <CommandItem
                           value={`Search workspace ${query}`}
                           onSelect={() => go(`/search?q=${encodeURIComponent(query)}`)}
                        >
                           <FileText /> Search workspace for{' '}
                           {query || 'issues, documents, projects and members'}
                        </CommandItem>
                     </CommandGroup>
                  )}

                  {route === 'root' && issueMatches.length > 0 && (
                     <CommandGroup heading="Issues">
                        {issueMatches.map((match) => (
                           <CommandItem
                              key={match.id}
                              value={`${ISSUE_VALUE}${match.id}`}
                              // Already matched, some without accents: the typed text keeps every one, in this order.
                              // VI: Đã khớp sẵn, có kết quả tìm không dấu: chữ vừa gõ giữ lại tất cả, đúng thứ tự này.
                              keywords={[query]}
                              onSelect={() => go(`/issue/${match.identifier}`)}
                           >
                              <CircleDot className="text-muted-foreground" />
                              <span className="text-muted-foreground shrink-0">
                                 {match.identifier}
                              </span>
                              <span className="truncate">{match.title}</span>
                           </CommandItem>
                        ))}
                     </CommandGroup>
                  )}

                  {route === 'root' &&
                     needle &&
                     (searching || failed || issueMatches.length === 0) && (
                        <p role="status" className="px-4 py-2 text-sm text-muted-foreground">
                           {searching
                              ? 'Searching issues…'
                              : failed
                                ? 'Could not search issues.'
                                : 'No matching issues.'}
                        </p>
                     )}

                  {route === 'root' && projectMatches.length > 0 && (
                     <CommandGroup heading="Projects">
                        {projectMatches.map((project) => (
                           <CommandItem
                              key={project.id}
                              value={`project ${project.name} ${project.id}`}
                              onSelect={() => go(`/project/${project.id}/overview`)}
                           >
                              <Box className="text-muted-foreground" />
                              <span className="truncate">{project.name}</span>
                           </CommandItem>
                        ))}
                     </CommandGroup>
                  )}

                  {route === 'root' && needle && (
                     <CommandGroup heading="Settings">
                        {settingsNav.flatMap((group) =>
                           group.items
                              .filter((item) => isAdmin || !ADMIN_ONLY.has(item.url))
                              .map((item) => (
                                 <CommandItem
                                    key={item.url}
                                    value={`settings ${group.label} ${item.name} ${item.url}`}
                                    onSelect={() => go(item.url)}
                                 >
                                    <item.icon className="text-muted-foreground" />
                                    <span className="text-muted-foreground shrink-0">
                                       {group.label} ·
                                    </span>
                                    {item.name}
                                 </CommandItem>
                              ))
                        )}
                     </CommandGroup>
                  )}

                  {route === 'root' && issue && (
                     <>
                        <CommandGroup heading="Issue">
                           <CommandItem
                              onSelect={() => {
                                 setRoute('assign');
                                 setQuery('');
                              }}
                           >
                              <UserRoundPlus className="text-muted-foreground" />
                              Assign to…
                              <Keys keys={['A']} />
                           </CommandItem>
                           <CommandItem
                              onSelect={() => {
                                 void updateIssueAssignee(issue.id, null).then((updated) => {
                                    if (updated) {
                                       toast.success('Un-assigned');
                                       close();
                                    }
                                 });
                              }}
                           >
                              <UserRoundMinus className="text-muted-foreground" />
                              Un-assign from me
                              <Keys keys={['I']} />
                           </CommandItem>
                           <CommandItem
                              onSelect={() => {
                                 setRoute('status');
                                 setQuery('');
                              }}
                           >
                              <CircleDot className="text-muted-foreground" />
                              Change status…
                              <Keys keys={['S']} />
                           </CommandItem>
                           <CommandItem
                              onSelect={() => {
                                 setRoute('priority');
                                 setQuery('');
                              }}
                           >
                              <Layers className="text-muted-foreground" />
                              Set priority…
                              <Keys keys={['P']} />
                           </CommandItem>
                           <CommandItem
                              onSelect={() => {
                                 setRoute('project');
                                 setQuery('');
                              }}
                           >
                              <Box className="text-muted-foreground" />
                              Move to project…
                              <Keys keys={['⇧', 'P']} />
                           </CommandItem>
                           <CommandItem
                              onSelect={() => {
                                 setRoute('labels');
                                 setQuery('');
                              }}
                           >
                              <Tags className="text-muted-foreground" />
                              Change or add labels…
                              <Keys keys={['L']} />
                           </CommandItem>
                           <CommandItem
                              onSelect={() => {
                                 setRoute('cycle');
                                 setQuery('');
                              }}
                           >
                              <CircleDot className="text-muted-foreground" />
                              Move to cycle…
                              <Keys keys={['⇧', 'C']} />
                           </CommandItem>
                           <CommandItem
                              onSelect={() => {
                                 setRoute('release');
                                 setQuery('');
                              }}
                           >
                              <PackagePlus className="text-muted-foreground" />
                              Add to release…
                              <Keys keys={['⌥', 'R']} />
                           </CommandItem>
                           <CommandItem
                              onSelect={() => {
                                 setRoute('team');
                                 setQuery('');
                              }}
                           >
                              <Users className="text-muted-foreground" />
                              Move to a different team…
                              <Keys keys={['⌘', '⇧', 'M']} />
                           </CommandItem>
                           <CommandItem
                              onSelect={() => {
                                 setRoute('due-date');
                                 setQuery('');
                              }}
                           >
                              <CalendarPlus className="text-muted-foreground" />
                              Set due date…
                              <Keys keys={['⇧', 'D']} />
                           </CommandItem>
                        </CommandGroup>
                        <CommandGroup heading="Copy">
                           <CommandItem onSelect={() => copy('Issue ID', issue.identifier)}>
                              <Clipboard className="text-muted-foreground" />
                              Copy issue ID
                              <Keys keys={['⌘', '.']} />
                           </CommandItem>
                           <CommandItem onSelect={() => copy('Issue URL', issueUrl)}>
                              <Link2 className="text-muted-foreground" />
                              Copy issue URL
                              <Keys keys={['⌘', '⇧', ',']} />
                           </CommandItem>
                           <CommandItem onSelect={() => copy('Issue title', issue.title)}>
                              <Type className="text-muted-foreground" />
                              Copy issue title
                              <Keys keys={['⌘', '⇧', "'"]} />
                           </CommandItem>
                           <CommandItem
                              onSelect={() =>
                                 copy(
                                    'Title link',
                                    `[${issue.identifier}: ${issue.title}](${issueUrl})`
                                 )
                              }
                           >
                              <Link2 className="text-muted-foreground" />
                              Copy title as link
                              <Keys keys={['⌘', 'C']} />
                           </CommandItem>
                           <CommandItem
                              onSelect={() => copy('Description', issue.description || issue.title)}
                           >
                              <FileText className="text-muted-foreground" />
                              Copy issue description as Markdown
                           </CommandItem>
                           <CommandItem
                              onSelect={() =>
                                 copy(
                                    'Issue content',
                                    `# ${issue.identifier}: ${issue.title}\n\n${issue.description || ''}\n\n- Status: ${issue.status.name}\n- Priority: ${issue.priority.name}\n- Assignee: ${issue.assignee?.name ?? 'Unassigned'}`
                                 )
                              }
                           >
                              <ClipboardType className="text-muted-foreground" />
                              Copy issue content as Markdown
                              <Keys keys={['⌘', '⌥', 'C']} />
                           </CommandItem>
                           <CommandItem onSelect={() => copy('Branch name', branchName)}>
                              <GitBranch className="text-muted-foreground" />
                              Copy git branch name
                              <Keys keys={['⌘', '⇧', '.']} />
                           </CommandItem>
                           <CommandItem
                              onSelect={() =>
                                 copy(
                                    'Prompt',
                                    `Work on the following issue.\n\nIssue ${issue.identifier}: ${issue.title}\n${issue.description || ''}\nStatus: ${issue.status.name} — Priority: ${issue.priority.name}`
                                 )
                              }
                           >
                              <ClipboardList className="text-muted-foreground" />
                              Copy as prompt
                              <Keys keys={['⌘', '⌥', 'P']} />
                           </CommandItem>
                        </CommandGroup>
                     </>
                  )}

                  {route === 'root' && !issue && (
                     <>
                        <CommandGroup heading="Actions">
                           <CommandItem
                              onSelect={() => {
                                 openModal();
                                 close();
                              }}
                           >
                              <SquarePen className="text-muted-foreground" />
                              Create new issue
                              <Keys keys={['C']} />
                           </CommandItem>
                        </CommandGroup>
                        <CommandGroup heading="Go to">
                           <CommandItem onSelect={() => go('/inbox')}>
                              <Inbox className="text-muted-foreground" /> Inbox
                              <Keys keys={['G', 'I']} />
                           </CommandItem>
                           <CommandItem onSelect={() => go('/chat')}>
                              <MessagesSquare className="text-muted-foreground" /> Chat
                           </CommandItem>
                           <CommandItem onSelect={() => go('/my-issues')}>
                              <ClipboardList className="text-muted-foreground" /> My issues
                              <Keys keys={['G', 'M']} />
                           </CommandItem>
                           <CommandItem onSelect={() => go('/initiatives')}>
                              <Compass className="text-muted-foreground" /> Initiatives
                           </CommandItem>
                           <CommandItem onSelect={() => go('/projects')}>
                              <Box className="text-muted-foreground" /> Projects
                              <Keys keys={['G', 'P']} />
                           </CommandItem>
                           <CommandItem onSelect={() => go('/views')}>
                              <Layers className="text-muted-foreground" /> Views
                           </CommandItem>
                           <CommandItem onSelect={() => go('/teams')}>
                              <ContactRound className="text-muted-foreground" /> Teams
                           </CommandItem>
                           <CommandItem onSelect={() => go('/members')}>
                              <UserRound className="text-muted-foreground" /> Members
                           </CommandItem>
                           <CommandItem onSelect={() => go('/settings')}>
                              <FileText className="text-muted-foreground" /> Settings
                              <Keys keys={['G', 'S']} />
                           </CommandItem>
                        </CommandGroup>
                     </>
                  )}

                  {route === 'assign' && issue && (
                     <CommandGroup heading="Assign to…">
                        {members.slice(0, 12).map((user) => (
                           <CommandItem
                              key={user.id}
                              onSelect={() => {
                                 void updateIssueAssignee(issue.id, user).then((updated) => {
                                    if (updated) {
                                       toast.success(`Assigned to ${user.name}`);
                                       close();
                                    }
                                 });
                              }}
                           >
                              <Avatar className="size-5">
                                 <AvatarImage src={user.avatarUrl} alt={user.name} />
                                 <AvatarFallback className="text-[9px]">
                                    {user.name[0]}
                                 </AvatarFallback>
                              </Avatar>
                              {user.name}
                              {issue.assignee?.id === user.id && (
                                 <Check className="ml-auto size-4" />
                              )}
                           </CommandItem>
                        ))}
                     </CommandGroup>
                  )}

                  {route === 'status' && issue && (
                     <CommandGroup heading="Change status…">
                        {allStatus.map((candidate) => (
                           <CommandItem
                              key={candidate.id}
                              onSelect={() => {
                                 updateIssueStatus(issue.id, candidate);
                                 toast.success(`Status set to ${candidate.name}`);
                                 close();
                              }}
                           >
                              <candidate.icon />
                              {candidate.name}
                              {issue.status.id === candidate.id && (
                                 <Check className="ml-auto size-4" />
                              )}
                           </CommandItem>
                        ))}
                     </CommandGroup>
                  )}

                  {route === 'priority' && issue && (
                     <CommandGroup heading="Set priority…">
                        {priorities.map((candidate) => (
                           <CommandItem
                              key={candidate.id}
                              onSelect={() => {
                                 updateIssuePriority(issue.id, candidate);
                                 toast.success(`Priority set to ${candidate.name}`);
                                 close();
                              }}
                           >
                              <candidate.icon className="text-muted-foreground" />
                              {candidate.name}
                              {issue.priority.id === candidate.id && (
                                 <Check className="ml-auto size-4" />
                              )}
                           </CommandItem>
                        ))}
                     </CommandGroup>
                  )}

                  {route === 'labels' && issue && (
                     <CommandGroup heading="Change or add labels…">
                        {labels.map((label) => {
                           const active = issue.labels.some(
                              (candidate) => candidate.id === label.id
                           );
                           return (
                              <CommandItem
                                 key={label.id}
                                 onSelect={() => {
                                    void (
                                       active
                                          ? removeIssueLabel(issue.id, label.id)
                                          : addIssueLabel(issue.id, label)
                                    ).then((updated) => {
                                       if (updated) {
                                          toast.success(
                                             active
                                                ? `Label ${label.name} removed`
                                                : `Label ${label.name} added`
                                          );
                                       }
                                    });
                                 }}
                              >
                                 <span
                                    className="size-3 rounded-full"
                                    style={{ backgroundColor: label.color }}
                                 />
                                 {label.name}
                                 {active && <Check className="ml-auto size-4" />}
                              </CommandItem>
                           );
                        })}
                     </CommandGroup>
                  )}

                  {route === 'project' && issue && (
                     <CommandGroup heading="Move to project…">
                        <CommandItem
                           onSelect={() => {
                              void updateIssueProject(issue.id, undefined).then((updated) => {
                                 if (updated) {
                                    toast.success('Removed from project');
                                    close();
                                 }
                              });
                           }}
                        >
                           <Box className="text-muted-foreground" />
                           No project
                        </CommandItem>
                        {projects.map((project) => (
                           <CommandItem
                              key={project.id}
                              onSelect={() => {
                                 void updateIssueProject(issue.id, project).then((updated) => {
                                    if (updated) {
                                       toast.success(`Moved to ${project.name}`);
                                       close();
                                    }
                                 });
                              }}
                           >
                              <project.icon className="text-muted-foreground" />
                              {project.name}
                              {issue.project?.id === project.id && (
                                 <Check className="ml-auto size-4" />
                              )}
                           </CommandItem>
                        ))}
                     </CommandGroup>
                  )}

                  {route === 'cycle' && issue && (
                     <CommandGroup heading="Move to cycle…">
                        <CommandItem
                           onSelect={() => {
                              void setIssueCycle(issue.id, undefined).then((updated) => {
                                 if (updated) {
                                    toast.success('Removed from cycle');
                                    close();
                                 }
                              });
                           }}
                        >
                           <CircleDot className="text-muted-foreground" />
                           No cycle
                        </CommandItem>
                        {cycles.slice(0, 6).map((cycle) => (
                           <CommandItem
                              key={cycle.id}
                              onSelect={() => {
                                 void setIssueCycle(issue.id, cycle.id).then((updated) => {
                                    if (updated) {
                                       toast.success(`Moved to ${cycle.name}`);
                                       close();
                                    }
                                 });
                              }}
                           >
                              <CircleDot className="text-muted-foreground" />
                              {cycle.name}
                              <span className="text-xs text-muted-foreground ml-2">
                                 {formatCycleDateRange(cycle)}
                              </span>
                              {issue.cycleId === cycle.id && <Check className="ml-auto size-4" />}
                           </CommandItem>
                        ))}
                     </CommandGroup>
                  )}

                  {route === 'release' && issue && (
                     <CommandGroup heading="Add to release…">
                        <CommandItem
                           onSelect={() => {
                              void setIssueReleases(issue.id, []).then((updated) => {
                                 if (updated) {
                                    toast.success('Removed from releases');
                                    close();
                                 }
                              });
                           }}
                        >
                           <PackagePlus className="text-muted-foreground" />
                           No release
                        </CommandItem>
                        {releases.map((release) => {
                           const active = issue.releaseIds?.includes(release.id) ?? false;
                           return (
                              <CommandItem
                                 key={release.id}
                                 onSelect={() => {
                                    const next = active
                                       ? (issue.releaseIds ?? []).filter((id) => id !== release.id)
                                       : [...(issue.releaseIds ?? []), release.id];
                                    void setIssueReleases(issue.id, next).then((updated) => {
                                       if (updated) {
                                          toast.success(
                                             active
                                                ? `Removed from ${release.name}`
                                                : `Added to ${release.name}`
                                          );
                                          close();
                                       }
                                    });
                                 }}
                              >
                                 <PackagePlus className="text-muted-foreground" />
                                 {release.name}
                                 {release.version ? ` ${release.version}` : ''}
                                 {active && <Check className="ml-auto size-4" />}
                              </CommandItem>
                           );
                        })}
                     </CommandGroup>
                  )}

                  {route === 'team' && issue && (
                     <CommandGroup heading="Move to a different team…">
                        {teams
                           .filter((team) => team.id !== issue.teamId)
                           .map((team) => (
                              <CommandItem
                                 key={team.id}
                                 onSelect={() => {
                                    void moveIssue(issue.id, team.id)
                                       .then((moved) => {
                                          if (
                                             pathname.endsWith(`/issue/${issue.identifier}`) ||
                                             pathname.endsWith(`/issue/${issue.id}`)
                                          ) {
                                             router.replace(`/${orgId}/issue/${moved.identifier}`);
                                          } else {
                                             void retryIssues();
                                          }
                                          toast.success(`Moved as ${moved.identifier}`);
                                          close();
                                       })
                                       .catch((error) =>
                                          toast.error(
                                             error instanceof Error
                                                ? error.message
                                                : 'Could not move issue.'
                                          )
                                       );
                                 }}
                              >
                                 <span className="text-sm">{team.icon}</span>
                                 {team.name}
                              </CommandItem>
                           ))}
                     </CommandGroup>
                  )}

                  {route === 'due-date' && issue && (
                     <CommandGroup heading="Set due date…">
                        {dueDateOptions.map(([label, date]) => (
                           <CommandItem
                              key={label}
                              onSelect={() => {
                                 void updateIssueDueDate(issue.id, date).then((updated) => {
                                    if (updated) {
                                       toast.success(`Due date set to ${label.toLowerCase()}`);
                                       close();
                                    }
                                 });
                              }}
                           >
                              <CalendarPlus className="text-muted-foreground" />
                              {label}
                           </CommandItem>
                        ))}
                        <CommandItem
                           onSelect={() => {
                              void updateIssueDueDate(issue.id, undefined).then((updated) => {
                                 if (updated) {
                                    toast.success('Due date cleared');
                                    close();
                                 }
                              });
                           }}
                        >
                           <CalendarPlus className="text-muted-foreground" />
                           Clear due date
                        </CommandItem>
                     </CommandGroup>
                  )}
               </CommandList>
            </Command>
         </DialogContent>
      </Dialog>
   );
}
