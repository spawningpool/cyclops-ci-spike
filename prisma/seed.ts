import { hashPassword } from '../src/lib/password';
import { createPrisma } from '../src/lib/prisma';

const EMAIL = 'demo@example.test';

async function main(): Promise<void> {
  const url = process.env.DATABASE_URL;
  const password = process.env.DEMO_PASSWORD;
  if (!url) throw new Error('Missing env DATABASE_URL');
  if (!password) throw new Error('Missing env DEMO_PASSWORD (the demo user needs a password)');

  const db = createPrisma(url);
  try {
    const passwordHash = await hashPassword(password);
    const user = await db.user.upsert({
      where: { email: EMAIL },
      update: { passwordHash },
      create: { email: EMAIL, name: 'Demo User', passwordHash },
    });
    const existing = await db.project.count({ where: { ownerId: user.id } });
    if (existing === 0) {
      await db.project.create({ data: { name: 'Welcome project', ownerId: user.id } });
    }
    console.log(`Seeded ${EMAIL}`);
  } finally {
    await db.$disconnect();
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
