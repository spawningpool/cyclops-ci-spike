import { defineConfig } from 'prisma/config';

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  datasource: {
    // `prisma generate` (postinstall) needs a URL to exist even though it never connects.
    url: process.env.DATABASE_URL ?? 'postgresql://unset:unset@unset.invalid:5432/unset',
  },
});
