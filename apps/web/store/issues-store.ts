import { loadCurrentUser } from '@/features/identity/current-user';
import type { TeamRoles } from '@/lib/team-roles';
import {
   issueQueryParams,
   type IssueQuery,
   type PageMetadata,
} from '@/features/issues/issue-query';
import { subGroupKey, unloadedByGroup, type GroupKey } from '@/features/issues/status-groups';
import type { BugFields } from '@/features/issues/bug-fields';
import { groupIssuesByStatus, Issue, IssueMilestone } from '@/types/issues';
import { LabelInterface, SubProjectLabel } from '@/types/labels';
import { priorities, Priority } from '@/lib/priority-presentations';
import { Project } from '@/types/projects';
import { presentationFor, Status, StatusCategory } from '@/lib/status-presentations';
import { User } from '@/types/users';
import {
   authenticatedFetch,
   loadCurrentWorkspace,
   workspaceSlugFromLocation,
} from '@/lib/workspaces';
import { ApiRequestError, responseData, responseEnvelope } from '@/lib/http';
import { loadJoinedWorkspaceTeams, type WorkspaceTeam } from '@/features/teams/team-types';
import { create } from 'zustand';
import { Box } from 'lucide-react';
import { toast } from 'sonner';
import type { SubIssueSort } from '@/features/manual-order/sub-issue-sort';

const api = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api/v1';

/** Shown when a timeline drag hits a newer version of the issue. VI: Báo khi kéo timeline gặp version mới hơn. */
export const RESCHEDULE_CONFLICT =
   'This issue changed since you loaded it. Reloaded the latest dates.';

declare module '@/types/issues' {
   interface Issue extends BugFields {
      version?: number;
      /**
       * API-only reference used by durable issue actions; never changes presentation.
       * VI: Tham chiếu chỉ dùng cho API trong thao tác issue bền vững; không đổi hiển thị.
       */
      teamId?: string;
      creatorId?: string;
      /** Reporter of the issue; the API falls back to the creator. VI: Reporter; API mặc định là người tạo. */
      reporter?: User;
      /** Saved sort rule of the sub-issue tree. VI: Quy tắc sort đã lưu của cây sub-issue. */
      subIssueSort?: SubIssueSort;
   }
}

type NativeIssue = BugFields & {
   manualOrder?: string;
   subIssueSort?: SubIssueSort;
   id: string;
   version: number;
   teamId: string | null;
   parentIssueId?: string | null;
   parent?: { id: string; identifier: string; title: string } | null;
   ancestors?: { id: string; identifier: string; title: string }[];
   subIssueCount?: number;
   completedSubIssueCount?: number;
   identifier: string;
   title: string;
   description?: string | null;
   secretUnlocked?: boolean;
   secretUnlockedUntil?: string | null;
   priority: 'NONE' | 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
   startDate?: string | null;
   targetDate?: string | null;
   estimatedEffort?: number | null;
   actualEffort?: number | null;
   dueDate?: string | null;
   createdAt: string;
   updatedAt: string;
   status: { id: string; name: string; color: string; category: string };
   creator?: { id: string; name: string; avatarUrl?: string | null };
   reporter?: { id: string; name: string; avatarUrl?: string | null };
   assignee?: {
      id: string;
      name: string;
      avatarUrl?: string | null;
      isOnline?: boolean;
      lastSeenAt?: string | null;
   } | null;
   project?: { id: string; name: string } | null;
   labelLinks?: { label: LabelInterface }[];
   subProjectLabels?: SubProjectLabel[];
   subProjectsInherited?: boolean;
   milestone?: IssueMilestone | null;
   cycleLinks?: { cycleId: string }[];
   releaseLinks?: { releaseId: string }[];
   subscribers?: { userId: string }[];
   favorites?: { userId: string }[];
   reminderAt?: string | null;
};

type NativeIssueStatus = {
   id: string;
   name: string;
   color: string;
   category: string;
};

type NativeIssueOptions = {
   statuses: NativeIssueStatus[];
   projects: Array<{ id: string; name: string; teamId?: string | null }>;
   members: Array<{
      id: string;
      name: string;
      email: string;
      avatarUrl?: string | null;
      isOnline?: boolean;
      lastSeenAt?: string | null;
      teamRoles?: TeamRoles;
   }>;
   labels: LabelInterface[];
   subProjectLabels?: SubProjectLabel[];
   milestones?: IssueMilestone[];
   cycles: Array<{
      id: string;
      teamId: string;
      name: string;
      status: string;
      startDate?: string | null;
      endDate?: string | null;
   }>;
   releases: Array<{
      id: string;
      name: string;
      version?: string | null;
      status?: string | null;
      targetDate?: string | null;
   }>;
};

type CreateIssuePayload = BugFields & {
   teamId?: string;
   title: string;
   description?: string;
   statusId?: string;
   projectId?: string;
   assigneeId?: string;
   priority?: NativeIssue['priority'];
   startDate?: string;
   targetDate?: string;
   estimatedEffort?: number;
   actualEffort?: number;
   dueDate?: string;
   labelIds?: string[];
};

export type IssueCycle = NativeIssueOptions['cycles'][number];

const normaliseStatusName = (value: string) => value.trim().toLowerCase();

const priorityId: Record<NativeIssue['priority'], string> = {
   NONE: 'no-priority',
   LOW: 'low',
   MEDIUM: 'medium',
   HIGH: 'high',
   URGENT: 'urgent',
};

const apiPriority: Record<string, NativeIssue['priority']> = {
   'no-priority': 'NONE',
   'low': 'LOW',
   'medium': 'MEDIUM',
   'high': 'HIGH',
   'urgent': 'URGENT',
};

function asStatus(native: NativeIssueStatus): Status {
   const category = native.category.toLowerCase() as StatusCategory;
   const presentation = presentationFor(native.name, native.category);
   return {
      ...presentation,
      id: native.id,
      name: native.name,
      color: native.color,
      category,
   };
}

