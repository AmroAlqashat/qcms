import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '../prisma/generated/client';
import { AuthorizationService } from '../authorization/authorization.service';
import { PrismaService } from '../prisma/prisma.service';

export type ArchiveListRow = {
  id: string;
  name: string;
  kind: 'terms' | 'halaqas' | 'activities';
  archivedAt: Date;
  directlyArchived: boolean;
  halaqaId: string | null;
  halaqaIds: string[];
  halaqaName: string | null;
  termKey: string | null;
  termName: string | null;
  label: string;
  date: string;
  canRestore: boolean;
  groupOnly: boolean;
  children: ArchiveListRow[];
};

@Injectable()
export class ArchiveService {
  constructor(
    private readonly db: PrismaService,
    private readonly auth: AuthorizationService,
  ) {}

  async restore(
    kind: 'terms' | 'halaqas' | 'activities',
    id: string,
    actorId: string,
  ) {
    await this.db.$transaction(async (tx) => {
      const data = { archivedAt: null };
      const notFound = () =>
        new NotFoundException('السجل غير موجود أو غير مؤرشف');
      const restored = {
        TERM: [] as string[],
        HALAQA: [] as string[],
        ACTIVITY: [] as string[],
      };

      if (kind === 'terms') {
        const term = await tx.terms.findFirst({
          where: { id, archivedAt: { not: null } },
          select: { archivedAt: true },
        });
        if (!term) throw notFound();
        // Children archived by the cascade share the parent's exact archivedAt.
        const halaqas = await tx.halaqas.findMany({
          where: { termId: id, archivedAt: term.archivedAt },
          select: { id: true },
        });
        const activities = await tx.activities.findMany({
          where: {
            archivedAt: term.archivedAt,
            halaqaActivities: { some: { halaqa: { termId: id } } },
          },
          select: { id: true },
        });
        restored.TERM.push(id);
        restored.HALAQA.push(...halaqas.map((h) => h.id));
        restored.ACTIVITY.push(...activities.map((a) => a.id));
      } else if (kind === 'halaqas') {
        const halaqa = await tx.halaqas.findFirst({
          where: { id, archivedAt: { not: null } },
          select: { archivedAt: true, term: { select: { archivedAt: true } } },
        });
        if (!halaqa) throw notFound();
        if (halaqa.term.archivedAt)
          throw new ConflictException('استعد الفصل أولًا');
        const activities = await tx.activities.findMany({
          where: {
            archivedAt: halaqa.archivedAt,
            halaqaActivities: { some: { halaqaId: id } },
          },
          select: { id: true },
        });
        restored.HALAQA.push(id);
        restored.ACTIVITY.push(...activities.map((a) => a.id));
      } else {
        const activity = await tx.activities.findFirst({
          where: { id, archivedAt: { not: null } },
          select: {
            halaqaActivities: {
              select: { halaqa: { select: { archivedAt: true } } },
            },
          },
        });
        if (!activity) throw notFound();
        const links = activity.halaqaActivities;
        if (links.length && links.every((l) => l.halaqa.archivedAt))
          throw new ConflictException('استعد إحدى حلقات النشاط أولًا');
        restored.ACTIVITY.push(id);
      }

      await tx.terms.updateMany({ where: { id: { in: restored.TERM } }, data });
      await tx.halaqas.updateMany({
        where: { id: { in: restored.HALAQA } },
        data,
      });
      await tx.activities.updateMany({
        where: { id: { in: restored.ACTIVITY } },
        data,
      });
      await tx.auditEvents.createMany({
        data: (['TERM', 'HALAQA', 'ACTIVITY'] as const).flatMap((target) =>
          restored[target].map((targetId) => ({
            actorId,
            targetId,
            targetType: target,
            actionType: `${target}_RESTORED` as const,
            isSuccess: true,
          })),
        ),
      });
    });
  }

