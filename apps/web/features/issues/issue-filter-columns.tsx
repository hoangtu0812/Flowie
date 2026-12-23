'use client';

import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { createColumnConfigHelper } from '@/components/data-table-filter/core/filters';
import type { ColumnOption, FiltersState } from '@/components/data-table-filter/core/types';
import { multiOptionFilterFn, optionFilterFn } from '@/components/data-table-filter/lib/filter-fns';
import { Issue, IssueMilestone } from '@/types/issues';
import type { LabelInterface, SubProjectLabel } from '@/types/labels';
import { priorities } from '@/lib/priority-presentations';
import type { Status, StatusCategory } from '@/lib/status-presentations';
import type { Project } from '@/types/projects';
import type { User } from '@/types/users';
import type { IssueCycle } from '@/store/issues-store';
import {
   BarChart3,
   CalendarClock,
   CalendarRange,
   CircleCheck,
   CircleDashed,
   CircleUserRound,
   Folder,
   FolderTree,
   Milestone,
   RefreshCcw,
   Tag,
   UserPen,
   UserRound,
} from 'lucide-react';

/* -------------------------------------------------------------------------- */
/*                                Option lists                                */
/* -------------------------------------------------------------------------- */

const statusOptions = (statuses: Status[]): ColumnOption[] =>
   statuses.map((item) => ({
      value: item.id,
      label: item.name,
      icon: <item.icon />,
   }));

const STATUS_TYPES: { id: StatusCategory; name: string }[] = [
   { id: 'triage', name: 'Triage' },
   { id: 'backlog', name: 'Backlog' },
   { id: 'unstarted', name: 'Unstarted' },
   { id: 'started', name: 'Started' },
   { id: 'completed', name: 'Completed' },
   { id: 'canceled', name: 'Canceled' },
];

const statusTypeOptions: ColumnOption[] = STATUS_TYPES.map((item) => ({
   value: item.id,
   label: item.name,
   icon: <CircleDashed className="size-4 text-muted-foreground" />,
}));

// Status, Assignee, Labels, Project and Cycle choices come from the scope's
// real workflow, members, labels, projects and cycles (`GET /issues/options`,
// kept in the issues store), so their values match the ids the accessors read
// from loaded issues and the ids the API filters on. Mock ids would match no
// issue.
// VI: Lựa chọn Status, Assignee, Labels, Project và Cycle lấy từ workflow,
// thành viên, nhãn, dự án và cycle thật của phạm vi (`GET /issues/options`,
// lưu trong issues store) để giá trị khớp id mà accessor đọc từ task đã tải và
// id mà API dùng để lọc. Id dữ liệu mẫu sẽ không khớp task nào.
const memberOptions = (members: User[]): ColumnOption[] =>
   members.map((user) => ({
      value: user.id,
      label: user.name,
      icon: (
         <Avatar className="size-4">
            <AvatarImage src={user.avatarUrl} alt={user.name} />
            <AvatarFallback>{user.name[0]}</AvatarFallback>
         </Avatar>
      ),
   }));

const assigneeOptions = (members: User[]): ColumnOption[] => [
   {
      value: 'unassigned',
      label: 'Unassigned',
      icon: <CircleUserRound className="size-4 text-muted-foreground" />,
   },
   ...memberOptions(members),
];

const dueOptions: ColumnOption[] = [
   { value: 'overdue', label: 'Overdue' },
   { value: 'today', label: 'Due today' },
   { value: 'this-week', label: 'Due this week' },
   { value: 'none', label: 'No due date' },
].map((option) => ({
   ...option,
   icon: <CalendarClock className="size-4 text-muted-foreground" />,
}));

const priorityOptions: ColumnOption[] = priorities.map((priority) => ({
   value: priority.id,
   label: priority.name,
   icon: <priority.icon className="size-4 text-muted-foreground" />,
}));

const labelOptions = (labels: LabelInterface[]): ColumnOption[] =>
   labels.map((label) => ({
      value: label.id,
      label: label.name,
      icon: <span className="size-2.5 rounded-full" style={{ backgroundColor: label.color }} />,
   }));