function asIssue(native: NativeIssue): Issue {
   const liveStatus = asStatus(native.status);
   const priority =
      priorities.find((candidate) => candidate.id === priorityId[native.priority]) ?? priorities[0];
   const assignee = native.assignee
      ? {
           id: native.assignee.id,
           name: native.assignee.name,
           avatarUrl: native.assignee.avatarUrl ?? '',
           email: '',
           status: native.assignee.isOnline ? ('online' as const) : ('offline' as const),
           role: 'Member' as const,
           joinedDate: '',
           teamIds: [],
           timezone: 'UTC',
        }
      : null;
   return {
      issueType: native.issueType ?? 'TASK',
      severity: native.severity,
      environment: native.environment,
      reproductionSteps: native.reproductionSteps,
      expectedResult: native.expectedResult,
      actualResult: native.actualResult,
      id: native.id,
      teamId: native.teamId ?? undefined,
      version: native.version,
      parentIssueId: native.parentIssueId ?? undefined,
      parent: native.parent ?? undefined,
      // Only the lookup returns the parent chain; leaving the key out keeps a cached chain when a
      // later PATCH response replaces the row.
      // VI: Chỉ lookup trả chuỗi cha; không đặt key này để giữ chuỗi đã cache khi response PATCH
      // VI: sau đó thay dòng issue.
      ...(native.ancestors ? { ancestors: native.ancestors } : {}),
      subIssueCount: native.subIssueCount,
      completedSubIssueCount: native.completedSubIssueCount,
      creatorId: native.creator?.id,
      reporter: native.reporter
         ? {
              id: native.reporter.id,
              name: native.reporter.name,
              avatarUrl: native.reporter.avatarUrl ?? '',
              email: '',
              status: 'offline' as const,
              role: 'Member' as const,
              joinedDate: '',
              teamIds: [],
              timezone: 'UTC',
           }
         : undefined,
      identifier: native.identifier,
      title: native.title,
      description: native.description ?? '',
      secretUnlocked: native.secretUnlocked ?? false,
      secretUnlockedUntil: native.secretUnlockedUntil ?? null,
      status: liveStatus,
      assignee,
      priority,
      labels: (native.labelLinks ?? []).map(({ label }) => label),
      subProjectLabels: native.subProjectLabels ?? [],
      subProjectsInherited: native.subProjectsInherited ?? false,
      milestone: native.milestone ?? null,
      createdAt: native.createdAt,
      manualOrder: native.manualOrder,
      subIssueSort: native.subIssueSort ?? 'identifier-asc',
      cycleId: native.cycleLinks?.[0]?.cycleId ?? '',
      releaseIds: native.releaseLinks?.map((link) => link.releaseId) ?? [],
      project: native.project
         ? ({ id: native.project.id, name: native.project.name, icon: Box } as Project)
         : undefined,
      subissues: [],
      rank: native.updatedAt,
      startDate: native.startDate ?? undefined,
      targetDate: native.targetDate ?? undefined,
      estimatedEffort: native.estimatedEffort ?? undefined,
      actualEffort: native.actualEffort ?? undefined,
      dueDate: native.dueDate ?? undefined,
      isSubscribed: (native.subscribers?.length ?? 0) > 0,
      isFavorite: (native.favorites?.length ?? 0) > 0,
      reminderAt: native.reminderAt ?? undefined,
   };
}

function asMember(native: NativeIssueOptions['members'][number]): User {
   return {
      id: native.id,
      name: native.name,
      avatarUrl: native.avatarUrl ?? '',
      email: native.email,
      status: native.isOnline ? 'online' : 'offline',
      role: 'Member',
      joinedDate: '',
      teamIds: [],
      timezone: 'UTC',
      teamRoles: native.teamRoles,
   };
}

function asProjectOption(native: NativeIssueOptions['projects'][number]): Project {
   return { id: native.id, name: native.name, icon: Box, teamId: native.teamId ?? '' } as Project;
}

interface FilterOptions {
   status?: string[];
   assignee?: string[];
   priority?: string[];
   labels?: string[];
   project?: string[];
   cycle?: string[];
   statusType?: string[];
}

let issueLoadEpoch = 0;

/** What a page of `query` leaves unloaded in each group. VI: Số issue chưa tải của từng nhóm sau một trang của `query`. */
const unloadedAfter = (query: URLSearchParams, meta: PageMetadata | undefined, issues: Issue[]) =>
   unloadedByGroup(
      meta?.groupTotals,
      issues,
      (query.get('group') ?? 'none') as GroupKey,
      (query.get('subGroup') ?? undefined) as GroupKey | undefined
   );

interface IssuesState {
   // Data
   issues: Issue[];
   statuses: Status[];
   members: User[];
   teams: WorkspaceTeam[];
   projects: Project[];
   labels: LabelInterface[];
   /** Sub projects of every readable project, each with its projectId. VI: Sub project của mọi dự án đọc được, kèm projectId. */
   subProjectLabels: SubProjectLabel[];
   /** Milestones of every readable project, each with its projectId. VI: Milestone của mọi dự án đọc được, kèm projectId. */
   milestones: IssueMilestone[];
   cycles: IssueCycle[];
   releases: NativeIssueOptions['releases'];
   issuesByStatus: Record<string, Issue[]>;
   workspaceId?: string;
   loading: boolean;
   error?: string;
   loadScope?: string;
   issueMutationEpoch: number;
   detailReference?: string;
   lastQuery?: IssueQuery;
   lastTeamReference?: string;
   retryIssues: () => Promise<void>;
   accountId?: string;
   page?: PageMetadata;
   pageQuery?: string;
   pageError?: string;
   loadingMore: boolean;
   loadMore: () => Promise<void>;
   /** Matching issues not loaded yet, by group and sub-group. VI: Số issue khớp chưa tải, theo nhóm và sub-group. */
   unloaded: Record<string, number>;
   statusCursors: Record<string, string | null>;
   loadingStatuses: string[];
   /** Loads the next page of one status. VI: Tải trang tiếp theo của một status. */
   loadStatus: (statusId: string) => Promise<void>;
   loadIssue: (reference: string) => Promise<void>;
   loadIssues: (teamIdentifier?: string, options?: IssueQuery) => Promise<void>;

   //
   getAllIssues: () => Issue[];

   // Actions
   addIssue: (issue: Issue) => void;
   updateIssue: (id: string, updatedIssue: Partial<Issue>) => void;
   deleteIssue: (id: string) => void;

   // Filters
   filterByAssignee: (userId: string | null) => Issue[];
   filterByLabel: (labelId: string) => Issue[];
   filterByProject: (projectId: string) => Issue[];
   filterByCycle: (cycleId: string) => Issue[];
   searchIssues: (query: string) => Issue[];
   filterIssues: (filters: FilterOptions) => Issue[];

   // Status management
   updateIssueStatus: (issueId: string, newStatus: Status) => Promise<boolean>;

   // Priority management
   updateIssuePriority: (issueId: string, newPriority: Priority) => Promise<boolean>;

   // Assignee management
   updateIssueAssignee: (issueId: string, newAssignee: User | null) => Promise<boolean>;

   // Labels management
   addIssueLabel: (issueId: string, label: LabelInterface) => Promise<boolean>;
   removeIssueLabel: (issueId: string, labelId: string) => Promise<boolean>;
   replaceIssueLabels: (issueId: string, labels: LabelInterface[]) => Promise<boolean>;
   /** Replaces the issue's sub projects; the API refuses ids of another project. VI: Thay sub project của issue; API từ chối id của dự án khác. */
   /**
    * Sets the issue's own sub projects (making it independent), or with null makes it inherit its
    * parent's again.
    * VI: Gán sub project riêng cho issue (thành độc lập), hoặc truyền null để kế thừa lại từ parent.
    */
   updateIssueSubProjects: (issueId: string, subProjectLabelIds: string[] | null) => Promise<Issue>;
   /** Sets or clears (null) the milestone; the API refuses another project's one. VI: Đặt hoặc gỡ (null) milestone; API từ chối milestone của dự án khác. */
   updateIssueMilestone: (issueId: string, milestoneId: string | null) => Promise<Issue>;

   // Project management
   updateIssueProject: (issueId: string, newProject: Project | undefined) => Promise<boolean>;

   // Date management
   /**
    * With `expectedVersion` (timeline drags) a stale version is refused; the store then reloads the
    * issue so its bar shows the current dates. VI: Có `expectedVersion` (kéo trên timeline) thì
    * version cũ bị từ chối; store tải lại issue để thanh hiện đúng ngày hiện tại.
    */
   updateIssueSchedule: (
      issueId: string,
      schedule: { startDate?: string; targetDate?: string; expectedVersion?: number }
   ) => Promise<boolean>;
   updateIssueSubIssueSort: (issueId: string, sort: SubIssueSort) => Promise<boolean>;
   updateIssueEffort: (
      issueId: string,
      effort: { estimatedEffort?: number; actualEffort?: number }
   ) => Promise<boolean>;
   updateIssueDueDate: (issueId: string, dueDate: string | undefined) => Promise<boolean>;

