import { useQuery } from '@tanstack/react-query';
import { Lock, Mail, Phone, UsersRound } from 'lucide-react';
import { Link } from 'react-router';
import { Avatar } from '@/components/ui/Avatar';
import { Badge, type BadgeTone } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { Skeleton } from '@/components/ui/Skeleton';
import { StaffPage, StaffPageHeader } from '@/features/staff/StaffShell';
import { cn } from '@/lib/cn';
import { fetchDirectory, roleLabel, type DirectoryPerson, type RoleChoice } from './api';
import { GroupPicker } from './GroupPicker';
import { useGroupScope } from './scope';

const tagTone: Record<RoleChoice, BadgeTone> = {
  moderator: 'accent',
  collector: 'receive',
  member: 'neutral',
};

/**
 * The group's people as a member sees them: name, avatar and role. Phone and email appear only for
 * people who chose to share them (the server leaves them out otherwise).
 */
export function DirectoryView() {
  const { base, group } = useGroupScope();
  const people = useQuery({ queryKey: ['directory', group.id], queryFn: () => fetchDirectory(group.id) });
  const me = people.data?.find((p) => p.isMe);

  return (
    <StaffPage>
      <StaffPageHeader
        title="Members"
        description={people.data ? `${group.name}, ${String(people.data.length)} people` : group.name}
        actions={<GroupPicker />}
      />
      {people.isPending ? (
        <div className="grid gap-3 sm:grid-cols-2">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="rounded-card h-20" />
          ))}
        </div>
      ) : people.isError ? (
        <Card padding="lg">
          <p className="font-medium">Couldn&apos;t load the members.</p>
          <p className="text-small text-ink-muted mt-1">{people.error.message}</p>
          <Button className="mt-4" variant="secondary" onClick={() => void people.refetch()}>
            Try again
          </Button>
        </Card>
      ) : people.data.length === 0 ? (
        <Card padding="none">
          <EmptyState
            icon={<UsersRound />}
            title="No members yet"
            description="Your moderator adds people."
          />
        </Card>
      ) : (
        <>
          <div className="flex flex-col gap-8">
            {groupsOf(people.data).map((section) => (
              <section key={section.tag} aria-labelledby={`dir-${section.tag}`}>
                <h2 id={`dir-${section.tag}`} className="mb-3 flex items-baseline gap-2">
                  <span className="font-display text-title font-semibold">{section.title}</span>
                  <span className="text-small text-ink-muted tabular">{section.people.length}</span>
                </h2>
                <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                  {section.people.map((p) => (
                    <PersonCard key={p.id} person={p} />
                  ))}
                </ul>
              </section>
            ))}
          </div>
          {me !== undefined && me.phone === null && me.email === null && (
            <p className="text-small text-ink-muted mt-5">
              Your contact details are private.{' '}
              <Link
                to={`${base}/account`}
                className="text-accent font-medium underline-offset-2 hover:underline"
              >
                Share them in Profile
              </Link>{' '}
              if you want your group to reach you.
            </p>
          )}
        </>
      )}
    </StaffPage>
  );
}

const sectionTitle: Record<RoleChoice, string> = {
  moderator: 'Moderators',
  collector: 'Collector',
  member: 'Members',
};

/** Moderators first, then the collector, then everyone else; you first within your section. */
function groupsOf(people: DirectoryPerson[]) {
  return (['moderator', 'collector', 'member'] as const)
    .map((tag) => ({
      tag,
      title: sectionTitle[tag],
      people: people.filter((p) => p.tag === tag).sort((a, b) => Number(b.isMe) - Number(a.isMe)),
    }))
    .filter((g) => g.people.length > 0);
}

function PersonCard({ person }: { person: DirectoryPerson }) {
  const digits = person.phone?.replace(/[^\d+]/g, '') ?? '';
  const shared = person.phone !== null || person.email !== null;
  return (
    <li
      className={cn(
        'rounded-card border-line bg-surface flex flex-col gap-4 border p-4',
        person.isMe && 'border-accent/50 bg-accent-soft/25',
      )}
    >
      <div className="flex items-center gap-3">
        <Avatar name={person.name} avatarId={person.avatarId} size="lg" />
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold">
            {person.name}
            {person.isMe && <span className="text-ink-muted font-normal"> (you)</span>}
          </p>
          <div className="mt-1 flex flex-wrap items-center gap-1.5">
            <Badge tone={tagTone[person.tag]}>{roleLabel[person.tag]}</Badge>
            {!shared && (
              <span className="text-caption text-ink-subtle inline-flex items-center gap-1">
                <Lock className="size-3" aria-hidden="true" />
                Contact private
              </span>
            )}
          </div>
        </div>
      </div>
      {shared && (
        <div className="flex flex-col gap-2">
          {person.phone !== null && (
            <a
              href={`tel:${digits}`}
              className="border-line hover:border-accent hover:text-accent rounded-control text-small flex items-center gap-2.5 border px-3 py-2 transition-colors"
            >
              <Phone className="text-accent size-4 shrink-0" aria-hidden="true" />
              <span className="tabular min-w-0 flex-1 truncate">{person.phone}</span>
              <span className="text-caption text-ink-muted">Call</span>
            </a>
          )}
          {person.email !== null && (
            <a
              href={`mailto:${person.email}`}
              className="border-line hover:border-accent hover:text-accent rounded-control text-small flex items-center gap-2.5 border px-3 py-2 transition-colors"
            >
              <Mail className="text-accent size-4 shrink-0" aria-hidden="true" />
              <span className="min-w-0 flex-1 truncate">{person.email}</span>
              <span className="text-caption text-ink-muted">Email</span>
            </a>
          )}
        </div>
      )}
    </li>
  );
}
