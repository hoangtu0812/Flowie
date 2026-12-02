import { responseData } from '@/lib/http';
import { authenticatedFetch } from '@/lib/workspaces';

const api = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api/v1';
const base = `${api}/developer-machines`;

/** A computer the signed-in user paired with Flowie through `flowie-agent login`. */
/** VI: Máy tính user đang đăng nhập đã ghép với Flowie qua `flowie-agent login`. */
export type DeveloperMachine = {
   id: string;
   name: string;
   os: string | null;
   agentVersion: string | null;
   claudeVersion: string | null;
   claudeLoggedIn: boolean;
   repos: unknown[];
   prefix: string;
   active: boolean;
   online: boolean;
   lastSeenAt: string | null;
   createdAt: string;
};

export type PairingRequest = {
   machineName: string;
   os: string | null;
   expiresAt: string;
   createdAt: string;
};

const json = (method: string, body?: unknown): RequestInit => ({
   method,
   headers: { 'Content-Type': 'application/json' },
   body: body === undefined ? undefined : JSON.stringify(body),
});

export async function listDeveloperMachines(): Promise<DeveloperMachine[]> {
   return responseData(await authenticatedFetch(base), 'Could not load your machines.');
}

export async function lookupPairing(userCode: string): Promise<PairingRequest> {
   return responseData(
      await authenticatedFetch(`${base}/pairings/lookup`, json('POST', { userCode })),
      'Could not find this pairing code.'
   );
}

export async function approvePairing(userCode: string): Promise<unknown> {
   return responseData(
      await authenticatedFetch(`${base}/pairings/approve`, json('POST', { userCode })),
      'Could not approve this pairing code.'
   );
}

export async function renameDeveloperMachine(id: string, name: string): Promise<unknown> {
   return responseData(
      await authenticatedFetch(`${base}/${encodeURIComponent(id)}`, json('PATCH', { name })),
      'Could not rename the machine.'
   );
}

export async function activateDeveloperMachine(id: string): Promise<unknown> {
   return responseData(
      await authenticatedFetch(`${base}/${encodeURIComponent(id)}/activate`, json('POST')),
      'Could not activate the machine.'
   );
}

export async function revokeDeveloperMachine(id: string): Promise<unknown> {
   return responseData(
      await authenticatedFetch(`${base}/${encodeURIComponent(id)}`, { method: 'DELETE' }),
      'Could not revoke the machine.'
   );
}
