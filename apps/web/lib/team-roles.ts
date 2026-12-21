/**
 * Team member roles (DTD-918, DTD-1832) and what each may do, mirroring
 * `app/modules/access/team_roles.py`. A role belongs to one team, so checks take the team id the
 * record lives in.
 * VI: Vai trò thành viên team (DTD-918, DTD-1832) và quyền của từng vai trò, khớp với
 * VI: `app/modules/access/team_roles.py`. Vai trò thuộc về một team nên các hàm kiểm tra nhận id
 * VI: team chứa bản ghi.
 */
export type TeamRole = 'LEAD' | 'MEMBER' | 'VIEWER' | 'GUEST' | 'BOT';
export type TeamRoles = Record<string, TeamRole>;

export const TEAM_ROLES: Array<{ value: TeamRole; label: string }> = [
   { value: 'MEMBER', label: 'Member' },
   { value: 'LEAD', label: 'Lead' },
   { value: 'VIEWER', label: 'Viewer' },
   { value: 'GUEST', label: 'Guest (view only)' },
   { value: 'BOT', label: 'Bot' },
];

/**
 * Whether the person belongs in the default assignee list of the team: everyone except its
 * VIEWERs and GUESTs. Without a team (or without role data) nobody is filtered.
 * VI: Người đó có nằm trong danh sách assign mặc định của team hay không: mọi người trừ VIEWER
 * VI: và GUEST của team. Không có team (hoặc không có dữ liệu vai trò) thì không lọc ai.
 */
export const isAssignable = (roles: TeamRoles | undefined, teamId?: string | null) => {
   const role = teamId ? roles?.[teamId] : undefined;
   return role !== 'VIEWER' && role !== 'GUEST';
};

/**
 * Whether the person may be picked explicitly from the "More" path: guests are allowed there,
 * while VIEWERs stay blocked by the API and never appear. Without a team nobody is filtered.
 * VI: Người đó có được chọn đích danh từ lối "More" hay không: khách mời được phép ở đó, còn
 * VI: VIEWER vẫn bị API chặn và không bao giờ hiện. Không có team thì không lọc ai.
 */
export const canAssignExplicitly = (roles: TeamRoles | undefined, teamId?: string | null) =>
   !teamId || roles?.[teamId] !== 'VIEWER';

/** Whether the person is a read-only GUEST in the team. VI: Người đó có phải GUEST chỉ xem của team không. */
export const isGuest = (roles: TeamRoles | undefined, teamId?: string | null) =>
   teamId ? roles?.[teamId] === 'GUEST' : false;

/**
 * Whether the person is a bot: BOT in the given team, or in any team when none is given.
 * VI: Người đó có phải bot không: BOT trong team được truyền vào, hoặc ở bất kỳ team nào khi không
 * VI: truyền team.
 */
export const isBot = (roles: TeamRoles | undefined, teamId?: string | null) =>
   teamId ? roles?.[teamId] === 'BOT' : Object.values(roles ?? {}).includes('BOT');
