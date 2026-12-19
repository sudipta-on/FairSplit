import { useState, type SyntheticEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Pencil } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { IconButton } from '@/components/ui/IconButton';
import { Input } from '@/components/ui/Input';
import { Sheet } from '@/components/ui/Sheet';
import { toast } from '@/components/ui/Toast';
import { cn } from '@/lib/cn';
import { payeeNameFor, renameGroup } from './api';
import { useGroupScope } from './scope';

/**
 * A pencil next to the group's name that opens the rename form. Only moderators of an active group
 * see it; the server checks the role again.
 */
export function RenameGroupButton({ className }: { className?: string }) {
  const { group, isModerator } = useGroupScope();
  const [open, setOpen] = useState(false);
  if (!isModerator || group.status !== 'active') return null;

  return (
    <>
      <IconButton
        label="Rename group"
        icon={<Pencil />}
        className={cn('size-9 [&_svg]:size-4', className)}
        onClick={() => {
          setOpen(true);
        }}
      />
      <RenameGroupSheet key={open ? 'open' : 'closed'} open={open} onOpenChange={setOpen} />
    </>
  );
}

function RenameGroupSheet({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const { group } = useGroupScope();
  const queryClient = useQueryClient();
  const [name, setName] = useState(group.name);
  const [submitted, setSubmitted] = useState(false);
  const clean = name.trim().replace(/\s+/g, ' ');
  const error =
    submitted && (clean.length < 2 || clean.length > 60) ? 'A group name is 2 to 60 characters.' : undefined;

  const save = useMutation({
    mutationFn: () => renameGroup(group.id, clean),
    onSuccess: async (saved) => {
      // The name appears in the group list, dashboards, bills and alerts: refresh all of them.
      await queryClient.invalidateQueries();
      toast('Group renamed', 'success', `It's now called ${saved}.`);
      onOpenChange(false);
    },
    onError: (e) => {
      toast("The group wasn't renamed", 'error', e.message);
    },
  });

  const submit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitted(true);
    if (clean.length < 2 || clean.length > 60) return;
    if (clean === group.name) {
      onOpenChange(false);
      return;
    }
    save.mutate();
  };

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title="Rename group"
      description="Everyone in the group sees the new name on their dashboard, bills and alerts."
    >
      <form noValidate onSubmit={submit} className="flex flex-col gap-5">
        <Input
          label="Group name"
          autoComplete="off"
          maxLength={60}
          value={name}
          error={error}
          onChange={(event) => {
            setName(event.target.value);
          }}
        />
        <div className="bg-surface-sunken rounded-control text-small p-3">
          <p className="text-ink-muted">Shown in UPI apps when someone pays a bill</p>
          <p className="mt-0.5 font-medium">{payeeNameFor(clean === '' ? group.name : clean)}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="submit" loading={save.isPending}>
            Save name
          </Button>
          <Button
            type="button"
            variant="ghost"
            onClick={() => {
              onOpenChange(false);
            }}
          >
            Cancel
          </Button>
        </div>
      </form>
    </Sheet>
  );
}