// Inside one project only its sub projects are offered; on wider pages each name carries its
// project so equal names of different projects stay apart.
// VI: Trong một dự án chỉ đề xuất sub project của dự án đó; ở trang rộng hơn mỗi tên kèm dự án
// VI: để các tên giống nhau của dự án khác nhau không lẫn.
const subProjectOptions = (
   subProjectLabels: SubProjectLabel[],
   projects: Project[],
   projectId?: string
): ColumnOption[] =>
   subProjectLabels
      .filter((label) => !projectId || label.projectId === projectId)
      .map((label) => {
         const project = projectId
            ? undefined
            : projects.find((candidate) => candidate.id === label.projectId);
         return {
            value: label.id,
            label: project ? `${label.name} · ${project.name}` : label.name,
            icon: <FolderTree className="size-4" style={{ color: label.color }} />,
         };
      });

// Same scoping as sub projects: the page's project only, or each title with its project.
// VI: Cùng cách giới hạn như sub project: chỉ dự án của trang, hoặc mỗi tên kèm dự án.
const milestoneOptions = (
   milestones: IssueMilestone[],
   projects: Project[],
   projectId?: string
): ColumnOption[] => [
   {
      value: 'no-milestone',
      label: 'No milestone',
      icon: <Milestone className="size-4 text-muted-foreground" />,
   },
   ...milestones
      .filter((milestone) => !projectId || milestone.projectId === projectId)
      .map((milestone) => {
         const project = projectId
            ? undefined
            : projects.find((candidate) => candidate.id === milestone.projectId);
         return {
            value: milestone.id,
            label: project ? `${milestone.title} · ${project.name}` : milestone.title,
            icon: <Milestone className="size-4 text-muted-foreground" />,
         };
      }),
];

const projectOptions = (projects: Project[]): ColumnOption[] =>
   projects.map((project) => ({
      value: project.id,
      label: project.name,
      icon: <project.icon className="size-4 text-muted-foreground" />,
   }));

const cycleOptions = (cycles: IssueCycle[]): ColumnOption[] => [
   {
      value: 'no-cycle',
      label: 'No cycle',
      icon: <RefreshCcw className="size-4 text-muted-foreground" />,
   },
   ...cycles.map((cycle) => ({
      value: cycle.id,
      label: cycle.name,
      icon: <RefreshCcw className="size-4 text-muted-foreground" />,
   })),
];

/* -------------------------------------------------------------------------- */
/*                              Column definitions                            */
/* -------------------------------------------------------------------------- */

const dtf = createColumnConfigHelper<Issue>();

/**
 * Option lists of the loaded scope, as kept in the issues store.
 * VI: Danh sách lựa chọn của phạm vi đang tải, lấy từ issues store.
 */
export interface IssueFilterOptions {
   members: User[];
   projects: Project[];
   statuses: Status[];
   labels: LabelInterface[];
   cycles: IssueCycle[];
   subProjectLabels?: SubProjectLabel[];
   milestones?: IssueMilestone[];
   /** Project of the page, if any. VI: Dự án của trang, nếu có. */
   projectId?: string;
}

/**
 * Filterable issue columns for the bazza/ui data-table-filter component.
 * Accessors return the raw values the filter functions compare against; the
 * column ids and values are the `filters` contract of `GET /issues`
 * (`OPTION_COLUMNS` in `issue_search.py`).
 * VI: Các cột lọc task cho data-table-filter của bazza/ui. Accessor trả giá trị
 * gốc để hàm lọc so sánh; id cột và giá trị là hợp đồng `filters` của
 * `GET /issues` (`OPTION_COLUMNS` trong `issue_search.py`).
 */
