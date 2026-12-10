import { NewProject, ProjectRow } from '@/components/project-forms';
import { db } from '@/lib/db';
import { requireUser } from '@/lib/session';

export const metadata = { title: 'Projects' };

export default async function ProjectsPage() {
  const user = await requireUser();
  const projects = await db.project.findMany({
    where: { ownerId: user.id },
    orderBy: { createdAt: 'desc' },
  });
  return (
    <main>
      <h1>Projects</h1>
      <NewProject />
      {projects.length === 0 ? (
        <p>No projects yet. Create your first one.</p>
      ) : (
        <ul className="list" aria-label="Projects">
          {projects.map((p) => (
            <ProjectRow key={p.id} id={p.id} name={p.name} />
          ))}
        </ul>
      )}
    </main>
  );
}