  async list(actorId: string, type: string, search: string, page: number) {
    const can = (resource: string) =>
      this.auth.hasPermission(actorId, resource, 'read', 'CENTER_WIDE');
    const [terms, halaqas, activities, assignedActivities, assignedHalaqas] =
      await Promise.all([
        can('terms'),
        can('halaqas'),
        can('activities'),
        this.auth.hasPermission(
          actorId,
          'activities',
          'read',
          'ASSIGNED_CLASS',
        ),
        this.auth.hasPermission(actorId, 'halaqas', 'read', 'ASSIGNED_CLASS'),
      ]);
    const sources: Prisma.Sql[] = [];
    if (terms)
      sources.push(
        Prisma.sql`SELECT id,"termId" AS name,'terms' AS kind,"archivedAt",("archivedAt" IS NOT NULL) AS "directlyArchived",NULL::text AS "halaqaId",ARRAY[]::text[] AS "halaqaIds",NULL::text AS "halaqaName",id AS "termKey","termId" AS "termName" FROM "Terms"`,
      );
    if (halaqas || assignedHalaqas)
      sources.push(
        Prisma.sql`SELECT h.id,h.name,'halaqas' AS kind,COALESCE(h."archivedAt",t."archivedAt") AS "archivedAt",(h."archivedAt" IS NOT NULL) AS "directlyArchived",h.id AS "halaqaId",ARRAY[h.id]::text[] AS "halaqaIds",h.name AS "halaqaName",t.id AS "termKey",t."termId" AS "termName" FROM "Halaqas" h JOIN "Terms" t ON t.id=h."termId" WHERE ${halaqas} OR EXISTS(SELECT 1 FROM "StaffClassAssignments" s WHERE s."halaqaId"=h.id AND s."staffId"=${actorId} AND s."endedAt" IS NULL)`,
      );
    if (activities || assignedActivities)
      sources.push(
        Prisma.sql`SELECT a.id,a.name,'activities' AS kind,COALESCE(a."archivedAt",CASE WHEN COUNT(h.id)>0 AND BOOL_AND(h."archivedAt" IS NOT NULL) THEN MAX(h."archivedAt") END) AS "archivedAt",(a."archivedAt" IS NOT NULL) AS "directlyArchived",NULL::text AS "halaqaId",COALESCE(array_agg(DISTINCT h.id) FILTER (WHERE h.id IS NOT NULL),ARRAY[]::text[]) AS "halaqaIds",NULL::text AS "halaqaName",NULL::text AS "termKey",NULL::text AS "termName" FROM "Activities" a LEFT JOIN "HalaqaActivities" ha ON ha."activityId"=a.id LEFT JOIN "Halaqas" h ON h.id=ha."halaqaId" WHERE (${activities} OR EXISTS(SELECT 1 FROM "HalaqaActivities" assignedHa JOIN "StaffClassAssignments" s ON s."halaqaId"=assignedHa."halaqaId" WHERE assignedHa."activityId"=a.id AND s."staffId"=${actorId} AND s."endedAt" IS NULL)) GROUP BY a.id,a.name,a."archivedAt"`,
      );
    const rows = sources.length
      ? await this.db.$queryRaw<
          {
            id: string;
            name: string;
            kind: 'terms' | 'halaqas' | 'activities';
            archivedAt: Date;
            directlyArchived: boolean;
            halaqaId: string | null;
            halaqaIds: string[];
            halaqaName: string | null;
            termKey: string | null;
            termName: string | null;
          }[]
        >`SELECT * FROM (${Prisma.join(sources, ' UNION ALL ')}) entries WHERE "archivedAt" IS NOT NULL AND (${type}='' OR kind=${type}) AND strpos(lower(name),lower(${search}))>0 ORDER BY "archivedAt" DESC,CASE kind WHEN 'halaqas' THEN 0 WHEN 'terms' THEN 1 ELSE 2 END,id LIMIT 26 OFFSET ${(page - 1) * 25}`
      : [];
    const [canRestoreTerms, canRestoreHalaqas, canRestoreActivities] =
      await Promise.all([
        this.auth.hasPermission(actorId, 'terms', 'update', 'CENTER_WIDE'),
        this.auth.hasPermission(actorId, 'halaqas', 'update', 'CENTER_WIDE'),
        this.auth.hasPermission(actorId, 'activities', 'update', 'CENTER_WIDE'),
      ]);
    const link = (n: number) =>
      '/archive?' +
      new URLSearchParams({ type, q: search, page: String(n) }).toString();
    const formattedRows: ArchiveListRow[] = rows.slice(0, 25).map((row) => ({
      ...row,
      label: { terms: 'فصل', halaqas: 'حلقة', activities: 'نشاط' }[row.kind],
      date: row.archivedAt.toLocaleDateString('ar-JO'),
      canRestore:
        row.directlyArchived &&
        (row.kind === 'terms'
          ? canRestoreTerms
          : row.kind === 'halaqas'
            ? canRestoreHalaqas
            : canRestoreActivities),
      groupOnly: false,
      children: [],
    }));
    const halaqasById = new Map(
      formattedRows
        .filter((row) => row.kind === 'halaqas')
        .map((row) => [row.id, row]),
    );
    const visibleRows = formattedRows.filter((row) => {
      if (type !== '' || row.kind !== 'activities' || !row.halaqaIds.length) {
        return true;
      }
      const parents = row.halaqaIds
        .map((halaqaId) => halaqasById.get(halaqaId))
        .filter((parent): parent is ArchiveListRow => parent !== undefined);
      if (!parents.length) return true;
      parents.forEach((parent) => parent.children.push(row));
      return false;
    });
    const termGroups = new Map<string, ArchiveListRow>();
    for (const row of visibleRows) {
      if (row.kind === 'terms' && row.termKey) {
        termGroups.set(row.termKey, row);
      }
    }
    for (const row of visibleRows) {
      if (
        row.kind !== 'halaqas' ||
        !row.termKey ||
        (type !== '' && type !== 'halaqas')
      ) {
        continue;
      }
      let term = termGroups.get(row.termKey);
      if (!term) {
        term = {
          id: row.termKey,
          name: row.termName ?? 'فصل',
          kind: 'terms',
          archivedAt: row.archivedAt,
          directlyArchived: false,
          halaqaId: null,
          halaqaIds: [],
          halaqaName: null,
          termKey: row.termKey,
          termName: row.termName,
          label: 'فصل',
          date: row.date,
          canRestore: false,
          groupOnly: true,
          children: [],
        };
        termGroups.set(row.termKey, term);
        visibleRows.push(term);
      }
      term.children.push(row);
    }
    const groupedRows =
      type === '' || type === 'halaqas'
        ? visibleRows.filter(
            (row) =>
              row.kind !== 'halaqas' ||
              !row.termKey ||
              !termGroups.has(row.termKey),
          )
        : visibleRows;
    return {
      rows: groupedRows,
      canArchiveActivities: await this.auth.hasPermission(
        actorId,
        'activities',
        'delete',
        'CENTER_WIDE',
      ),
      canArchiveTerms: await this.auth.hasPermission(
        actorId,
        'terms',
        'delete',
        'CENTER_WIDE',
      ),
      canArchiveHalaqas: await this.auth.hasPermission(
        actorId,
        'halaqas',
        'delete',
        'CENTER_WIDE',
      ),
      terms,
      halaqas: halaqas || assignedHalaqas,
      activities: activities || assignedActivities,
      type,
      search,
      previous: page > 1 ? link(page - 1) : null,
      next: rows.length > 25 ? link(page + 1) : null,
    };
  }

