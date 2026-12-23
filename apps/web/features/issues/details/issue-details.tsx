'use client';
import { useMessages } from '@/features/shared/use-messages';
import { messages } from '@/features/issues/messages.vi';

import { IssueContent } from '@/features/issues/issue-content';
import { LoadingState } from '@/components/common/loading-state';
import { QueryState } from '@/components/common/query-state';
import { DesignSurface } from '@/components/common/design-surface';
import { useIssuesStore } from '@/store/issues-store';
import { useParams } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { RecoveryScreen } from '@/features/shared/recovery-screen';
import { usePageEntity } from '@/features/shared/document-title';

/**
 * Issue detail page: rich description, sub-issues, activity feed and a
 * properties sidebar — Linear-style.
 */
export default function IssueDetails() {
   const tx = useMessages(messages);

   const { orgId, issueId } = useParams<{ orgId: string; issueId: string }>();
   const { issues, teams, loading, error, loadIssue } = useIssuesStore();

   const [initialLoad, setInitialLoad] = useState(true);

   // An issue URL can be opened without passing through a list first — a
   // refresh, an Inbox entry, a Discord link — so this screen has to fill the
   // store itself instead of assuming someone else already did.
   useEffect(() => {
      setInitialLoad(true);
      void loadIssue(issueId).finally(() => setInitialLoad(false));
   }, [loadIssue, orgId, issueId]);

   const issue = useMemo(
      () => issues.find((candidate) => candidate.identifier === issueId),
      [issues, issueId]
   );
   usePageEntity(issue?.title);

   const team = teams.find((candidate) => candidate.id === issue?.teamId);
   const listHref = useRef(`/${orgId ?? ''}/issues`);
   useEffect(() => {
      if (team) listHref.current = `/${orgId}/team/${team.identifier}/all`;
   }, [orgId, team]);

   if (error)
      return (
         <QueryState
            title={tx('Could not load issue')}
            message={error}
            onRetry={() => loadIssue(issueId)}
         />
      );

   if (!issue) {
      if (loading || initialLoad) return <LoadingState label={tx('Loading issue…')} />;
      return (
         <RecoveryScreen
            title={tx('Issue unavailable')}
            message={`${tx('Issue')} ${issueId} ${tx('was not found or is outside your access.')}`}
            home={listHref.current}
            homeLabel={tx('Back to issues')}
         />
      );
   }

   return (
      <DesignSurface>
         <IssueContent issue={issue} orgId={orgId ?? ''} />
      </DesignSurface>
   );
}
