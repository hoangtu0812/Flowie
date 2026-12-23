'use client';

import dynamic from 'next/dynamic';
import { useEffect, useState, type ComponentType } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import {
   LiveProjectProvider,
   useLiveProjectData,
} from '@/features/projects/details/use-live-project';
import { usePageEntity } from '@/features/shared/document-title';
import Header from '@/components/layout/headers/project/header';
import { LoadingState } from '@/components/common/loading-state';
import MainLayout from '@/components/layout/main-layout';
import { responseData } from '@/lib/http';
import { canonicalProjectPath } from '@/lib/project-route';
import { authenticatedFetch, loadCurrentWorkspace } from '@/lib/workspaces';

const api = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api/v1';

type View = ComponentType<{ projectId: string }>;

// Each tab downloads its own code (DTD-1901). VI: Mỗi tab chỉ tải phần code của mình (DTD-1901).
const load = {
   'overview': () => import('@/features/projects/details/project-overview'),
   'activity': () => import('@/features/projects/details/project-activity'),
   'issues': () => import('@/features/projects/details/project-issues'),
   'timeline': () => import('@/features/projects/details/project-timeline'),
   'docs': () =>
      import('@/features/documents/project-docs').then((module) => ({
         default: module.ProjectDocs as View,
      })),
   'ui-map': () => import('@/features/projects/details/project-ui-map'),
};
const loading = () => <LoadingState />;
const VIEWS: Record<keyof typeof load, View> = {
   'overview': dynamic(load.overview, { ssr: false, loading }),
   'activity': dynamic(load.activity, { ssr: false, loading }),
   'issues': dynamic(load.issues, { ssr: false, loading }),
   'timeline': dynamic(load.timeline, { ssr: false, loading }),
   'docs': dynamic(load.docs, { ssr: false, loading }),
   'ui-map': dynamic(load['ui-map'], { ssr: false, loading }),
};

type Resolved = { id: string; slug: string };

// Keys already resolved in this tab, so the redirect from an id to the slug does not ask again.
// VI: Các khoá đã phân giải trong tab này, để lần chuyển từ id sang slug không phải hỏi lại.
const resolvedKeys = new Map<string, Resolved>();

/**
 * Records a project's new slug after a rename so the current tab maps every known key of that
 * project to it. VI: Ghi slug mới của dự án sau khi đổi để tab hiện tại ánh xạ mọi khoá đã biết của
 * VI: dự án đó sang slug mới.
 */
export function rememberProjectSlug(id: string, slug: string) {
   for (const [key, value] of resolvedKeys)
      if (value.id === id) resolvedKeys.set(key, { id, slug });
   resolvedKeys.set(slug, { id, slug });
   resolvedKeys.set(id, { id, slug });
}

/**
 * A project page opened as /project/<key>/<view>, where the key is the project id, its current
 * slug or an earlier slug. The key is resolved by the API (which checks access), the address bar
 * is replaced with the current slug while keeping the rest of the path, the query and the hash,
 * and the page renders with the real id. When the key cannot be resolved the page renders with
 * the key itself, so the views show their usual not-found or no-access state.
 * VI: Trang dự án mở bằng /project/<key>/<view>, với khoá là id, slug hiện tại hoặc slug cũ. Khoá
 * VI: được API phân giải (có kiểm tra quyền), thanh địa chỉ được thay bằng slug hiện tại nhưng giữ
 * VI: phần còn lại của path, query và hash, và trang render với id thật. Khi không phân giải được,
 * VI: trang render với chính khoá đó để các view hiện trạng thái không tìm thấy hoặc không có quyền.
 */
export function ProjectRoute({
   projectKey,
   view,
}: {
   projectKey: string;
   view: keyof typeof VIEWS;
}) {
   const router = useRouter();
   const pathname = usePathname();
   const [resolved, setResolved] = useState<Resolved | null | undefined>(() =>
      resolvedKeys.get(projectKey)
   );

   // Fetches the tab while the project address is still being resolved.
   // VI: Tải tab ngay trong lúc còn phân giải địa chỉ dự án.
   useEffect(() => void load[view]().catch(() => undefined), [view]);

   useEffect(() => {
      const known = resolvedKeys.get(projectKey);
      if (known) {
         setResolved(known);
         return;
      }
      let current = true;
      setResolved(undefined);
      void loadCurrentWorkspace()
         .then(async (workspace) => {
            const query = new URLSearchParams({ workspaceId: workspace.id, key: projectKey });
            return responseData<Resolved>(
               await authenticatedFetch(`${api}/projects/resolve?${query}`)
            );
         })
         .then((value) => {
            resolvedKeys.set(projectKey, value);
            resolvedKeys.set(value.slug, value);
            if (current) setResolved(value);
         })
         .catch(() => current && setResolved(null));
      return () => {
         current = false;
      };
   }, [projectKey]);

   useEffect(() => {
      if (!resolved) return;
      const target = canonicalProjectPath(
         pathname,
         resolved.slug,
         `${window.location.search}${window.location.hash}`
      );
      if (target) router.replace(target);
   }, [resolved, pathname, router]);

   // Waits for the slug address, which mounts the page anew and would close a menu opened before it.
   // VI: Chờ địa chỉ theo slug, vì địa chỉ đó dựng lại trang và sẽ đóng menu vừa mở trước đó.
   if (resolved === undefined || (resolved && canonicalProjectPath(pathname, resolved.slug)))
      return null;
   const projectId = resolved?.id ?? projectKey;
   const View = VIEWS[view];
   return (
      <LiveProjectProvider projectId={projectId}>
         <ProjectTitle />
         <MainLayout header={<Header projectId={projectId} />}>
            <View projectId={projectId} />
         </MainLayout>
      </LiveProjectProvider>
   );
}

/** Names the open project in the tab title. VI: Đặt tên dự án đang mở vào title tab. */
function ProjectTitle() {
   usePageEntity(useLiveProjectData().project?.name);
   return null;
}