   // Advanced issue actions
   createIssue: (payload: CreateIssuePayload) => Promise<Issue>;
   updateIssueBug: (issueId: string, fields: BugFields) => Promise<Issue>;
   /** Null resets the reporter to the creator. VI: Null đưa reporter về người tạo. */
   updateIssueReporter: (issueId: string, reporterId: string | null) => Promise<Issue>;
   updateIssueTitle: (issueId: string, title: string) => Promise<Issue>;
   updateIssueDescription: (issueId: string, description: string) => Promise<Issue>;
   /** Reloads one issue after verifying or expiring the secret-block unlock window. */
   /** VI: Tải lại một issue sau khi xác minh hoặc hết hạn phiên mở khóa khối bí mật. */
   refreshIssue: (issueId: string) => Promise<Issue>;
   setIssueParent: (issueId: string, parentIssueId: string | null) => Promise<Issue>;
   moveIssue: (issueId: string, teamId: string | null, projectId?: string) => Promise<Issue>;
   classifyIssue: (
      issueId: string,
      resolution: 'DUPLICATE' | 'WONT_FIX',
      duplicateOfIdentifier?: string
   ) => Promise<Issue>;
   convertIssueToComment: (issueId: string, targetIdentifier: string) => Promise<void>;
   archiveIssue: (issueId: string, includeSubIssues?: boolean) => Promise<void>;

   // Personal issue state
   updateIssueSubscription: (issueId: string, subscribed: boolean) => Promise<boolean>;
   updateIssueFavorite: (issueId: string, favorited: boolean) => Promise<boolean>;
   setIssueReminder: (issueId: string, remindAt: string | undefined) => Promise<boolean>;
   setIssueCycle: (issueId: string, cycleId: string | undefined) => Promise<boolean>;
   setIssueReleases: (issueId: string, releaseIds: string[]) => Promise<boolean>;

   // Utility functions
   getIssueById: (id: string) => Issue | undefined;
}

/** A failed next page keeps the list, unless access to it was lost. VI: Tải trang sau lỗi thì giữ danh sách, trừ khi đã mất quyền. */
function pageFailure(reason: unknown): Partial<IssuesState> {
   const message = reason instanceof Error ? reason.message : 'Could not load more issues.';
   if (!(reason instanceof ApiRequestError && [401, 403].includes(reason.status)))
      return { pageError: message };
   return {
      issues: [],
      issuesByStatus: {},
      page: undefined,
      unloaded: {},
      statuses: [],
      members: [],
      projects: [],
      teams: [],
      cycles: [],
      labels: [],
      releases: [],
      error: message,
   };
}

