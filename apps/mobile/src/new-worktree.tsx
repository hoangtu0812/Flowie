// "New worktree" (DTD-2168): a branch of its own beside the work going on, and an agent or a terminal opened in it. The computer checks the
// name and offers the branches it may start from.
// VI: "Worktree mới" (DTD-2168): một nhánh riêng bên cạnh việc đang làm, và một agent hoặc terminal mở trong đó. Máy tính kiểm tra tên và đưa
// VI: ra các nhánh có thể tách từ đó.
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { DESK, problemText, taskBranch, taskDraft } from './places';
import type { PhoneBranches, PhoneNewWorktree, PhoneOpenOptions } from './protocol';
import { call, changeDraft, openPlace, refresh, show, useStore } from './store';
import { Text, TextInput } from './text';
import { useColors } from './theme';
import { AgentIcon, Button, Icon, IconButton, PickRow, Sheet, SheetRow } from './ui';
import { t } from './words';

type Step = 'project' | 'base' | 'agent';

// With a `task` the branch is named after it, and the agent's message box holds it once open.
// VI: Có `task` thì nhánh được đặt tên theo nó, và ô nhập của agent có sẵn task khi mở ra.
export function NewWorktree({ hostId, from, task, agents, close }: { hostId: string; from?: string; task?: { id: string; title: string }; agents: PhoneOpenOptions['agents']; close: () => void }) {
   const { colors } = useColors();
   const trees = (useStore((state) => state.homes[hostId])?.worktrees ?? []).filter(({ id }) => id !== DESK);
   // One worktree of each project stands for it. VI: Mỗi dự án lấy một worktree làm đại diện.
   const projects = trees.filter(({ repo }, index) => trees.findIndex((one) => one.repo === repo) === index);
   const [project, setProject] = useState<string>();
   const [step, setStep] = useState<Step>();
   const [branch, setBranch] = useState('');
   const [bases, setBases] = useState<string[]>([]);
   const [base, setBase] = useState('');
   const [kind, setKind] = useState('');
   const [busy, setBusy] = useState(false);
   const [problem, setProblem] = useState('');
   const at = project ?? from;
   useEffect(() => {
      setProject(trees.find(({ id }) => id === from)?.id ?? projects[0]?.id);
      setKind(agents[0]?.id ?? (task ? '' : 'terminal'));
      if (from) setBranch(task ? taskBranch(task.id, task.title) : '');
      setStep(undefined);
      setProblem('');
   }, [from]);
   useEffect(() => {
      if (!from || !project) return;
      let asked = true;
      setBases([]);
      call<PhoneBranches>(hostId, 'mobile.branches', project).then(
         ({ names }) => {
            if (!asked) return;
            setBases(names);
            setBase(names[0] ?? '');
         },
         (cause) => asked && setProblem(problemText(cause))
      );
      return () => void (asked = false);
   }, [from, project]);
   const nameOf = (id: string) => (id === 'terminal' ? t('Terminal') : agents.find((agent) => agent.id === id)?.name ?? id);
   const make = async () => {
      setBusy(true);
      setProblem('');
      try {
         const made = await call<PhoneNewWorktree>(hostId, 'mobile.newWorktree', at, { branch: branch.trim(), base, kind });
         close();
         setBranch('');
         // The computer lists the tab once its window has saved it. VI: Máy tính liệt kê tab sau khi cửa sổ đã lưu nó.
         setTimeout(() => refresh(hostId, 0), 1000);
         if (made.ptyId) show({ name: 'terminal', hostId, ptyId: made.ptyId, title: made.branch });
         else {
            if (task && made.chatId) changeDraft(hostId, made.chatId, () => ({ text: taskDraft(task.id) }));
            openPlace(hostId, made.worktreeId, made.chatId);
         }
      } catch (cause) {
         setProblem(problemText(cause));
      } finally {
         setBusy(false);
      }
   };
   const choices: Record<Step, { title: string; rows: { id: string; label: string }[]; chosen?: string; pick: (id: string) => void }> = {
      project: { title: t('Project'), rows: projects.map(({ id, repo }) => ({ id, label: repo })), chosen: projects.find(({ repo }) => repo === trees.find(({ id }) => id === at)?.repo)?.id, pick: setProject },
      base: { title: t('Starts from'), rows: bases.map((id) => ({ id, label: id })), chosen: base, pick: setBase },
      agent: { title: t('Opens with'), rows: [...agents.map(({ id }) => id), ...(task ? [] : ['terminal'])].map((id) => ({ id, label: nameOf(id) })), chosen: kind, pick: setKind },
   };
   const choice = step && choices[step];
   return (
      <Sheet
         title={choice ? choice.title : task ? t('New worktree for {0}', task.id) : t('New worktree')}
         open={!!from}
         close={() => (step ? setStep(undefined) : close())}
         left={step && <IconButton name="ChevronLeft" label={t('Back')} onPress={() => setStep(undefined)} />}
         footer={
            !step && (
               <View style={{ padding: 16, paddingBottom: 4, gap: 8 }}>
                  {/* An open panel covers the message at the top. VI: Bảng đang mở che dòng thông báo ở trên. */}
                  {!!problem && <Text accessibilityLiveRegion="polite" style={{ color: colors.error, fontSize: 14, lineHeight: 20 }}>{problem}</Text>}
                  <Button wide variant="primary" label={t('Create and open {0}', nameOf(kind))} busy={busy} disabled={!branch.trim() || !base || !kind} onPress={() => void make()} />
               </View>
            )
         }
      >
         {choice ? (
            choice.rows.map(({ id, label }) => (
               <SheetRow
                  key={id}
                  icon={step === 'agent' && id !== 'terminal' ? <AgentIcon agent={id} size={24} /> : <Icon name={step === 'agent' ? 'SquareTerminal' : step === 'project' ? 'Folder' : 'GitBranch'} color={colors.muted} />}
                  label={label}
                  checked={id === choice.chosen}
                  onPress={() => {
                     choice.pick(id);
                     setStep(undefined);
                  }}
               />
            ))
         ) : (
            <View style={{ gap: 10, paddingHorizontal: 16 }}>
               <TextInput
                  accessibilityLabel={t('Branch name')}
                  placeholder={t('Branch name, such as fix/price')}
                  placeholderTextColor={colors.muted}
                  value={branch}
                  onChangeText={setBranch}
                  autoCapitalize="none"
                  autoCorrect={false}
                  style={{ minHeight: 48, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 11, fontSize: 16, color: colors.text, backgroundColor: colors.subtle }}
               />
               {projects.length > 1 && <PickRow label={t('Project')} value={trees.find(({ id }) => id === at)?.repo ?? ''} onPress={() => setStep('project')} />}
               <PickRow label={t('Starts from')} value={base || '…'} onPress={() => bases.length && setStep('base')} />
               <PickRow label={t('Opens with')} value={nameOf(kind)} onPress={() => setStep('agent')} />
            </View>
         )}
      </Sheet>
   );
}
