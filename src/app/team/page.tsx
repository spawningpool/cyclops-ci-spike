import { InviteForm } from '@/components/invite-form';
import { db } from '@/lib/db';
import { requireUser } from '@/lib/session';

export const metadata = { title: 'Team' };

export default async function TeamPage() {
  const user = await requireUser();
  const invites = await db.invite.findMany({
    where: { invitedById: user.id },
    orderBy: { createdAt: 'desc' },
  });
  return (
    <main>
      <h1>Team</h1>
      <p>Invite a teammate by email. They appear below until they accept.</p>
      <InviteForm />
      <h2>Invites</h2>
      {invites.length === 0 ? (
        <p>No invites yet.</p>
      ) : (
        <ul className="list" aria-label="Invites">
          {invites.map((i) => (
            <li key={i.id}>
              <span className="grow">{i.email}</span>
              <span className="badge">{i.acceptedAt ? 'Accepted' : 'Pending'}</span>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
