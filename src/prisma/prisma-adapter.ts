import { PrismaPg } from '@prisma/adapter-pg';

// Prisma 7 talks to PostgreSQL through the `pg` driver; this adapter connects
// them. Shared by PrismaService and the seed scripts.
export function createPrismaAdapter() {
  return new PrismaPg({ connectionString: process.env.DATABASE_URL });
}
