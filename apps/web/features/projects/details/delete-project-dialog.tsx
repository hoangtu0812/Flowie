'use client';

import { useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { toast } from 'sonner';
import {
   AlertDialog,
   AlertDialogAction,
   AlertDialogCancel,
   AlertDialogContent,
   AlertDialogDescription,
   AlertDialogFooter,
   AlertDialogHeader,
   AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { messages } from '@/features/navigation/messages.vi';
import { useMessages } from '@/features/shared/use-messages';
import { responseData } from '@/lib/http';
import { authenticatedFetch } from '@/lib/workspaces';
import { useLiveProjectData } from './use-live-project';

const api = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api/v1';

export function DeleteProjectDialog({
   open,
   onOpenChange,
}: {
   open: boolean;
   onOpenChange: (open: boolean) => void;
}) {
   const tx = useMessages(messages);
   const { orgId } = useParams<{ orgId: string }>();
   const router = useRouter();
   const { workspaceId, project } = useLiveProjectData();
   const [pending, setPending] = useState(false);
   const [error, setError] = useState('');

   const remove = async () => {
      if (!project || !workspaceId || pending) return;
      setPending(true);
      setError('');
      try {
         const response = await authenticatedFetch(
            `${api}/projects/${project.id}/permanently?${new URLSearchParams({ workspaceId })}`,
            { method: 'DELETE' }
         );
         await responseData(response, tx('Could not delete the project.'));
         toast.success(tx('Project deleted.'));
         // The sidebar lists projects too. VI: Sidebar cũng liệt kê dự án.
         window.dispatchEvent(new Event('flowie-project-favorites-changed'));
         router.replace(`/${orgId}/projects`);
      } catch (caught) {
         setError(caught instanceof Error ? caught.message : tx('Could not delete the project.'));
         setPending(false);
      }
   };

   return (
      <AlertDialog
         open={open}
         onOpenChange={(value) => {
            if (pending) return;
            setError('');
            onOpenChange(value);
         }}
      >
         <AlertDialogContent>
            <AlertDialogHeader>
               <AlertDialogTitle>
                  {tx('Delete project "{name}"?', { name: project?.name ?? '' })}
               </AlertDialogTitle>
               <AlertDialogDescription>
                  {tx(
                     'Only an empty project can be deleted: one with no issues, documents or UI Map, archived ones included. Its updates, milestones and settings are deleted too. This cannot be undone.'
                  )}
               </AlertDialogDescription>
            </AlertDialogHeader>
            {error && (
               <p role="alert" className="text-sm text-destructive">
                  {error}
               </p>
            )}
            <AlertDialogFooter>
               <AlertDialogCancel disabled={pending}>{tx('Cancel')}</AlertDialogCancel>
               <AlertDialogAction
                  variant="destructive"
                  disabled={pending}
                  onClick={(event) => {
                     event.preventDefault();
                     void remove();
                  }}
               >
                  {pending ? tx('Deleting…') : tx('Delete project')}
               </AlertDialogAction>
            </AlertDialogFooter>
         </AlertDialogContent>
      </AlertDialog>
   );
}
