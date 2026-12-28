import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
  UnprocessableEntityException,
} from '@nestjs/common';
import * as argon2 from 'argon2';
import { randomBytes } from 'node:crypto';
import { ActivitiesService } from '../activities/activities.service';
import type { ActivityAttendanceDto } from '../activities/dto/activity-roster.dto';
import { isActivityDay } from '../activities/helpers/activity-view';
import { AuditService } from '../audit/audit.service';
import { AuthorizationService } from '../authorization/authorization.service';
import {
  AuditAction,
  AuditTarget,
  DelegateRequestStatus,
  Prisma,
  ScopeType,
  StudentHalaqaAttendance,
} from '../prisma/generated/client';
import type { HalaqaAttendanceDto } from '../halaqas/dto/halaqa-attendance.dto';
import { HalaqasService } from '../halaqas/halaqas.service';
import { sessionDayLabel } from '../halaqas/helpers/session-day';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { generateTempPassword } from '../staff/helpers/generate-temp-password.util';
import {
  type DelegateActionKey,
  delegateActionKeys,
  delegateActions,
  findDelegateAction,
} from './delegate-actions';
import { CompleteDelegateProfileDto } from './dto/complete-delegate-profile.dto';
import { dateTimeLabel } from './helpers/delegate-view';

@Injectable()
export class DelegatesService implements OnModuleInit, OnModuleDestroy {
  private expiryTimer?: NodeJS.Timeout;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly authorization: AuthorizationService,
    private readonly activitiesService: ActivitiesService,
    private readonly halaqasService: HalaqasService,
    private readonly settingsService: SettingsService,
  ) {}

  // The guard already refuses expired access; this clears the login and logs it.
  onModuleInit() {
    this.expiryTimer = setInterval(() => {
      this.endExpiredAccess().catch((error: unknown) => console.error(error));
    }, 60_000);
    this.expiryTimer.unref();
  }

  onModuleDestroy() {
    clearInterval(this.expiryTimer);
  }

  async getProfile(delegateId: string) {
    return this.prisma.delegates.findUniqueOrThrow({
      where: { id: delegateId },
      select: { name: true, phone: true },
    });
  }

  // Saved once: the teacher must be able to trust who did the work.
  async completeProfile(delegateId: string, dto: CompleteDelegateProfileDto) {
    const updated = await this.prisma.delegates.updateMany({
      where: {
        id: delegateId,
        name: null,
        phone: null,
        accessExpiresAt: { gt: new Date() },
      },
      data: { name: dto.name, phone: dto.phone },
    });

    if (updated.count !== 1)
      throw new ConflictException(
        'تم حفظ بياناتك مسبقًا أو انتهت صلاحية الوصول. أعد تسجيل الدخول',
      );

    return this.getHomePath(delegateId);
  }

  // A delegate may have only halaqas, and then can't open the activities.
  async getHomePath(delegateId: string) {
    const hasActivities = await this.prisma.delegatePermissions.findFirst({
      where: { delegateId, activityId: { not: null } },
      select: { id: true },
    });
    return hasActivities ? '/activities' : '/halaqas';
  }

  // What this staff member can give: the delegate actions they have every
  // permission for, on the activities and halaqas they can reach themselves.
  async getGivableActions(actorId: string) {
    const permissionKeys = await this.authorization.getPermissionKeys(actorId);
    const givable: {
      key: DelegateActionKey;
      arabicName: string;
      targets: { id: string; name: string; label: string }[];
    }[] = [];

    for (const key of delegateActionKeys) {
      const { arabicName, permission, pagePermissions } = delegateActions[key];
      const scopes = [permission, ...pagePermissions].map((needed) => {
        const name = `${needed.permission_resource}:${needed.permission_action}`;
        if (permissionKeys.has(`${name}:CENTER_WIDE`))
          return ScopeType.CENTER_WIDE;
        if (permissionKeys.has(`${name}:ASSIGNED_CLASS`))
          return ScopeType.ASSIGNED_CLASS;
        return null;
      });
      if (scopes.includes(null)) continue;

      const scope = scopes.includes(ScopeType.ASSIGNED_CLASS)
        ? ScopeType.ASSIGNED_CLASS
        : ScopeType.CENTER_WIDE;
      givable.push({
        key,
        arabicName,
        targets: await this.getTargets(key, actorId, scope),
      });
    }

    return givable;
  }

  private async getTargets(
    key: DelegateActionKey,
    actorId: string,
    scope: ScopeType,
  ) {
    switch (key) {
      case 'ACTIVITY_ATTENDANCE': {
        const activities = await this.activitiesService.getActivities(
          actorId,
          scope,
        );
        return activities
          .filter(({ date }) => date > new Date() || isActivityDay(date))
          .map(({ id, name, date }) => ({
            id,
            name,
            label: dateTimeLabel(date),
          }));
      }
      case 'HALAQA_ATTENDANCE': {
        const halaqas = await this.halaqasService.getHalaqaOptions(
          actorId,
          scope,
        );
        return halaqas.map(({ id, name, term }) => ({
          id,
          name,
          label: `الفصل ${term.termId}`,
        }));
      }
    }
  }

  async createDelegate(actorId: string, targets: string[]) {
    const givable = await this.getGivableActions(actorId);
    const allowed = new Set(
      givable.flatMap(({ key, targets }) =>
        targets.map(({ id }) => `${key}:${id}`),
      ),
    );
    const chosen = [...new Set(targets)];
    if (chosen.some((choice) => !allowed.has(choice)))
      throw new ForbiddenException(
        'لا يمكنك منح إجراء أو عنصر لا تملك صلاحية عليه',
      );

    const username = `helper-${randomBytes(4).toString('hex')}`;
    const password = generateTempPassword();
    const passwordHash = await argon2.hash(password, {
      type: argon2.argon2id,
    });
    const hours = await this.settingsService.getDelegateAccessExpiryHours();
    const accessExpiresAt = new Date(Date.now() + hours * 60 * 60 * 1000);

    await this.prisma.$transaction(async (tx) => {
      const permissions = new Map<
        string,
        Prisma.delegatePermissionsCreateManyDelegateInput
      >();
      for (const choice of chosen) {
        const [key, targetId] = choice.split(':');
        const action = delegateActions[key as DelegateActionKey];
        for (const needed of [action.permission, ...action.pagePermissions]) {
          const { id: permissionId } = await tx.permissions.findFirstOrThrow({
            where: {
              permission_resources: { eng_name: needed.permission_resource },
              permission_actions: { eng_name: needed.permission_action },
            },
            select: { id: true },
          });
          // Never center-wide, even when the giver is.
          permissions.set(`${permissionId}:${targetId}`, {
            permissionId,
            scope: ScopeType.ASSIGNED_CLASS,
            [action.target]: targetId,
          });
        }
      }

      const delegate = await tx.delegates.create({
        data: {
          username,
          passwordHash,
          accessExpiresAt,
          createdById: actorId,
          delegatePermissions: {
            createMany: { data: [...permissions.values()] },
          },
        },
        select: { id: true },
      });
      await this.audit.record(tx, {
        actorId,
        actionType: AuditAction.DELEGATE_CREATED,
        targetType: AuditTarget.DELEGATE,
        targetId: delegate.id,
        isSuccess: true,
      });
    });

    return { username, password, accessExpiresAt };
  }

  async getDelegates(actorId: string, scope: ScopeType) {
    return this.prisma.delegates.findMany({
      where: this.ownedBy(actorId, scope),
      orderBy: { createdAt: 'desc' },
      take: 50,
      select: {
        id: true,
        username: true,
        name: true,
        phone: true,
        accessExpiresAt: true,
        createdBy: { select: { fullName: true } },
        delegatePermissions: {
          distinct: ['activityId', 'halaqaId'],
          select: {
            activity: { select: { name: true } },
            halaqa: { select: { name: true } },
          },
        },
      },
    });
  }

  async getPendingRequests(actorId: string, scope: ScopeType) {
    const requests = await this.prisma.delegateRequests.findMany({
      where: {
        status: DelegateRequestStatus.PENDING,
        delegate: this.ownedBy(actorId, scope),
      },
      orderBy: { createdAt: 'asc' },
      select: {
        id: true,
        arabicActionName: true,
        method: true,
        path: true,
        body: true,
        createdAt: true,
        delegate: { select: { name: true, phone: true } },
      },
    });

    return Promise.all(
      requests.map(async ({ method, path, body, ...request }) => ({
        ...request,
        details: await this.describeRequest(method, path, body),
      })),
    );
  }

  async acceptRequest(id: string, actorId: string, scope: ScopeType) {
    const request = await this.findPendingRequest(id, actorId, scope);
    const found = findDelegateAction(request.method, request.path);
    if (!found)
      throw new UnprocessableEntityException('هذا الإجراء لم يعد متاحًا');

    // The teacher may have lost the permission since giving the access.
    const actionScope = await this.authorization.getAllowedScope(
      actorId,
      found.action.permission,
    );

    await this.decide(id, DelegateRequestStatus.ACCEPTED);
    try {
      await this.runAction(found.key, {
        targetId: found.targetId,
        actorId,
        scope: actionScope,
        body: request.body,
        sentAt: request.createdAt,
      });
    } catch (error) {
      await this.prisma.delegateRequests.update({
        where: { id },
        data: { status: DelegateRequestStatus.PENDING, decidedAt: null },
      });
      throw error;
    }
  }

  async rejectRequest(id: string, actorId: string, scope: ScopeType) {
    await this.findPendingRequest(id, actorId, scope);
    await this.decide(id, DelegateRequestStatus.REJECTED);
  }

  async cancelDelegate(id: string, actorId: string, scope: ScopeType) {
    const delegate = await this.prisma.delegates.findFirst({
      where: { id, ...this.ownedBy(actorId, scope) },
      select: { id: true },
    });
    if (!delegate) throw new NotFoundException('المساعد غير موجود');

    if (!(await this.endAccess(id, AuditAction.DELEGATE_CANCELLED, actorId)))
      throw new ConflictException('انتهى وصول هذا المساعد مسبقًا');
  }

  async signOut(delegateId: string) {
    await this.endAccess(delegateId, AuditAction.DELEGATE_SIGNED_OUT);
  }

  async endExpiredAccess() {
    const expired = await this.prisma.delegates.findMany({
      where: { username: { not: null }, accessExpiresAt: { lte: new Date() } },
      select: { id: true },
    });
    for (const { id } of expired)
      await this.endAccess(id, AuditAction.DELEGATE_EXPIRED);
  }

  // The login and permissions go; the name, phone and requests stay.
  private async endAccess(
    id: string,
    actionType: AuditAction,
    actorId?: string,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const ended = await tx.delegates.updateMany({
        where: { id, username: { not: null } },
        data: {
          username: null,
          passwordHash: null,
          ...(actionType === AuditAction.DELEGATE_EXPIRED
            ? {}
            : { accessExpiresAt: new Date() }),
        },
      });
      if (ended.count !== 1) return false;

      await tx.delegatePermissions.deleteMany({ where: { delegateId: id } });
      await this.audit.record(tx, {
        actorId,
        actionType,
        targetType: AuditTarget.DELEGATE,
        targetId: id,
        isSuccess: true,
      });
      return true;
    });
  }

  private ownedBy(actorId: string, scope: ScopeType) {
    return scope === ScopeType.CENTER_WIDE ? {} : { createdById: actorId };
  }

  private async findPendingRequest(
    id: string,
    actorId: string,
    scope: ScopeType,
  ) {
    const request = await this.prisma.delegateRequests.findFirst({
      where: { id, delegate: this.ownedBy(actorId, scope) },
    });
    if (!request) throw new NotFoundException('الطلب غير موجود');
    if (request.status !== DelegateRequestStatus.PENDING)
      throw new ConflictException('تم البت في هذا الطلب مسبقًا');
    return request;
  }

  // Only one decision wins when two are made at the same time.
  private async decide(id: string, status: DelegateRequestStatus) {
    const decided = await this.prisma.delegateRequests.updateMany({
      where: { id, status: DelegateRequestStatus.PENDING },
      data: { status, decidedAt: new Date() },
    });
    if (decided.count !== 1)
      throw new ConflictException('تم البت في هذا الطلب مسبقًا');
  }

  // Add a case here for each new action in delegate-actions.ts.
  private async runAction(
    key: DelegateActionKey,
    request: {
      targetId: string;
      actorId: string;
      scope: ScopeType;
      body: Prisma.JsonValue;
      sentAt: Date;
    },
  ) {
    switch (key) {
      case 'ACTIVITY_ATTENDANCE':
        return this.activitiesService.attendance(
          request.targetId,
          request.actorId,
          request.scope,
          request.body as unknown as ActivityAttendanceDto,
          request.sentAt,
        );
      case 'HALAQA_ATTENDANCE':
        return this.halaqasService.takeAttendance(
          request.targetId,
          request.actorId,
          request.scope,
          request.body as unknown as HalaqaAttendanceDto,
          request.sentAt,
        );
    }
  }

  // What the teacher reads before deciding.
  private async describeRequest(
    method: string,
    path: string,
    body: Prisma.JsonValue,
  ) {
    const found = findDelegateAction(method, path);
    switch (found?.key) {
      case 'ACTIVITY_ATTENDANCE': {
        const { roster, present = [] } =
          body as unknown as ActivityAttendanceDto;
        const activity = await this.prisma.activities.findUnique({
          where: { id: found.targetId },
          select: {
            name: true,
            participants: {
              where: { id: { in: roster } },
              select: {
                id: true,
                student: { select: { fullName: true } },
                guest: { select: { fullName: true } },
              },
            },
          },
        });
        const names = (isPresent: boolean) =>
          (activity?.participants ?? [])
            .filter(({ id }) => present.includes(id) === isPresent)
            .map(({ student, guest }) => student?.fullName ?? guest?.fullName);
        return {
          target: activity?.name ?? 'نشاط محذوف',
          present: names(true),
          absent: names(false),
        };
      }
      case 'HALAQA_ATTENDANCE': {
        const { date, students } = body as unknown as HalaqaAttendanceDto;
        const halaqa = await this.prisma.halaqas.findUnique({
          where: { id: found.targetId },
          select: {
            name: true,
            enrollments: {
              where: { id: { in: students.map((s) => s.enrollmentId) } },
              select: { id: true, student: { select: { fullName: true } } },
            },
          },
        });
        const names = (status: StudentHalaqaAttendance) =>
          (halaqa?.enrollments ?? [])
            .filter(({ id }) =>
              students.some(
                (s) => s.enrollmentId === id && s.status === status,
              ),
            )
            .map(({ student }) => student.fullName);
        return {
          target: `${halaqa?.name ?? 'حلقة محذوفة'} · ${sessionDayLabel(new Date(date))}`,
          present: names('PRESENT'),
          late: names('LATE'),
          absent: names('ABSENT'),
          excused: names('EXCUSED'),
        };
      }
    }
  }
}