export const useIssuesStore = create<IssuesState>((set, get) => ({
   // Initial state
   issues: [],
   statuses: [],
   members: [],
   teams: [],
   projects: [],
   labels: [],
   subProjectLabels: [],
   milestones: [],
   cycles: [],
   releases: [],
   issuesByStatus: {},
   workspaceId: undefined,
   loading: false,
   issueMutationEpoch: 0,
   retryIssues: () => {
      const state = get();
      return state.detailReference
         ? state.loadIssue(state.detailReference)
         : state.loadIssues(state.lastTeamReference, state.lastQuery);
   },
   loadingMore: false,
   unloaded: {},
   statusCursors: {},
   loadingStatuses: [],
   loadIssues: async (teamIdentifier?: string, queryOptions: IssueQuery = {}) => {
      const epoch = ++issueLoadEpoch;
      set({
         lastQuery: queryOptions,
         lastTeamReference: teamIdentifier,
         detailReference: undefined,
         loadingStatuses: [],
      });
      const queryScope = `${workspaceSlugFromLocation() ?? ''}/${teamIdentifier ?? '*'}/${JSON.stringify(queryOptions)}`;
      const scope = `${get().accountId ?? ''}/${queryScope}`;
      const empty = {
         issues: [],
         statuses: [],
         members: [],
         teams: [],
         projects: [],
         labels: [],
         subProjectLabels: [],
         milestones: [],
         cycles: [],
         releases: [],
         issuesByStatus: {},
         workspaceId: undefined,
         page: undefined,
         pageQuery: undefined,
         pageError: undefined,
         loadingMore: false,
         unloaded: {},
         statusCursors: {},
      };
      set({
         ...(get().loadScope === scope ? {} : empty),
         loadScope: scope,
         loading: true,
         error: undefined,
      });
      try {
         const [workspace, account] = await Promise.all([
            loadCurrentWorkspace(),
            loadCurrentUser(),
         ]);
         if (epoch !== issueLoadEpoch) return;
         const actualScope = `${account.id}/${queryScope}`;
         if (get().loadScope !== actualScope)
            set({ ...empty, accountId: account.id, loadScope: actualScope, loading: true });
         const query = issueQueryParams(queryOptions);
         query.set('workspaceId', workspace.id);
         const joinedWorkspaceTeams = await loadJoinedWorkspaceTeams();
         if (teamIdentifier) {
            const team = joinedWorkspaceTeams.teams.find(
               (candidate) =>
                  candidate.id === teamIdentifier || candidate.identifier === teamIdentifier
            );
            if (!team) throw new Error('This team is not available to the current account.');
            query.set('teamId', team.id);
         }
         const [issuesPayload, options] = await Promise.all([
            authenticatedFetch(`${api}/issues?${query}`).then((response) =>
               responseEnvelope<NativeIssue[], PageMetadata>(response, 'Could not load issues.')
            ),
            authenticatedFetch(`${api}/issues/options?${query}`).then((response) =>
               responseData<NativeIssueOptions>(response, 'Could not load issue options.')
            ),
         ]);
         if (epoch !== issueLoadEpoch) return;
         const issues = issuesPayload.data.map(asIssue);
         set({
            workspaceId: workspace.id,
            page: issuesPayload.meta,
            pageQuery: query.toString(),
            pageError: undefined,
            unloaded: unloadedAfter(query, issuesPayload.meta, issues),
            statusCursors: {},
            issues,
            statuses: options.statuses.map(asStatus),
            members: options.members.map(asMember),
            teams: joinedWorkspaceTeams.teams,
            projects: options.projects.map(asProjectOption),
            labels: options.labels,
            subProjectLabels: options.subProjectLabels ?? [],
            milestones: options.milestones ?? [],
            cycles: options.cycles ?? [],
            releases: options.releases ?? [],
            issuesByStatus: groupIssuesByStatus(issues),
            loading: false,
         });
      } catch (caught) {
         if (epoch !== issueLoadEpoch) return;
         const lostAccess = caught instanceof ApiRequestError && [401, 403].includes(caught.status);
         set({
            ...(lostAccess ? empty : {}),
            loading: false,
            error:
               caught instanceof Error
                  ? caught.message
                  : 'Could not load issues. Check the connection and retry.',
         });
      }
   },

   loadMore: async () => {
      const state = get();
      if (state.loading || state.loadingMore || !state.page?.nextCursor || !state.pageQuery) return;
      const epoch = issueLoadEpoch;
      set({ loadingMore: true, pageError: undefined });
      try {
         const query = new URLSearchParams(state.pageQuery);
         query.set('cursor', state.page.nextCursor);
         const payload = await responseEnvelope<NativeIssue[], PageMetadata>(
            await authenticatedFetch(`${api}/issues?${query}`)
         );
         if (epoch !== issueLoadEpoch) return;
         const existing = new Map(get().issues.map((issue) => [issue.id, issue]));
         payload.data.map(asIssue).forEach((issue) => existing.set(issue.id, issue));
         const issues = [...existing.values()];
         set({
            issues,
            issuesByStatus: groupIssuesByStatus(issues),
            page: payload.meta,
            unloaded: unloadedAfter(query, payload.meta, issues),
            loadingMore: false,
         });
      } catch (reason) {
         if (epoch === issueLoadEpoch) set({ loadingMore: false, ...pageFailure(reason) });
      }
   },
   loadStatus: async (statusId) => {
      const { loading, pageQuery, unloaded, loadingStatuses, statusCursors } = get();
      if (loading || !pageQuery || !unloaded[statusId] || loadingStatuses.includes(statusId))
         return;
      const epoch = issueLoadEpoch;
      set({ loadingStatuses: [...loadingStatuses, statusId], pageError: undefined });
      const done = () => ({
         loadingStatuses: get().loadingStatuses.filter((id) => id !== statusId),
      });
      try {
         const query = new URLSearchParams(pageQuery);
         const filters = JSON.parse(query.get('filters') ?? '[]') as unknown[];
         const only = { columnId: 'status', type: 'option', operator: 'is', values: [statusId] };
         query.set('filters', JSON.stringify([...filters, only]));
         const cursor = statusCursors[statusId];
         if (cursor) query.set('cursor', cursor);
         const { data, meta } = await responseEnvelope<NativeIssue[], PageMetadata>(
            await authenticatedFetch(`${api}/issues?${query}`)
         );
         if (epoch !== issueLoadEpoch) return;
         const state = get();
         const existing = new Map(state.issues.map((issue) => [issue.id, issue]));
         data.map(asIssue).forEach((issue) => existing.set(issue.id, issue));
         const issues = [...existing.values()];
         const nextCursor = meta?.nextCursor ?? null;
         const next = Object.fromEntries(
            Object.entries(state.unloaded).filter(
               ([key]) => key !== statusId && !key.startsWith(subGroupKey(statusId, ''))
            )
         );
         if (nextCursor)
            Object.assign(
               next,
               unloadedAfter(
                  query,
                  meta,
                  issues.filter((issue) => issue.status.id === statusId)
               )
            );
         set({
            ...done(),
            issues,
            issuesByStatus: groupIssuesByStatus(issues),
            unloaded: next,
            statusCursors: { ...state.statusCursors, [statusId]: nextCursor },
            // Every group is complete, so the list has no next page left to offer.
            // VI: Mọi nhóm đã đủ nên danh sách không còn trang tiếp theo.
            ...(state.page && !Object.keys(next).length
               ? { page: { ...state.page, nextCursor: null } }
               : {}),
         });
         // The first pages of a status may hold only issues the list already has; go on to new ones.
         // VI: Các trang đầu của một status có thể chỉ gồm issue danh sách đã có; đi tiếp tới issue mới.
         if (nextCursor && issues.length === state.issues.length) await get().loadStatus(statusId);
      } catch (reason) {
         if (epoch === issueLoadEpoch) set({ ...done(), ...pageFailure(reason) });
      }
   },
   loadIssue: async (reference) => {
      const epoch = ++issueLoadEpoch;
      set({ detailReference: reference });
      set({
         loading: true,
         error: undefined,
         page: undefined,
         pageQuery: undefined,
         loadingMore: false,
         unloaded: {},
         loadingStatuses: [],
      });
      try {
         const [workspace, account] = await Promise.all([
            loadCurrentWorkspace(),
            loadCurrentUser(),
         ]);
         if (epoch !== issueLoadEpoch) return;
         if (get().accountId !== account.id || get().workspaceId !== workspace.id)
            set({ issues: [], issuesByStatus: {} });
         const native = await responseData<NativeIssue>(
            await authenticatedFetch(
               `${api}/issues/lookup/${encodeURIComponent(reference)}?${new URLSearchParams({ workspaceId: workspace.id })}`
            )
         );
         const [options, joined] = await Promise.all([
            authenticatedFetch(
               `${api}/issues/options?${new URLSearchParams({ workspaceId: workspace.id, allProjects: 'true', ...(native.teamId ? { teamId: native.teamId } : { noTeam: 'true' }) })}`
            ).then(responseData<NativeIssueOptions>),
            loadJoinedWorkspaceTeams(),
         ]);
         if (epoch !== issueLoadEpoch) return;
         const issue = asIssue(native);
         const cached = get().issues;
         const issues = cached.some((item) => item.id === issue.id)
            ? cached.map((item) => (item.id === issue.id ? issue : item))
            : [...cached, issue];
         set({
            issues,
            issuesByStatus: groupIssuesByStatus(issues),
            workspaceId: workspace.id,
            accountId: account.id,
            loadScope: `${account.id}/${workspace.slug}/detail/${reference}`,
            teams: joined.teams,
            statuses: options.statuses.map(asStatus),
            members: options.members.map(asMember),
            projects: options.projects.map(asProjectOption),
            labels: options.labels,
            subProjectLabels: options.subProjectLabels ?? [],
            milestones: options.milestones ?? [],
            cycles: options.cycles,
            releases: options.releases,
            loading: false,
         });
      } catch (reason) {
         if (epoch === issueLoadEpoch)
            set({
               loading: false,
               issues: [],
               issuesByStatus: {},
               // A missing issue is an answer, not a failure to retry; the page explains it.
               // VI: Issue không tồn tại là câu trả lời, không phải lỗi để thử lại; trang tự giải thích.
               error:
                  reason instanceof ApiRequestError && reason.status === 404
                     ? undefined
                     : reason instanceof Error
                       ? reason.message
                       : 'Could not load issue.',
            });
      }
   },

   //
   getAllIssues: () => get().issues,

   // Actions
   addIssue: (issue: Issue) => {
      set((state) => {
         const newIssues = [...state.issues, issue];
         return {
            issueMutationEpoch: state.issueMutationEpoch + 1,
            issues: newIssues,
            issuesByStatus: groupIssuesByStatus(newIssues),
         };
      });
   },

   updateIssue: (id: string, updatedIssue: Partial<Issue>) => {
      set((state) => {
         const newIssues = state.issues.map((issue) =>
            issue.id === id ? { ...issue, ...updatedIssue } : issue
         );

         return {
            issueMutationEpoch: state.issueMutationEpoch + 1,
            issues: newIssues,
            issuesByStatus: groupIssuesByStatus(newIssues),
         };
      });
   },

   deleteIssue: (id: string) => {
      set((state) => {
         const newIssues = state.issues.filter((issue) => issue.id !== id);
         return {
            issueMutationEpoch: state.issueMutationEpoch + 1,
            issues: newIssues,
            issuesByStatus: groupIssuesByStatus(newIssues),
         };
      });
   },

   // Filters
   filterByAssignee: (userId: string | null) => {
      if (userId === null) {
         return get().issues.filter((issue) => issue.assignee === null);
      }
      return get().issues.filter((issue) => issue.assignee?.id === userId);
   },

   filterByLabel: (labelId: string) => {
      return get().issues.filter((issue) => issue.labels.some((label) => label.id === labelId));
   },

   filterByProject: (projectId: string) => {
      return get().issues.filter((issue) => issue.project?.id === projectId);
   },

   filterByCycle: (cycleId: string) => {
      return get().issues.filter((issue) => issue.cycleId === cycleId);
   },

   searchIssues: (query: string) => {
      const lowerCaseQuery = query.toLowerCase();
      return get().issues.filter(
         (issue) =>
            issue.title.toLowerCase().includes(lowerCaseQuery) ||
            issue.identifier.toLowerCase().includes(lowerCaseQuery)
      );
   },

   filterIssues: (filters: FilterOptions) => {
      let filteredIssues = get().issues;

      // Filter by status
      if (filters.status && filters.status.length > 0) {
         filteredIssues = filteredIssues.filter((issue) =>
            filters.status!.includes(issue.status.id)
         );
      }

      // Filter by assignee
      if (filters.assignee && filters.assignee.length > 0) {
         filteredIssues = filteredIssues.filter((issue) => {
            if (filters.assignee!.includes('unassigned')) {
               // If 'unassigned' is selected and the issue has no assignee
               if (issue.assignee === null) {
                  return true;
               }
            }
            // Check if the issue's assignee is in the selected assignees
            return issue.assignee && filters.assignee!.includes(issue.assignee.id);
         });
      }

      // Filter by priority
      if (filters.priority && filters.priority.length > 0) {
         filteredIssues = filteredIssues.filter((issue) =>
            filters.priority!.includes(issue.priority.id)
         );
      }

      // Filter by labels
      if (filters.labels && filters.labels.length > 0) {
         filteredIssues = filteredIssues.filter((issue) =>
            issue.labels.some((label) => filters.labels!.includes(label.id))
         );
      }

      // Filter by project
      if (filters.project && filters.project.length > 0) {
         filteredIssues = filteredIssues.filter(
            (issue) => issue.project && filters.project!.includes(issue.project.id)
         );
      }

      // Filter by cycle ('no-cycle' matches issues outside any cycle)
      if (filters.cycle && filters.cycle.length > 0) {
         filteredIssues = filteredIssues.filter((issue) => {
            if (filters.cycle!.includes('no-cycle') && issue.cycleId === '') {
               return true;
            }
            return filters.cycle!.includes(issue.cycleId);
         });
      }

      // Filter by status type (status category)
      if (filters.statusType && filters.statusType.length > 0) {
         filteredIssues = filteredIssues.filter((issue) =>
            filters.statusType!.includes(issue.status.category)
         );
      }

      return filteredIssues;
   },

   // Status management
   updateIssueStatus: async (issueId: string, newStatus: Status) => {
      try {
         const issue = get().getIssueById(issueId);
         const workspaceId = get().workspaceId ?? (await loadCurrentWorkspace()).id;
         const liveStatus = get().statuses.find(
            (candidate) =>
               normaliseStatusName(candidate.name) === normaliseStatusName(newStatus.name)
         );
         if (!issue || !liveStatus) {
            toast.error('This issue status is not ready yet.');
            return false;
         }
         const response = await authenticatedFetch(
            `${api}/issues/${issue.id}?${new URLSearchParams({ workspaceId })}`,
            {
               method: 'PATCH',
               headers: { 'content-type': 'application/json' },
               body: JSON.stringify({ statusId: liveStatus.id }),
            }
         );
         if (!response.ok) {
            const payload = (await response.json().catch(() => null)) as {
               message?: string;
            } | null;
            throw new Error(payload?.message ?? 'Could not update issue status.');
         }
         const payload = (await response.json()) as { data: NativeIssue };
         const updatedIssue = asIssue(payload.data);
         set((state) => {
            const issues = state.issues.map((candidate) =>
               candidate.id === issueId ? updatedIssue : candidate
            );
            return { issues, issuesByStatus: groupIssuesByStatus(issues) };
         });
         return true;
      } catch (error) {
         toast.error(error instanceof Error ? error.message : 'Could not update issue status.');
         return false;
      }
   },

   // Priority management
   updateIssuePriority: async (issueId: string, newPriority: Priority) => {
      try {
         const issue = get().getIssueById(issueId);
         const workspaceId = get().workspaceId ?? (await loadCurrentWorkspace()).id;
         const priority = apiPriority[newPriority.id];
         if (!issue || !priority) {
            toast.error('This issue priority is not ready yet.');
            return false;
         }
         const response = await authenticatedFetch(
            `${api}/issues/${issue.id}?${new URLSearchParams({ workspaceId })}`,
            {
               method: 'PATCH',
               headers: { 'content-type': 'application/json' },
               body: JSON.stringify({ priority }),
            }
         );
         if (!response.ok) {
            const payload = (await response.json().catch(() => null)) as {
               message?: string;
            } | null;
            throw new Error(payload?.message ?? 'Could not update issue priority.');
         }
         const payload = (await response.json()) as { data: NativeIssue };
         const updatedIssue = asIssue(payload.data);
         set((state) => {
            const issues = state.issues.map((candidate) =>
               candidate.id === issueId ? updatedIssue : candidate
            );
            return { issues, issuesByStatus: groupIssuesByStatus(issues) };
         });
         return true;
      } catch (error) {
         toast.error(error instanceof Error ? error.message : 'Could not update issue priority.');
         return false;
      }
   },

   // Assignee management
   updateIssueAssignee: async (issueId: string, newAssignee: User | null) => {
      try {
         const issue = get().getIssueById(issueId);
         const workspaceId = get().workspaceId ?? (await loadCurrentWorkspace()).id;
         if (!issue) {
            toast.error('This issue is not ready yet.');
            return false;
         }
         const response = await authenticatedFetch(
            `${api}/issues/${issue.id}?${new URLSearchParams({ workspaceId })}`,
            {
               method: 'PATCH',
               headers: { 'content-type': 'application/json' },
               body: JSON.stringify({ assigneeId: newAssignee?.id ?? null }),
            }
         );
         if (!response.ok) {
            const payload = (await response.json().catch(() => null)) as {
               message?: string;
            } | null;
            throw new Error(payload?.message ?? 'Could not update issue assignee.');
         }
         const payload = (await response.json()) as { data: NativeIssue };
         const updatedIssue = asIssue(payload.data);
         set((state) => {
            const issues = state.issues.map((candidate) =>
               candidate.id === issueId ? updatedIssue : candidate
            );
            return { issues, issuesByStatus: groupIssuesByStatus(issues) };
         });
         return true;
      } catch (error) {
         toast.error(error instanceof Error ? error.message : 'Could not update issue assignee.');
         return false;
      }
   },

   // Labels management
   replaceIssueLabels: async (issueId: string, labels: LabelInterface[]) => {
      try {
         const issue = get().getIssueById(issueId);
         const workspaceId = get().workspaceId ?? (await loadCurrentWorkspace()).id;
         if (!issue) {
            toast.error('This issue is not ready yet.');
            return false;
         }
         const response = await authenticatedFetch(
            `${api}/issues/${issue.id}?${new URLSearchParams({ workspaceId })}`,
            {
               method: 'PATCH',
               headers: { 'content-type': 'application/json' },
               body: JSON.stringify({ labelIds: labels.map((label) => label.id) }),
            }
         );
         if (!response.ok) {
            const payload = (await response.json().catch(() => null)) as {
               message?: string;
            } | null;
            throw new Error(payload?.message ?? 'Could not update issue labels.');
         }
         const payload = (await response.json()) as { data: NativeIssue };
         const updatedIssue = asIssue(payload.data);
         set((state) => {
            const issues = state.issues.map((candidate) =>
               candidate.id === issueId ? updatedIssue : candidate
            );
            return { issues, issuesByStatus: groupIssuesByStatus(issues) };
         });
         return true;
      } catch (error) {
         toast.error(error instanceof Error ? error.message : 'Could not update issue labels.');
         return false;
      }
   },

   addIssueLabel: async (issueId: string, label: LabelInterface) => {
      const issue = get().getIssueById(issueId);
      if (!issue || issue.labels.some((candidate) => candidate.id === label.id)) return true;
      return get().replaceIssueLabels(issueId, [...issue.labels, label]);
   },

   removeIssueLabel: async (issueId: string, labelId: string) => {
      const issue = get().getIssueById(issueId);
      if (!issue) return false;
      return get().replaceIssueLabels(
         issueId,
         issue.labels.filter((label) => label.id !== labelId)
      );
   },

   // Project management
   updateIssueProject: async (issueId: string, newProject: Project | undefined) => {
      try {
         const issue = get().getIssueById(issueId);
         const workspaceId = get().workspaceId ?? (await loadCurrentWorkspace()).id;
         if (!issue) {
            toast.error('This issue is not ready yet.');
            return false;
         }
         const response = await authenticatedFetch(
            `${api}/issues/${issue.id}?${new URLSearchParams({ workspaceId })}`,
            {
               method: 'PATCH',
               headers: { 'content-type': 'application/json' },
               body: JSON.stringify({ projectId: newProject?.id ?? null }),
            }
         );
         if (!response.ok) {
            const payload = (await response.json().catch(() => null)) as {
               message?: string;
            } | null;
            throw new Error(payload?.message ?? 'Could not update issue project.');
         }
         const payload = (await response.json()) as { data: NativeIssue };
         const updatedIssue = asIssue(payload.data);
         set((state) => {
            const issues = state.issues.map((candidate) =>
               candidate.id === issueId ? updatedIssue : candidate
            );
            return { issues, issuesByStatus: groupIssuesByStatus(issues) };
         });
         return true;
      } catch (error) {
         toast.error(error instanceof Error ? error.message : 'Could not update issue project.');
         return false;
      }
   },

   // Date management
   updateIssueSchedule: async (issueId, schedule) => {
      try {
         const issue = get().getIssueById(issueId);
         const workspaceId = get().workspaceId ?? (await loadCurrentWorkspace()).id;
         if (!issue) {
            toast.error('This issue is not ready yet.');
            return false;
         }
         const response = await authenticatedFetch(
            `${api}/issues/${issue.id}?${new URLSearchParams({ workspaceId })}`,
            {
               method: 'PATCH',
               headers: { 'content-type': 'application/json' },
               body: JSON.stringify({
                  startDate: schedule.startDate ?? null,
                  targetDate: schedule.targetDate ?? null,
                  expectedVersion: schedule.expectedVersion,
               }),
            }
         );
         if (response.status === 409) {
            const latest = await authenticatedFetch(
               `${api}/issues/${issue.id}?${new URLSearchParams({ workspaceId })}`
            ).then(responseData<NativeIssue>);
            set((state) => {
               const issues = state.issues.map((candidate) =>
                  candidate.id === issueId ? asIssue(latest) : candidate
               );
               return { issues, issuesByStatus: groupIssuesByStatus(issues) };
            });
            throw new Error(RESCHEDULE_CONFLICT);
         }
         if (!response.ok) {
            const payload = (await response.json().catch(() => null)) as {
               message?: string;
            } | null;
            throw new Error(payload?.message ?? 'Could not update issue schedule.');
         }
         const payload = (await response.json()) as { data: NativeIssue };
         const updatedIssue = asIssue(payload.data);
         set((state) => {
            const issues = state.issues.map((candidate) =>
               candidate.id === issueId ? updatedIssue : candidate
            );
            return { issues, issuesByStatus: groupIssuesByStatus(issues) };
         });
         return true;
      } catch (error) {
         toast.error(error instanceof Error ? error.message : 'Could not update issue schedule.');
         return false;
      }
   },

   updateIssueSubIssueSort: async (issueId, sort) => {
      try {
         const workspaceId = get().workspaceId ?? (await loadCurrentWorkspace()).id;
         const updated = await authenticatedFetch(
            `${api}/issues/${issueId}?${new URLSearchParams({ workspaceId })}`,
            {
               method: 'PATCH',
               headers: { 'content-type': 'application/json' },
               body: JSON.stringify({ subIssueSort: sort }),
            }
         ).then(responseData<NativeIssue>);
         set((state) => {
            const issues = state.issues.map((candidate) =>
               candidate.id === issueId ? asIssue(updated) : candidate
            );
            return { issues, issuesByStatus: groupIssuesByStatus(issues) };
         });
         return true;
      } catch (error) {
         toast.error(error instanceof Error ? error.message : 'Could not save the sort.');
         return false;
      }
   },

   updateIssueEffort: async (issueId, effort) => {
      try {
         const issue = get().getIssueById(issueId);
         const workspaceId = get().workspaceId ?? (await loadCurrentWorkspace()).id;
         if (!issue) {
            toast.error('This issue is not ready yet.');
            return false;
         }
         const response = await authenticatedFetch(
            `${api}/issues/${issue.id}?${new URLSearchParams({ workspaceId })}`,
            {
               method: 'PATCH',
               headers: { 'content-type': 'application/json' },
               body: JSON.stringify({
                  estimatedEffort: effort.estimatedEffort ?? null,
                  actualEffort: effort.actualEffort ?? null,
               }),
            }
         );
         if (!response.ok) {
            const payload = (await response.json().catch(() => null)) as {
               message?: string;
            } | null;
            throw new Error(payload?.message ?? 'Could not update issue effort.');
         }
         const payload = (await response.json()) as { data: NativeIssue };
         const updatedIssue = asIssue(payload.data);
         set((state) => {
            const issues = state.issues.map((candidate) =>
               candidate.id === issueId ? updatedIssue : candidate
            );
            return { issues, issuesByStatus: groupIssuesByStatus(issues) };
         });
         return true;
      } catch (error) {
         toast.error(error instanceof Error ? error.message : 'Could not update issue effort.');
         return false;
      }
   },

   updateIssueDueDate: async (issueId: string, dueDate: string | undefined) => {
      try {
         const issue = get().getIssueById(issueId);
         const workspaceId = get().workspaceId ?? (await loadCurrentWorkspace()).id;
         if (!issue) {
            toast.error('This issue is not ready yet.');
            return false;
         }
         const response = await authenticatedFetch(
            `${api}/issues/${issue.id}?${new URLSearchParams({ workspaceId })}`,
            {
               method: 'PATCH',
               headers: { 'content-type': 'application/json' },
               body: JSON.stringify({ dueDate: dueDate ?? null }),
            }
         );
         if (!response.ok) {
            const payload = (await response.json().catch(() => null)) as {
               message?: string;
            } | null;
            throw new Error(payload?.message ?? 'Could not update issue due date.');
         }
         const payload = (await response.json()) as { data: NativeIssue };
         const updatedIssue = asIssue(payload.data);
         set((state) => {
            const issues = state.issues.map((candidate) =>
               candidate.id === issueId ? updatedIssue : candidate
            );
            return { issues, issuesByStatus: groupIssuesByStatus(issues) };
         });
         return true;
      } catch (error) {
         toast.error(error instanceof Error ? error.message : 'Could not update issue due date.');
         return false;
      }
   },

   createIssue: async (payload) => {
      const workspaceId = get().workspaceId ?? (await loadCurrentWorkspace()).id;
      const response = await authenticatedFetch(`${api}/issues`, {
         method: 'POST',
         headers: { 'content-type': 'application/json' },
         body: JSON.stringify({ workspaceId, ...payload }),
      });
      if (!response.ok) {
         const body = (await response.json().catch(() => null)) as { message?: string } | null;
         throw new Error(body?.message ?? 'Could not create issue.');
      }
      const issue = asIssue(((await response.json()) as { data: NativeIssue }).data);
      get().addIssue(issue);
      return issue;
   },

   updateIssueBug: async (issueId, fields) => {
      const workspaceId = get().workspaceId ?? (await loadCurrentWorkspace()).id;
      const { issueType, severity, environment, reproductionSteps, expectedResult, actualResult } =
         fields;
      const response = await authenticatedFetch(
         `${api}/issues/${issueId}?${new URLSearchParams({ workspaceId })}`,
         {
            method: 'PATCH',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
               issueType,
               severity,
               environment,
               reproductionSteps,
               expectedResult,
               actualResult,
            }),
         }
      );
      const issue = asIssue(await responseData<NativeIssue>(response));
      get().updateIssue(issueId, issue);
      return issue;
   },
   updateIssueReporter: async (issueId, reporterId) => {
      const workspaceId = get().workspaceId ?? (await loadCurrentWorkspace()).id;
      const response = await authenticatedFetch(
         `${api}/issues/${issueId}?${new URLSearchParams({ workspaceId })}`,
         {
            method: 'PATCH',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ reporterId }),
         }
      );
      const issue = asIssue(await responseData<NativeIssue>(response));
      get().updateIssue(issueId, issue);
      return issue;
   },
   updateIssueSubProjects: async (issueId, subProjectLabelIds) => {
      const workspaceId = get().workspaceId ?? (await loadCurrentWorkspace()).id;
      const response = await authenticatedFetch(
         `${api}/issues/${issueId}?${new URLSearchParams({ workspaceId })}`,
         {
            method: 'PATCH',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(
               subProjectLabelIds ? { subProjectLabelIds } : { subProjectsInherited: true }
            ),
         }
      );
      if (!response.ok) {
         const body = (await response.json().catch(() => null)) as { message?: string } | null;
         throw new Error(body?.message ?? 'Could not update sub projects.');
      }
      const issue = asIssue(((await response.json()) as { data: NativeIssue }).data);
      get().updateIssue(issueId, issue);
      return issue;
   },

   updateIssueMilestone: async (issueId, milestoneId) => {
      const workspaceId = get().workspaceId ?? (await loadCurrentWorkspace()).id;
      const response = await authenticatedFetch(
         `${api}/issues/${issueId}?${new URLSearchParams({ workspaceId })}`,
         {
            method: 'PATCH',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ milestoneId }),
         }
      );
      if (!response.ok) {
         const body = (await response.json().catch(() => null)) as { message?: string } | null;
         throw new Error(body?.message ?? 'Could not update the milestone.');
      }
      const issue = asIssue(((await response.json()) as { data: NativeIssue }).data);
      get().updateIssue(issueId, issue);
      return issue;
   },

   updateIssueTitle: async (issueId, title) => {
      const workspaceId = get().workspaceId ?? (await loadCurrentWorkspace()).id;
      const response = await authenticatedFetch(
         `${api}/issues/${issueId}?${new URLSearchParams({ workspaceId })}`,
         {
            method: 'PATCH',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ title }),
         }
      );
      if (!response.ok) {
         const body = (await response.json().catch(() => null)) as { message?: string } | null;
         throw new Error(body?.message ?? 'Could not rename issue.');
      }
      const issue = asIssue(((await response.json()) as { data: NativeIssue }).data);
      get().updateIssue(issueId, issue);
      return issue;
   },

   updateIssueDescription: async (issueId, description) => {
      const workspaceId = get().workspaceId ?? (await loadCurrentWorkspace()).id;
      const response = await authenticatedFetch(
         `${api}/issues/${issueId}?${new URLSearchParams({ workspaceId })}`,
         {
            method: 'PATCH',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ description }),
         }
      );
      if (!response.ok) {
         const body = (await response.json().catch(() => null)) as { message?: string } | null;
         throw new Error(body?.message ?? 'Could not update the description.');
      }
      const issue = asIssue(((await response.json()) as { data: NativeIssue }).data);
      get().updateIssue(issueId, issue);
      return issue;
   },

   refreshIssue: async (issueId) => {
      const workspaceId = get().workspaceId ?? (await loadCurrentWorkspace()).id;
      const issue = asIssue(
         await responseData<NativeIssue>(
            await authenticatedFetch(
               `${api}/issues/${issueId}?${new URLSearchParams({ workspaceId })}`
            )
         )
      );
      get().updateIssue(issueId, issue);
      return issue;
   },

   // Sets, moves or (with null) removes the parent. Sub-issue panels listen for the event and
   // reload, so the old and the new parent both show their current children.
   // VI: Đặt, chuyển hoặc (với null) gỡ cha. Khu sub-issue lắng nghe sự kiện và tải lại, nên cả
   // VI: cha cũ lẫn cha mới đều hiển thị đúng danh sách con.
   setIssueParent: async (issueId, parentIssueId) => {
      const workspaceId = get().workspaceId ?? (await loadCurrentWorkspace()).id;
      const response = await authenticatedFetch(
         `${api}/issues/${issueId}?${new URLSearchParams({ workspaceId })}`,
         {
            method: 'PATCH',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ parentIssueId }),
         }
      );
      if (!response.ok) {
         const body = (await response.json().catch(() => null)) as { message?: string } | null;
         throw new Error(body?.message ?? 'Could not change the parent issue.');
      }
      const issue = asIssue(((await response.json()) as { data: NativeIssue }).data);
      get().updateIssue(issueId, issue);
      window.dispatchEvent(new CustomEvent('flowie:sub-issues-changed'));
      return issue;
   },

   moveIssue: async (issueId, teamId, projectId) => {
      const workspaceId = get().workspaceId ?? (await loadCurrentWorkspace()).id;
      const response = await authenticatedFetch(`${api}/issues/${issueId}/move`, {
         method: 'POST',
         headers: { 'content-type': 'application/json' },
         body: JSON.stringify({ workspaceId, teamId, projectId }),
      });
      if (!response.ok) {
         const body = (await response.json().catch(() => null)) as { message?: string } | null;
         throw new Error(body?.message ?? 'Could not move issue.');
      }
      const issue = asIssue(((await response.json()) as { data: NativeIssue }).data);
      get().updateIssue(issueId, issue);
      return issue;
   },

   classifyIssue: async (issueId, resolution, duplicateOfIdentifier) => {
      const workspaceId = get().workspaceId ?? (await loadCurrentWorkspace()).id;
      const response = await authenticatedFetch(`${api}/issues/${issueId}/classification`, {
         method: 'POST',
         headers: { 'content-type': 'application/json' },
         body: JSON.stringify({ workspaceId, resolution, duplicateOfIdentifier }),
      });
      if (!response.ok) {
         const body = (await response.json().catch(() => null)) as { message?: string } | null;
         throw new Error(body?.message ?? 'Could not classify issue.');
      }
      const issue = asIssue(((await response.json()) as { data: NativeIssue }).data);
      get().updateIssue(issueId, issue);
      return issue;
   },

   convertIssueToComment: async (issueId, targetIdentifier) => {
      const workspaceId = get().workspaceId ?? (await loadCurrentWorkspace()).id;
      const response = await authenticatedFetch(`${api}/issues/${issueId}/convert-to-comment`, {
         method: 'POST',
         headers: { 'content-type': 'application/json' },
         body: JSON.stringify({ workspaceId, targetIdentifier }),
      });
      if (!response.ok) {
         const body = (await response.json().catch(() => null)) as { message?: string } | null;
         throw new Error(body?.message ?? 'Could not convert issue into a comment.');
      }
      get().deleteIssue(issueId);
   },

   archiveIssue: async (issueId, includeSubIssues = false) => {
      const workspaceId = get().workspaceId ?? (await loadCurrentWorkspace()).id;
      const query = new URLSearchParams({ workspaceId });
      if (includeSubIssues) query.set('includeSubIssues', 'true');
      const response = await authenticatedFetch(`${api}/issues/${issueId}?${query}`, {
         method: 'DELETE',
      });
      if (!response.ok) {
         const body = (await response.json().catch(() => null)) as { message?: string } | null;
         throw new Error(body?.message ?? 'Could not archive issue.');
      }
      const payload = (await response.json().catch(() => null)) as {
         data?: { archivedIds?: string[] };
      } | null;
      for (const id of payload?.data?.archivedIds ?? [issueId]) get().deleteIssue(id);
      window.dispatchEvent(new CustomEvent('flowie:sub-issues-changed'));
   },

   updateIssueSubscription: async (issueId: string, subscribed: boolean) => {
      try {
         const issue = get().getIssueById(issueId);
         const workspaceId = get().workspaceId ?? (await loadCurrentWorkspace()).id;
         if (!issue) return false;
         const response = await authenticatedFetch(
            `${api}/issues/${issue.id}/subscribers/me?${new URLSearchParams({ workspaceId })}`,
            { method: subscribed ? 'POST' : 'DELETE' }
         );
         if (!response.ok) {
            const payload = (await response.json().catch(() => null)) as {
               message?: string;
            } | null;
            throw new Error(payload?.message ?? 'Could not update issue subscription.');
         }
         set((state) => ({
            issues: state.issues.map((candidate) =>
               candidate.id === issueId ? { ...candidate, isSubscribed: subscribed } : candidate
            ),
         }));
         return true;
      } catch (error) {
         toast.error(
            error instanceof Error ? error.message : 'Could not update issue subscription.'
         );
         return false;
      }
   },

   updateIssueFavorite: async (issueId: string, favorited: boolean) => {
      try {
         const issue = get().getIssueById(issueId);
         const workspaceId = get().workspaceId ?? (await loadCurrentWorkspace()).id;
         if (!issue) return false;
         const response = await authenticatedFetch(
            `${api}/issues/${issue.id}/favorite?${new URLSearchParams({ workspaceId })}`,
            { method: favorited ? 'POST' : 'DELETE' }
         );
         if (!response.ok) {
            const payload = (await response.json().catch(() => null)) as {
               message?: string;
            } | null;
            throw new Error(payload?.message ?? 'Could not update issue favorite.');
         }
         set((state) => ({
            issues: state.issues.map((candidate) =>
               candidate.id === issueId ? { ...candidate, isFavorite: favorited } : candidate
            ),
         }));
         return true;
      } catch (error) {
         toast.error(error instanceof Error ? error.message : 'Could not update issue favorite.');
         return false;
      }
   },

   setIssueReminder: async (issueId: string, remindAt: string | undefined) => {
      try {
         const issue = get().getIssueById(issueId);
         const workspaceId = get().workspaceId ?? (await loadCurrentWorkspace()).id;
         if (!issue) return false;
         const response = await authenticatedFetch(
            `${api}/issues/${issue.id}/reminder?${new URLSearchParams({ workspaceId })}`,
            remindAt
               ? {
                    method: 'POST',
                    headers: { 'content-type': 'application/json' },
                    body: JSON.stringify({ workspaceId, remindAt }),
                 }
               : { method: 'DELETE' }
         );
         if (!response.ok) {
            const payload = (await response.json().catch(() => null)) as {
               message?: string;
            } | null;
            throw new Error(payload?.message ?? 'Could not update issue reminder.');
         }
         set((state) => ({
            issues: state.issues.map((candidate) =>
               candidate.id === issueId ? { ...candidate, reminderAt: remindAt } : candidate
            ),
         }));
         return true;
      } catch (error) {
         toast.error(error instanceof Error ? error.message : 'Could not update issue reminder.');
         return false;
      }
   },

   setIssueCycle: async (issueId, cycleId) => {
      try {
         const issue = get().getIssueById(issueId);
         const workspaceId = get().workspaceId ?? (await loadCurrentWorkspace()).id;
         if (!issue) return false;
         const currentCycleId = issue.cycleId || undefined;
         if (currentCycleId === cycleId) return true;
         if (currentCycleId) {
            const response = await authenticatedFetch(
               `${api}/cycles/${currentCycleId}/issues/${issue.id}?${new URLSearchParams({ workspaceId })}`,
               { method: 'DELETE' }
            );
            if (!response.ok) throw new Error('Could not remove issue from its current cycle.');
         }
         if (cycleId) {
            const response = await authenticatedFetch(`${api}/cycles/${cycleId}/issues`, {
               method: 'POST',
               headers: { 'content-type': 'application/json' },
               body: JSON.stringify({ workspaceId, issueId: issue.id }),
            });
            if (!response.ok) throw new Error('Could not add issue to this cycle.');
         }
         get().updateIssue(issue.id, { cycleId: cycleId ?? '' });
         return true;
      } catch (error) {
         toast.error(error instanceof Error ? error.message : 'Could not update issue cycle.');
         return false;
      }
   },

   setIssueReleases: async (issueId, releaseIds) => {
      try {
         const issue = get().getIssueById(issueId);
         const workspaceId = get().workspaceId ?? (await loadCurrentWorkspace()).id;
         if (!issue) return false;
         const response = await authenticatedFetch(
            `${api}/issues/${issue.id}?${new URLSearchParams({ workspaceId })}`,
            {
               method: 'PATCH',
               headers: { 'content-type': 'application/json' },
               body: JSON.stringify({ releaseIds }),
            }
         );
         if (!response.ok) {
            const body = (await response.json().catch(() => null)) as { message?: string } | null;
            throw new Error(body?.message ?? 'Could not update issue releases.');
         }
         const updated = asIssue(((await response.json()) as { data: NativeIssue }).data);
         get().updateIssue(issue.id, updated);
         return true;
      } catch (error) {
         toast.error(error instanceof Error ? error.message : 'Could not update issue releases.');
         return false;
      }
   },

   // Utility functions
   getIssueById: (id: string) => {
      return get().issues.find((issue) => issue.id === id);
   },
}));
