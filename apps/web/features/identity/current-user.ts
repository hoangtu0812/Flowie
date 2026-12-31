import { authenticatedFetch } from '@/lib/workspaces';
import { responseData } from '@/lib/http';
type CurrentUser = {
   id: string;
   name?: string;
   email?: string;
   avatarUrl?: string | null;
   isPlatformAdmin?: boolean;
};
let pending: Promise<CurrentUser> | undefined;
/** Coalesce simultaneous identity reads without caching an account across sessions. */
export function loadCurrentUser(): Promise<CurrentUser> {
   if (pending) return pending;
   const api = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api/v1';
   pending = authenticatedFetch(`${api}/users/me`)
      .then(responseData<CurrentUser>)
      .finally(() => {
         pending = undefined;
      });
   return pending;
}
