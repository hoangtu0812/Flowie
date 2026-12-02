'use client';

import { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { LoadingState } from '@/components/common/loading-state';
import { loadCurrentUser } from '@/features/identity/current-user';
import { accountPreferences } from '@/features/identity/account-preferences';
import { loadWorkspaceMemberships } from '@/lib/workspaces';
import { preferredWorkspaceSlug } from '@/lib/workspace-root';

/**
 * The link `flowie-agent login` prints: carries the pairing code to Settings → Developer machines
 * in the user's preferred workspace, since the agent cannot know the workspace slug.
 * VI: Link mà `flowie-agent login` in ra: mang mã ghép tới Settings → Máy developer trong workspace
 * VI: ưu tiên của user, vì agent không biết slug workspace.
 */
function PairMachineRedirect() {
   const router = useRouter();
   const code = useSearchParams().get('code') ?? '';
   const [error, setError] = useState<string>();

   useEffect(() => {
      void Promise.all([loadCurrentUser(), loadWorkspaceMemberships()])
         .then(async ([user, memberships]) => {
            const preferences = await accountPreferences(user.id);
            const slug =
               preferredWorkspaceSlug(memberships, preferences.defaultWorkspaceId) ??
               memberships[0]?.workspace.slug;
            if (!slug) throw new Error('Join a workspace before pairing a machine.');
            router.replace(`/${slug}/settings/developer-machines?code=${encodeURIComponent(code)}`);
         })
         .catch((cause: unknown) =>
            setError(cause instanceof Error ? cause.message : 'Could not open pairing.')
         );
   }, [code, router]);

   return error ? <p role="alert">{error}</p> : <LoadingState />;
}

export default function Page() {
   return (
      <Suspense>
         <PairMachineRedirect />
      </Suspense>
   );
}
