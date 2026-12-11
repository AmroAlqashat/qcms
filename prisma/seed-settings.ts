import { config } from 'dotenv';
import {
  Prisma,
  PrismaClient,
  StaffStatus,
} from '../src/prisma/generated/client';
import { createPrismaAdapter } from '../src/prisma/prisma-adapter';

export async function seedSettings(
  tx: Prisma.TransactionClient,
  actorId: string,
) {
  const defaults = [
    { key: 'centerName', value: 'مركز النور لتحفيظ القرآن الكريم' },
    { key: 'currency', value: 'JOD' },
    { key: 'registrationOpen', value: false },
    { key: 'sessionInactivityTimeoutMinutes', value: 30 },
    { key: 'delegateAccessExpiryHours', value: 24 },
  ] as const;

  let inserted = 0;
  for (const setting of defaults) {
    if (
      await tx.settings.findFirst({
        where: { key: setting.key },
        select: { id: true },
      })
    )
      continue;
    await tx.settings.create({ data: { ...setting, setById: actorId } });
    inserted++;
  }
  return inserted;
}

async function main(prisma: PrismaClient) {
  const email = process.env.SEED_ACTOR_EMAIL?.trim().toLowerCase();
  if (!email)
    throw new Error(
      'اضبط SEED_ACTOR_EMAIL على البريد الإلكتروني لحساب موظف نشط وغير محذوف.',
    );

  const count = await prisma.$transaction(
    async (tx) => {
      const actor = await tx.staffMembers.findFirst({
        where: {
          email: { equals: email, mode: 'insensitive' },
          status: StaffStatus.ACTIVE,
          isDeleted: false,
          mustChangePassword: false,
        },
        select: { id: true },
      });
      if (!actor)
        throw new Error(
          'لم يتم العثور على حساب نشط للبريد المحدد في SEED_ACTOR_EMAIL. تحقق من البريد الإلكتروني.',
        );
      return seedSettings(tx, actor.id);
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
  );
  console.log(
    `Created ${count} missing settings. Existing settings were preserved.`,
  );
}

// Setup supplies its transaction; direct CLI execution creates a separate client.
if (require.main === module) {
  config();
  const prisma = new PrismaClient({ adapter: createPrismaAdapter() });
  main(prisma)
    .catch((error: unknown) => {
      console.error(
        error instanceof Error && error.constructor === Error
          ? error.message
          : 'Settings seed failed. Check the database connection and migrations.',
      );
      process.exitCode = 1;
    })
    .finally(async () => {
      await prisma.$disconnect();
    });
}
