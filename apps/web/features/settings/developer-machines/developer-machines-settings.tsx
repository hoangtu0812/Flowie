'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { Pencil, Power, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@astryxdesign/core/Button';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { HStack, Layout, LayoutContent, LayoutFooter, VStack } from '@astryxdesign/core/Layout';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { Table, pixel, proportional, type TableColumn } from '@astryxdesign/core/Table';
import { Heading, Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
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
import { SettingsShell } from '@/features/settings/shared';
import { SubmissionGate } from '@/features/shared/submission-gate';
import { useMessages } from '@/features/shared/use-messages';
import { useUiPreferencesStore } from '@/store/ui-preferences-store';
import { relativeTime } from '@/lib/time';
import {
   activateDeveloperMachine,
   approvePairing,
   listDeveloperMachines,
   lookupPairing,
   renameDeveloperMachine,
   revokeDeveloperMachine,
   type DeveloperMachine,
   type PairingRequest,
} from '@/lib/developer-machines';
import { messages } from './messages.vi';

/**
 * Settings → Developer machines: the computers paired through `flowie-agent login`, which one is
 * active (the only one that takes AI coding work), and approving a new pairing code. The code
 * arrives in `?code=` when the agent opens the browser. Every action affects only the signed-in
 * user's own machines.
 * VI: Settings → Máy developer: các máy đã ghép qua `flowie-agent login`, máy nào đang active (máy
 * VI: duy nhất nhận việc code bằng AI), và duyệt mã ghép mới. Mã đến qua `?code=` khi agent mở trình
 * VI: duyệt. Mọi thao tác chỉ tác động lên máy của chính user đang đăng nhập.
 */
export function DeveloperMachinesSettings() {
   const tx = useMessages(messages);
   const locale = useUiPreferencesStore((state) => state.locale);
   const searchParams = useSearchParams();
   const gate = useRef(new SubmissionGate());
   const [machines, setMachines] = useState<DeveloperMachine[]>([]);
   const [loading, setLoading] = useState(true);
   const [error, setError] = useState<string>();
   const [busy, setBusy] = useState(false);
   const [code, setCode] = useState(searchParams.get('code') ?? '');
   const [pairing, setPairing] = useState<PairingRequest>();
   const [renaming, setRenaming] = useState<DeveloperMachine>();
   const [newName, setNewName] = useState('');
   const [revoking, setRevoking] = useState<DeveloperMachine>();

   const refresh = useCallback(async () => setMachines(await listDeveloperMachines()), []);

   useEffect(() => {
      void refresh()
         .catch((cause: unknown) =>
            setError(cause instanceof Error ? cause.message : 'Could not load your machines.')
         )
         .finally(() => setLoading(false));
      // Heartbeats arrive every 30 s, so a 30 s refresh keeps online/offline current.
      // VI: Heartbeat đến mỗi 30 giây, nên làm mới 30 giây một lần giữ trạng thái online/offline đúng.
      const timer = window.setInterval(() => void refresh().catch(() => undefined), 30_000);
      return () => window.clearInterval(timer);
   }, [refresh]);

   async function perform(operation: () => Promise<unknown>, success: string) {
      let done = false;
      await gate.current.run(async () => {
         setBusy(true);
         try {
            await operation();
            await refresh();
            toast.success(success);
            done = true;
         } catch (cause) {
            toast.error(cause instanceof Error ? cause.message : tx('The operation failed.'));
         } finally {
            setBusy(false);
         }
      });
      return done;
   }

   async function check() {
      await gate.current.run(async () => {
         setBusy(true);
         try {
            setPairing(await lookupPairing(code));
         } catch (cause) {
            toast.error(cause instanceof Error ? cause.message : tx('The operation failed.'));
         } finally {
            setBusy(false);
         }
      });
   }

   const when = (value: string | null) =>
      value ? relativeTime(value, Date.now(), locale) : tx('Never');

   const columns: TableColumn<DeveloperMachine>[] = [
      {
         key: 'name',
         header: tx('Name'),
         width: proportional(2),
         renderCell: (machine) => (
            <VStack gap={0}>
               <Text className="truncate">{machine.name}</Text>
               <Text type="supporting" color="secondary">
                  {[machine.os, `${machine.prefix}…`].filter(Boolean).join(' · ')}
               </Text>
            </VStack>
         ),
      },
      {
         key: 'status',
         header: tx('Status'),
         width: proportional(1),
         renderCell: (machine) => (
            <HStack gap={2} vAlign="center">
               <StatusDot
                  variant={machine.online ? 'success' : 'neutral'}
                  label={machine.online ? tx('Online') : tx('Offline')}
               />
               <Text>{machine.online ? tx('Online') : tx('Offline')}</Text>
               {machine.active && <Text weight="medium">· {tx('Active')}</Text>}
            </HStack>
         ),
      },
      {
         key: 'claude',
         header: tx('Claude Code'),
         width: proportional(1),
         renderCell: (machine) =>
            machine.claudeVersion
               ? `${machine.claudeVersion} · ${machine.claudeLoggedIn ? tx('Signed in') : tx('Not signed in')}`
               : tx('Not reported'),
      },
      {
         key: 'lastSeenAt',
         header: tx('Last seen'),
         width: proportional(1),
         renderCell: (machine) => when(machine.lastSeenAt),
      },
      {
         key: 'actions',
         header: <span className="sr-only">{tx('Actions')}</span>,
         width: pixel(120),
         align: 'end',
         renderCell: (machine) => (
            <HStack gap={1} hAlign="end">
               {!machine.active && (
                  <Button
                     label={tx('Make active')}
                     tooltip={tx('Make active')}
                     icon={<Power className="size-4" />}
                     isIconOnly
                     size="sm"
                     variant="ghost"
                     isDisabled={busy}
                     onClick={() =>
                        void perform(
                           () => activateDeveloperMachine(machine.id),
                           tx('Machine activated.')
                        )
                     }
                  />
               )}
               <Button
                  label={tx('Rename')}
                  tooltip={tx('Rename')}
                  icon={<Pencil className="size-4" />}
                  isIconOnly
                  size="sm"
                  variant="ghost"
                  isDisabled={busy}
                  onClick={() => {
                     setRenaming(machine);
                     setNewName(machine.name);
                  }}
               />
               <Button
                  label={tx('Revoke machine')}
                  tooltip={tx('Revoke machine')}
                  icon={<Trash2 className="size-4" />}
                  isIconOnly
                  size="sm"
                  variant="ghost"
                  isDisabled={busy}
                  onClick={() => setRevoking(machine)}
               />
            </HStack>
         ),
      },
   ];

   return (
      <SettingsShell
         title={tx('Developer machines')}
         description={tx(
            'Computers that run AI coding work for tasks assigned to you. Only the active machine takes work.'
         )}
      >
         <VStack gap={4}>
            <VStack gap={2}>
               <Heading level={3}>{tx('Pair a machine')}</Heading>
               <Text type="supporting" color="secondary">
                  {tx('Run `flowie-agent login` on the computer, then enter the code it shows.')}
               </Text>
               <HStack gap={2} vAlign="end">
                  <TextInput
                     label={tx('Pairing code')}
                     value={code}
                     onChange={setCode}
                     placeholder="ABCD-EFGH"
                  />
                  <Button
                     label={tx('Check code')}
                     variant="primary"
                     isLoading={busy && !pairing}
                     isDisabled={code.replace(/[^a-z0-9]/gi, '').length !== 8}
                     onClick={() => void check()}
                  />
               </HStack>
            </VStack>
            {loading && <Text>{tx('Loading machines…')}</Text>}
            {error && <Text role="alert">{error}</Text>}
            {!loading && !error && (
               <>
                  <Heading level={3}>
                     {tx('Machines ({count})', { count: machines.length })}
                  </Heading>
                  {machines.length ? (
                     <VStack className="relative w-full min-w-0 overflow-x-auto">
                        <Table
                           data={machines}
                           columns={columns}
                           idKey="id"
                           density="compact"
                           hasHover
                           textOverflow="truncate"
                        />
                     </VStack>
                  ) : (
                     <Text color="secondary">{tx('No machine is paired yet.')}</Text>
                  )}
               </>
            )}
         </VStack>
         <AlertDialog
            open={Boolean(pairing)}
            onOpenChange={(open) => !open && !busy && setPairing(undefined)}
         >
            <AlertDialogContent>
               <AlertDialogHeader>
                  <AlertDialogTitle>
                     {tx('Approve {name}?', {
                        name: [pairing?.machineName, pairing?.os].filter(Boolean).join(' · '),
                     })}
                  </AlertDialogTitle>
                  <AlertDialogDescription>
                     {tx(
                        'Only approve a machine you started `flowie-agent login` on yourself. It will act as you.'
                     )}{' '}
                     {pairing &&
                        tx('Requested {time}. The code expires {expires}.', {
                           time: when(pairing.createdAt),
                           expires: when(pairing.expiresAt),
                        })}
                  </AlertDialogDescription>
               </AlertDialogHeader>
               <AlertDialogFooter>
                  <AlertDialogCancel disabled={busy}>{tx('Cancel')}</AlertDialogCancel>
                  <AlertDialogAction
                     disabled={busy}
                     onClick={(event) => {
                        event.preventDefault();
                        void perform(
                           () => approvePairing(code),
                           tx('Machine approved. The agent finishes pairing on its own.')
                        ).then((done) => {
                           if (!done) return;
                           setPairing(undefined);
                           setCode('');
                        });
                     }}
                  >
                     {tx('Approve')}
                  </AlertDialogAction>
               </AlertDialogFooter>
            </AlertDialogContent>
         </AlertDialog>
         {renaming && (
            <Dialog
               isOpen
               aria-label={tx('Rename')}
               purpose="form"
               width={480}
               onOpenChange={(open) => !open && !busy && setRenaming(undefined)}
            >
               <Layout
                  height="auto"
                  padding={4}
                  header={
                     <DialogHeader
                        title={tx('Rename')}
                        onOpenChange={() => !busy && setRenaming(undefined)}
                     />
                  }
                  footer={
                     <LayoutFooter>
                        <HStack gap={2} hAlign="end">
                           <Button
                              label={tx('Cancel')}
                              variant="ghost"
                              onClick={() => setRenaming(undefined)}
                           />
                           <Button
                              label={tx('Save')}
                              variant="primary"
                              isLoading={busy}
                              isDisabled={!newName.trim()}
                              onClick={() =>
                                 void perform(
                                    () => renameDeveloperMachine(renaming.id, newName),
                                    tx('Machine renamed.')
                                 ).then((done) => done && setRenaming(undefined))
                              }
                           />
                        </HStack>
                     </LayoutFooter>
                  }
               >
                  <LayoutContent>
                     <TextInput
                        label={tx('Name')}
                        value={newName}
                        onChange={setNewName}
                        isRequired
                        width="100%"
                     />
                  </LayoutContent>
               </Layout>
            </Dialog>
         )}
         <AlertDialog
            open={Boolean(revoking)}
            onOpenChange={(open) => !open && !busy && setRevoking(undefined)}
         >
            <AlertDialogContent>
               <AlertDialogHeader>
                  <AlertDialogTitle>
                     {tx('Revoke {name}?', { name: revoking?.name ?? '' })}
                  </AlertDialogTitle>
                  <AlertDialogDescription>
                     {tx(
                        'The machine loses access at once and stops taking work. Pair it again to use it.'
                     )}
                  </AlertDialogDescription>
               </AlertDialogHeader>
               <AlertDialogFooter>
                  <AlertDialogCancel disabled={busy}>{tx('Cancel')}</AlertDialogCancel>
                  <AlertDialogAction
                     disabled={busy}
                     variant="destructive"
                     onClick={(event) => {
                        event.preventDefault();
                        if (!revoking) return;
                        void perform(
                           () => revokeDeveloperMachine(revoking.id),
                           tx('Machine revoked.')
                        ).then((done) => done && setRevoking(undefined));
                     }}
                  >
                     {tx('Revoke machine')}
                  </AlertDialogAction>
               </AlertDialogFooter>
            </AlertDialogContent>
         </AlertDialog>
      </SettingsShell>
   );
}
