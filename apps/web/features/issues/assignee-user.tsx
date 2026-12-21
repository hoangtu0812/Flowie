'use client';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import {
   DropdownMenu,
   DropdownMenuContent,
   DropdownMenuItem,
   DropdownMenuLabel,
   DropdownMenuSeparator,
   DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import type { User } from '@/types/users';
import { BotBadge } from '@/components/common/bot-badge';
import { canAssignExplicitly, isAssignable, isBot } from '@/lib/team-roles';
import { useIssuesStore } from '@/store/issues-store';
import {
   CheckIcon,
   ChevronDown,
   CircleUserRound,
   UserIcon,
   type LucideIcon,
} from 'lucide-react';
import { useState } from 'react';

/**
 * Presence dot colour for each `User.status`.
 * VI: Màu chấm trạng thái hiện diện cho từng `User.status`.
 */
const statusUserColors: Record<User['status'], string> = {
   online: '#00cc66',
   offline: '#969696',
   away: '#ffcc00',
};

interface AssigneeUserProps {
   user: User | null;
   /** Persists the choice when supplied; without it the control stays read-only. */
   issueId?: string;
   /**
    * Saves the choice instead of the issues store, for issues the store has not loaded (sub-issue
    * tree rows). VI: Lưu lựa chọn thay cho issues store, cho issue mà store chưa tải (hàng của cây
    * sub-issue).
    */
   onAssign?: (assignee: User | null) => Promise<unknown>;
   /**
    * Texts for another person field such as the reporter; defaults describe the assignee.
    * VI: Nhãn cho trường người khác như reporter; mặc định là nhãn của assignee.
    */
   labels?: { field: string; menu: string; empty: string };
   /**
    * Renders the trigger as a full property row aligned with the other labeled rows of the
    * properties panel: this field icon, the field label, then the person's avatar beside their
    * name. The presence dot is left out; it belongs to list avatars.
    * VI: Hiển thị nút chọn thành một dòng thuộc tính đầy đủ, thẳng cột với các dòng có nhãn khác
    * VI: của panel thuộc tính: icon của trường này, nhãn trường, rồi avatar cạnh tên người. Không
    * VI: có chấm trạng thái, vốn dành cho avatar ở danh sách.
    */
   rowIcon?: LucideIcon;
   /**
    * Team of the issue. When set, the default list hides that team's VIEWERs and GUESTs; the
    * "More" section lists its GUESTs for an explicit assignment, and BOTs get a badge. Leave it
    * unset for fields such as the reporter, which any member may hold.
    * VI: Team của issue. Khi có, danh sách mặc định ẩn VIEWER và GUEST của team đó; mục "More"
    * VI: liệt kê GUEST để gán đích danh, và BOT có badge. Để trống cho các trường như reporter,
    * VI: mà thành viên nào cũng giữ được.
    */
   teamId?: string | null;
}

const assigneeLabels = { field: 'Assignee', menu: 'Assign to...', empty: 'No assignee' };

export function AssigneeUser({
   user,
   issueId,
   onAssign,
   labels = assigneeLabels,
   rowIcon: RowIcon,
   teamId,
}: AssigneeUserProps) {
   const row = Boolean(RowIcon);
   const [open, setOpen] = useState(false);
   const [showGuests, setShowGuests] = useState(false);
   const [saving, setSaving] = useState(false);
   const { members: allMembers, updateIssueAssignee } = useIssuesStore();
   const members = allMembers.filter((member) => isAssignable(member.teamRoles, teamId));
   // Guests stay out of the default list but can be picked on purpose from "More"; VIEWERs are
   // never offered because the API refuses assigning them.
   // VI: Khách mời không nằm trong danh sách mặc định nhưng chọn đích danh được từ "More";
   // VI: VIEWER không bao giờ hiện vì API từ chối giao việc cho họ.
   const guests = allMembers.filter(
      (member) =>
         canAssignExplicitly(member.teamRoles, teamId) && !isAssignable(member.teamRoles, teamId)
   );

   const assign = async (nextAssignee: User | null) => {
      setOpen(false);
      if (!issueId || nextAssignee?.id === user?.id) return;
      setSaving(true);
      await (onAssign ? onAssign(nextAssignee) : updateIssueAssignee(issueId, nextAssignee));
      setSaving(false);
   };

   const renderAvatar = () => {
      if (row) {
         return user ? (
            <Avatar className="size-5 shrink-0">
               <AvatarImage src={user.avatarUrl} alt="" />
               <AvatarFallback className="text-[10px]">{user.name[0]}</AvatarFallback>
            </Avatar>
         ) : (
            <CircleUserRound className="size-5 shrink-0 text-muted-foreground" />
         );
      }
      if (user) {
         return (
            <Avatar className="size-6 shrink-0">
               <AvatarImage src={user.avatarUrl} alt={user.name} />
               <AvatarFallback>{user.name[0]}</AvatarFallback>
            </Avatar>
         );
      }
      return (
         <div className="size-6 flex items-center justify-center">
            <CircleUserRound className="size-5 text-zinc-600" />
         </div>
      );
   };

   // Without an issue the avatar is pure presentation — rendering a picker that
   // cannot save anything is what made this control look mocked.
   if (!issueId) {
      return <span className="relative w-fit block">{renderAvatar()}</span>;
   }

   return (
      <DropdownMenu
         open={open}
         onOpenChange={(next) => {
            setOpen(next);
            if (!next) setShowGuests(false);
         }}
      >
         <DropdownMenuTrigger asChild>
            <button
               aria-label={`${labels.field}: ${user?.name ?? labels.empty}`}
               type="button"
               className={
                  row
                     ? 'flex items-center gap-2 -ml-1 px-1 py-0.5 rounded-md text-left hover:bg-accent/50 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60'
                     : 'relative w-fit focus:outline-none disabled:opacity-60'
               }
               disabled={saving}
               onClick={(event) => event.stopPropagation()}
            >
               {RowIcon ? (
                  <>
                     <RowIcon className="size-4 shrink-0 text-muted-foreground" />
                     <span className="w-20 shrink-0 text-xs text-muted-foreground">
                        {labels.field}
                     </span>
                     <span className="flex min-w-0 flex-1 items-center gap-1.5">
                        {renderAvatar()}
                        <span className="truncate text-sm">{user?.name ?? labels.empty}</span>
                     </span>
                  </>
               ) : (
                  renderAvatar()
               )}
               {!row && user && (
                  <span
                     className="border-background absolute -end-0.5 -bottom-0.5 size-2.5 rounded-full border-2"
                     style={{ backgroundColor: statusUserColors[user.status] }}
                  >
                     <span className="sr-only">{user.status}</span>
                  </span>
               )}
            </button>
         </DropdownMenuTrigger>
         <DropdownMenuContent align="start" className="w-[206px]">
            <DropdownMenuLabel>{labels.menu}</DropdownMenuLabel>
            <DropdownMenuItem
               onClick={(event) => {
                  event.stopPropagation();
                  void assign(null);
               }}
            >
               <div className="flex items-center gap-2">
                  <UserIcon className="h-5 w-5" />
                  <span>{labels.empty}</span>
               </div>
               {!user && <CheckIcon className="ml-auto h-4 w-4" />}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            {members.map((member) => (
               <DropdownMenuItem
                  key={member.id}
                  onClick={(event) => {
                     event.stopPropagation();
                     void assign(member);
                  }}
               >
                  <div className="flex items-center gap-2 min-w-0">
                     <Avatar className="h-5 w-5">
                        <AvatarImage src={member.avatarUrl} alt={member.name} />
                        <AvatarFallback>{member.name[0]}</AvatarFallback>
                     </Avatar>
                     <span className="truncate">{member.name}</span>
                     {isBot(member.teamRoles, teamId) && <BotBadge />}
                  </div>
                  {user?.id === member.id && <CheckIcon className="ml-auto h-4 w-4 shrink-0" />}
               </DropdownMenuItem>
            ))}
            {members.length === 0 && guests.length === 0 && (
               <DropdownMenuItem disabled>No workspace members yet</DropdownMenuItem>
            )}
            {guests.length > 0 && (
               <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                     onSelect={(event) => {
                        event.preventDefault();
                        setShowGuests((shown) => !shown);
                     }}
                  >
                     <div className="flex items-center gap-2">
                        <ChevronDown
                           className={`h-4 w-4 transition-transform ${showGuests ? 'rotate-180' : ''}`}
                        />
                        <span>More</span>
                     </div>
                  </DropdownMenuItem>
                  {showGuests && (
                     <>
                        <DropdownMenuLabel>Guests (view only)</DropdownMenuLabel>
                        {guests.map((member) => (
                           <DropdownMenuItem
                              key={member.id}
                              onClick={(event) => {
                                 event.stopPropagation();
                                 void assign(member);
                              }}
                           >
                              <div className="flex min-w-0 items-center gap-2">
                                 <Avatar className="h-5 w-5">
                                    <AvatarImage src={member.avatarUrl} alt={member.name} />
                                    <AvatarFallback>{member.name[0]}</AvatarFallback>
                                 </Avatar>
                                 <span className="truncate">{member.name}</span>
                              </div>
                              {user?.id === member.id && (
                                 <CheckIcon className="ml-auto h-4 w-4 shrink-0" />
                              )}
                           </DropdownMenuItem>
                        ))}
                     </>
                  )}
               </>
            )}
         </DropdownMenuContent>
      </DropdownMenu>
   );
}