export const createIssueFilterColumns = ({
   members,
   projects,
   statuses,
   labels,
   cycles,
   subProjectLabels = [],
   milestones = [],
   projectId,
}: IssueFilterOptions) =>
   [
      dtf
         .option()
         .id('status')
         .accessor((issue: Issue) => issue.status.id)
         .displayName('Status')
         .icon(CircleCheck)
         .options(statusOptions(statuses))
         .build(),
      dtf
         .option()
         .id('statusType')
         .accessor((issue: Issue) => issue.status.category)
         .displayName('Status type')
         .icon(CircleDashed)
         .options(statusTypeOptions)
         .build(),
      dtf
         .option()
         .id('assignee')
         .accessor((issue: Issue) => issue.assignee?.id ?? 'unassigned')
         .displayName('Assignee')
         .icon(CircleUserRound)
         .options(assigneeOptions(members))
         .build(),
      dtf
         .option()
         .id('priority')
         .accessor((issue: Issue) => issue.priority.id)
         .displayName('Priority')
         .icon(BarChart3)
         .options(priorityOptions)
         .build(),
      dtf
         .multiOption()
         .id('labels')
         .accessor((issue: Issue) => issue.labels.map((label) => label.id))
         .displayName('Labels')
         .icon(Tag)
         .options(labelOptions(labels))
         .build(),
      dtf
         .multiOption()
         .id('subProjects')
         .accessor((issue: Issue) => (issue.subProjectLabels ?? []).map((label) => label.id))
         .displayName('Sub project')
         .icon(FolderTree)
         .options(subProjectOptions(subProjectLabels, projects, projectId))
         .build(),
      dtf
         .option()
         .id('project')
         .accessor((issue: Issue) => issue.project?.id ?? '')
         .displayName('Project')
         .icon(Folder)
         .options(projectOptions(projects))
         .build(),
      dtf
         .option()
         .id('milestone')
         .accessor((issue: Issue) => issue.milestone?.id ?? 'no-milestone')
         .displayName('Milestone')
         .icon(Milestone)
         .options(milestoneOptions(milestones, projects, projectId))
         .build(),
      dtf
         .option()
         .id('cycle')
         .accessor((issue: Issue) => (issue.cycleId === '' ? 'no-cycle' : issue.cycleId))
         .displayName('Cycle')
         .icon(RefreshCcw)
         .options(cycleOptions(cycles))
         .build(),
      dtf
         .option()
         .id('due')
         .accessor((issue: Issue) => issue.dueDate ?? 'none')
         .displayName('Due date')
         .icon(CalendarClock)
         .options(dueOptions)
         .build(),
      dtf
         .date()
         .id('dueDate')
         .accessor((issue: Issue) => new Date(issue.dueDate ?? ''))
         .displayName('Due date range')
         .icon(CalendarRange)
         .build(),
      dtf
         .option()
         .id('creator')
         .accessor((issue: Issue) => issue.creatorId ?? '')
         .displayName('Creator')
         .icon(UserRound)
         .options(memberOptions(members))
         .build(),
      dtf
         .option()
         .id('reporter')
         .accessor((issue: Issue) => issue.reporter?.id ?? issue.creatorId ?? '')
         .displayName('Reporter')
         .icon(UserPen)
         .options(memberOptions(members))
         .build(),
      dtf
         .option()
         .id('issueType')
         .accessor((issue: Issue) => issue.issueType ?? 'TASK')
         .displayName('Issue type')
         .icon(CircleDashed)
         .options([
            { value: 'TASK', label: 'Task' },
            { value: 'BUG', label: 'Bug' },
            { value: 'EPIC', label: 'Epic' },
         ])
         .build(),
      dtf
         .option()
         .id('severity')
         .accessor((issue: Issue) => issue.severity ?? 'NONE')
         .displayName('Severity')
         .icon(BarChart3)
         .options(
            ['NONE', 'LOW', 'MEDIUM', 'HIGH', 'CRITICAL'].map((value) => ({
               value,
               label: value === 'NONE' ? 'Unspecified' : value,
            }))
         )
         .build(),
   ] as const;

// Filtering only reads accessors, which do not depend on the option lists.
// VI: Việc lọc chỉ dùng accessor, không phụ thuộc danh sách lựa chọn.
const columnById = new Map<string, ReturnType<typeof createIssueFilterColumns>[number]>(
   createIssueFilterColumns({
      members: [],
      projects: [],
      statuses: [],
      labels: [],
      cycles: [],
   }).map((column) => [column.id, column])
);

/**
 * Applies a bazza/ui FiltersState to a list of issues, honoring the
 * operator of each filter (is / is not / include / exclude / …).
 */
export function applyIssueFilters(issues: Issue[], filters: FiltersState): Issue[] {
   if (filters.length === 0) return issues;

   return issues.filter((issue) =>
      filters.every((filter) => {
         const column = columnById.get(filter.columnId);
         // Only the server knows the account's today, and one issue can match several due choices.
         // VI: Chỉ máy chủ biết hôm nay của tài khoản, và một issue có thể khớp nhiều lựa chọn hạn.
         if (!column || column.id === 'due') return true;

         const value = column.accessor(issue);
         switch (filter.type) {
            case 'option':
               return optionFilterFn(String(value ?? ''), filter) ?? true;
            case 'multiOption':
               return multiOptionFilterFn((value as string[]) ?? [], filter) ?? true;
            default:
               return true;
         }
      })
   );
}
