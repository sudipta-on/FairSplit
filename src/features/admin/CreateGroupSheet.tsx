import { useState, type SyntheticEvent } from 'react';
import { useNavigate } from 'react-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Mail } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Segmented } from '@/components/ui/Segmented';
import { Sheet } from '@/components/ui/Sheet';
import { toast } from '@/components/ui/Toast';
import { createGroup, describeMail, type SettlementMode } from './api';

export interface CreateGroupPrefill {
  groupName: string;
  moderatorName: string;
  moderatorEmail: string;
  fromRequest: string;
}

type Field = 'groupName' | 'moderatorName' | 'moderatorEmail';
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function CreateGroupForm({
  prefill,
  onDone,
}: {
  prefill?: CreateGroupPrefill | undefined;
  onDone: () => void;
}) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [values, setValues] = useState<Record<Field, string>>({
    groupName: prefill?.groupName ?? '',
    moderatorName: prefill?.moderatorName ?? '',
    moderatorEmail: prefill?.moderatorEmail ?? '',
  });
  const [mode, setMode] = useState<SettlementMode>('peer_to_peer');
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});

  const create = useMutation({
    mutationFn: createGroup,
    onSuccess: (result) => {
      void queryClient.invalidateQueries({ queryKey: ['admin'] });
      toast(`Group created: ${result.code}`, 'success', `${values.groupName.trim()} is ready.`);
      if (result.inviteError) {
        toast('Moderator invite not sent', 'error', 'Open the group and choose “Resend invite”.');
      } else {
        const mail = describeMail(result.mail);
        if (mail.tone !== 'success' || result.mail.sent > 0)
          toast(
            mail.tone === 'success' ? 'Invite emailed to the moderator' : mail.title,
            mail.tone,
            mail.detail,
          );
      }
      onDone();
      void navigate(`/admin/groups/${result.id}`);
    },
    onError: (error) => {
      toast("Group wasn't created", 'error', error.message);
    },
  });

  const update = (field: Field, value: string) => {
    setValues((current) => ({ ...current, [field]: value }));
  };

  const submit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    const next: Partial<Record<Field, string>> = {};
    const groupName = values.groupName.trim();
    if (groupName.length < 2 || groupName.length > 60) next.groupName = 'Group names are 2 to 60 characters.';
    if (values.moderatorName.trim().length < 1) next.moderatorName = "Enter the moderator's name.";
    if (!EMAIL.test(values.moderatorEmail.trim())) next.moderatorEmail = 'Enter a valid email address.';
    setErrors(next);
    if (Object.keys(next).length > 0) return;
    create.mutate({
      groupName,
      moderatorName: values.moderatorName.trim(),
      moderatorEmail: values.moderatorEmail.trim().toLowerCase(),
      mode,
      ...(prefill ? { fromRequest: prefill.fromRequest } : {}),
    });
  };

  return (
    <form noValidate onSubmit={submit} className="flex flex-col gap-4">
      <Input
        label="Group name"
        placeholder="Flat 4B, Koramangala"
        value={values.groupName}
        onChange={(e) => {
          update('groupName', e.target.value);
        }}
        error={errors.groupName}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <Input
          label="Moderator's name"
          autoComplete="off"
          value={values.moderatorName}
          onChange={(e) => {
            update('moderatorName', e.target.value);
          }}
          error={errors.moderatorName}
        />
        <Input
          label="Moderator's email"
          type="email"
          inputMode="email"
          autoComplete="off"
          value={values.moderatorEmail}
          onChange={(e) => {
            update('moderatorEmail', e.target.value);
          }}
          error={errors.moderatorEmail}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <span className="text-small font-medium" aria-hidden="true">
          How the group settles up
        </span>
        <Segmented
          label="How the group settles up"
          className="w-full"
          value={mode}
          onChange={setMode}
          options={[
            { value: 'peer_to_peer', label: 'Pay each other' },
            { value: 'collector', label: 'One collector' },
          ]}
        />
        <p className="text-caption text-ink-muted">The moderator can change this later.</p>
      </div>
      <p className="bg-surface-sunken rounded-control text-small text-ink-muted flex gap-2.5 p-3">
        <Mail className="text-accent mt-0.5 size-4 shrink-0" aria-hidden="true" />
        <span>
          The moderator gets an email with the group code and a one-time password. They choose their own
          password the first time they sign in.
          {prefill ? ' The requester is told the request was approved.' : ''}
        </span>
      </p>
      <Button type="submit" size="lg" fullWidth loading={create.isPending}>
        Create group and send invite
      </Button>
    </form>
  );
}

export function CreateGroupSheet({
  open,
  onOpenChange,
  prefill,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  prefill?: CreateGroupPrefill | undefined;
}) {
  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title={prefill ? 'Approve and create group' : 'Create group'}
      description={
        prefill ? `From ${prefill.moderatorName}'s request` : 'Set up a group and invite its moderator.'
      }
    >
      {/* Keyed so each opening starts from the latest prefill. */}
      {open && (
        <CreateGroupForm
          key={prefill?.fromRequest ?? 'new'}
          prefill={prefill}
          onDone={() => {
            onOpenChange(false);
          }}
        />
      )}
    </Sheet>
  );
}