  async options(kind: 'terms' | 'halaqas' | 'activities') {
    if (kind === 'activities')
      return this.db.activities.findMany({
        where: { archivedAt: null },
        select: { id: true, name: true },
        orderBy: { date: 'desc' },
      });
    if (kind === 'terms')
      return (
        await this.db.terms.findMany({
          where: { archivedAt: null },
          select: { id: true, termId: true },
          orderBy: { termId: 'desc' },
        })
      ).map((t) => ({ id: t.id, name: t.termId }));
    return (
      await this.db.halaqas.findMany({
        where: { archivedAt: null },
        select: { id: true, name: true, term: { select: { termId: true } } },
        orderBy: { name: 'asc' },
      })
    ).map((h) => ({ id: h.id, name: h.name + ' · ' + h.term.termId }));
  }
  async archive(
    kind: 'terms' | 'halaqas' | 'activities',
    id: string,
    actorId: string,
  ) {
    await this.db.$transaction(
      async (tx) => {
        const data = { archivedAt: new Date() };
        const result =
          kind === 'activities'
            ? await tx.activities.updateMany({
                where: {
                  id,
                  archivedAt: null,
                },
                data,
              })
            : kind === 'terms'
              ? await tx.terms.updateMany({
                  where: { id, archivedAt: null },
                  data,
                })
              : await tx.halaqas.updateMany({
                  where: { id, archivedAt: null },
                  data,
                });
        if (!result.count)
          throw new NotFoundException('السجل غير موجود أو مؤرشف');

        if (kind === 'terms') {
          const halaqasToArchive = await tx.halaqas.findMany({
            where: { termId: id, archivedAt: null },
            select: { id: true },
          });

          await tx.halaqas.updateMany({
            where: { termId: id, archivedAt: null },
            data,
          });
          const activitiesToArchive = await tx.activities.findMany({
            where: {
              archivedAt: null,
              halaqaActivities: {
                some: { halaqa: { termId: id } },
                every: { halaqa: { archivedAt: { not: null } } },
              },
            },
            select: { id: true },
          });
          await tx.activities.updateMany({
            where: {
              archivedAt: null,
              halaqaActivities: {
                some: { halaqa: { termId: id } },
                every: { halaqa: { archivedAt: { not: null } } },
              },
            },
            data,
          });
          if (halaqasToArchive.length) {
            await tx.auditEvents.createMany({
              data: halaqasToArchive.map(({ id: targetId }) => ({
                actorId,
                targetId,
                targetType: 'HALAQA' as const,
                actionType: 'HALAQA_ARCHIVED' as const,
                isSuccess: true,
              })),
            });
          }
          if (activitiesToArchive.length) {
            await tx.auditEvents.createMany({
              data: activitiesToArchive.map(({ id: targetId }) => ({
                actorId,
                targetId,
                targetType: 'ACTIVITY' as const,
                actionType: 'ACTIVITY_ARCHIVED' as const,
                isSuccess: true,
              })),
            });
          }
        } else if (kind === 'halaqas') {
          const activitiesToArchive = await tx.activities.findMany({
            where: {
              archivedAt: null,
              halaqaActivities: {
                some: { halaqaId: id },
                every: { halaqa: { archivedAt: { not: null } } },
              },
            },
            select: { id: true },
          });
          await tx.activities.updateMany({
            where: {
              archivedAt: null,
              halaqaActivities: {
                some: { halaqaId: id },
                every: { halaqa: { archivedAt: { not: null } } },
              },
            },
            data,
          });
          if (activitiesToArchive.length) {
            await tx.auditEvents.createMany({
              data: activitiesToArchive.map(({ id: targetId }) => ({
                actorId,
                targetId,
                targetType: 'ACTIVITY' as const,
                actionType: 'ACTIVITY_ARCHIVED' as const,
                isSuccess: true,
              })),
            });
          }
        }

        await tx.auditEvents.create({
          data: {
            actorId,
            targetId: id,
            targetType:
              kind === 'activities'
                ? 'ACTIVITY'
                : kind === 'terms'
                  ? 'TERM'
                  : 'HALAQA',
            actionType:
              kind === 'activities'
                ? 'ACTIVITY_ARCHIVED'
                : kind === 'terms'
                  ? 'TERM_ARCHIVED'
                  : 'HALAQA_ARCHIVED',
            isSuccess: true,
          },
        });
      },
      { isolationLevel: 'Serializable' },
    );
  }
}
