import { useNavigate } from 'react-router';
import { Users } from 'lucide-react';
import { Listbox } from '@/components/ui/Listbox';
import { useGroupScope } from './scope';

/** Shown only when the account belongs to more than one group in this workspace. */
export function GroupPicker() {
  const { groups, group, base } = useGroupScope();
  const navigate = useNavigate();
  if (groups.length < 2) return null;
  return (
    <div className="max-w-[16rem]">
      <Listbox
        ariaLabel="Group"
        value={group.id}
        align="end"
        options={groups.map((g) => ({ value: g.id, label: g.name }))}
        onChange={(id) => {
          void navigate(`${base}/g/${id}`);
        }}
        leading={<Users className="text-accent size-4 shrink-0" aria-hidden="true" />}
        buttonClassName="bg-surface border-line hover:border-accent/60 focus-visible:ring-accent-soft aria-expanded:border-accent text-small h-11 rounded-full border pr-3.5 pl-4 font-semibold transition-colors focus-visible:ring-2"
      />
    </div>
  );
}
