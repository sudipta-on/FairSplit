import { GroupWorkspace } from './GroupWorkspace';

export function ModeratorPage() {
  return <GroupWorkspace kind="moderator" />;
}

export function MemberPage() {
  return <GroupWorkspace kind="member" />;
}
