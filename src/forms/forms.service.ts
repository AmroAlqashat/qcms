import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  AuditAction,
  AuditTarget,
  Prisma,
  ScopeType,
} from '../prisma/generated/client';
import { CreateFormDto } from './dto/create-form.dto';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { EditFormDto } from './dto/edit-form.dto';
import { AuthorizationService } from '../authorization/authorization.service';
import { SettingsService } from '../settings/settings.service';
import { fixedKeyClash, withFixedFields } from '../common/built-in-forms';

const FORM_EDIT_LOCKED_MESSAGE = 'لا يمكن تعديل النموذج لأنه مستخدم في نشاط';
const FORM_DELETE_LOCKED_MESSAGE = 'لا يمكن حذف النموذج لأنه مستخدم في نشاط';
const REGISTRATION_EDIT_LOCKED_MESSAGE =
  'لا يمكن تعديل النموذج والتسجيل مفتوح. أغلق التسجيل أولًا';

@Injectable()
export class FormsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly authorizationService: AuthorizationService,
    private readonly settingsService: SettingsService,
  ) {}

  async getForms() {
    return await this.prisma.forms.findMany({
      select: {
        id: true,
        name: true,
        builtInType: true,
        _count: { select: { activities: true } },
      },
      orderBy: [
        { builtInType: { sort: 'asc', nulls: 'last' } },
        { name: 'asc' },
      ],
    });
  }

  async getForm(formId: string) {
    const form = await this.prisma.forms.findUnique({
      where: { id: formId },
      select: {
        id: true,
        name: true,
        form: true,
        builtInType: true,
        _count: { select: { activities: true } },
      },
    });
    if (!form) throw new NotFoundException('النموذج غير موجود');
    return form;
  }

  async createForm(actorId: string, createFormDto: CreateFormDto) {
    const { name, form } = createFormDto;

    return this.prisma.$transaction(async (tx) => {
      const newForm = await tx.forms.create({
        data: {
          name,
          form: {
            display: form.display,
            // Safe: it came from a JSON request and validateFormComponents
            // already checked it.
            components: form.components as Prisma.InputJsonValue[],
          },
        },
        select: { id: true },
      });

      await this.audit.record(tx, {
        actorId,
        actionType: AuditAction.FORM_CREATED,
        targetType: AuditTarget.FORM,
        targetId: newForm.id,
        isSuccess: true,
      });

      return newForm;
    });
  }

  async editForm(actorId: string, formId: string, editFormDto: EditFormDto) {
    const { name, form } = editFormDto;
    const existing = await this.getForm(formId);
    const builtInType = existing.builtInType;

    if (builtInType) {
      const clash = fixedKeyClash(builtInType, form.components);
      if (clash)
        throw new UnprocessableEntityException({
          message: clash,
          errors: { form: clash },
        });
      if ((await this.settingsService.getRegistrationStatus()).isEnabled)
        throw new ConflictException(REGISTRATION_EDIT_LOCKED_MESSAGE);
    }

    await this.prisma.$transaction(async (tx) => {
      if (await this.isActivityFormLocked(formId, tx)) {
        throw new ConflictException(FORM_EDIT_LOCKED_MESSAGE);
      }

      const result = await tx.forms.updateMany({
        where: { id: formId },
        data: {
          // A built-in form keeps the name given in code.
          ...(!builtInType && { name }),
          form: {
            display: form.display,
            // Safe: it came from a JSON request and validateFormComponents
            // already checked it.
            components: form.components as Prisma.InputJsonValue[],
          },
        },
      });

      if (result.count === 0) {
        throw new NotFoundException('النموذج غير موجود');
      }

      await this.audit.record(tx, {
        actorId,
        actionType: AuditAction.FORM_UPDATED,
        targetType: AuditTarget.FORM,
        targetId: formId,
        isSuccess: true,
      });
    });
  }

  async deleteForm(actorId: string, formId: string) {
    try {
      await this.prisma.$transaction(async (tx) => {
        if (await this.isActivityFormLocked(formId, tx)) {
          throw new ConflictException(FORM_DELETE_LOCKED_MESSAGE);
        }
        await this.assertNotBuiltIn(formId, tx);

        const result = await tx.forms.deleteMany({
          where: { id: formId, builtInType: null },
        });

        if (result.count === 0) {
          throw new NotFoundException('النموذج غير موجود');
        }

        await this.audit.record(tx, {
          actorId,
          actionType: AuditAction.FORM_DELETED,
          targetType: AuditTarget.FORM,
          targetId: formId,
          isSuccess: true,
        });
      });
    } catch (error) {
      // Safety net: an activity linked between the count and the delete
      // makes the database refuse it.
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2003'
      ) {
        throw new ConflictException(FORM_DELETE_LOCKED_MESSAGE);
      }
      throw error;
    }
  }

  // A form used by any activity is locked for edit and delete: its
  // registration may be open, and the activity can't be left without a form.
  async isActivityFormLocked(
    formId: string,
    tx: Prisma.TransactionClient = this.prisma,
  ) {
    const linkedActivitiesCount = await tx.activities.count({
      where: { formId },
    });

    return linkedActivitiesCount > 0;
  }

  async assertNotBuiltIn(
    formId: string,
    tx: Prisma.TransactionClient = this.prisma,
  ) {
    const form = await tx.forms.findUnique({
      where: { id: formId },
      select: { builtInType: true },
    });
    if (form?.builtInType)
      throw new ConflictException('لا يمكن حذف نموذج أساسي في النظام');
  }

  // Why the form can't be edited now, or undefined if it can.
  async editLockMessage(formId: string, builtInType: string | null) {
    if (builtInType)
      return (await this.settingsService.getRegistrationStatus()).isEnabled
        ? REGISTRATION_EDIT_LOCKED_MESSAGE
        : undefined;
    return (await this.isActivityFormLocked(formId))
      ? FORM_EDIT_LOCKED_MESSAGE
      : undefined;
  }

  async formsListView(
    userId: string,
    scope: ScopeType,
    registrationUrl: string,
    selectedId?: string,
  ) {
    const forms = await this.getForms();
    const firstId = selectedId ?? forms[0]?.id;

    const [
      selected,
      canCreateForm,
      canEditForm,
      canDeleteForm,
      canEditSettings,
      registration,
    ] = await Promise.all([
      firstId ? this.getForm(firstId) : null,
      this.authorizationService.hasPermission(userId, 'forms', 'create', scope),
      this.authorizationService.hasPermission(userId, 'forms', 'update', scope),
      this.authorizationService.hasPermission(userId, 'forms', 'delete', scope),
      this.authorizationService.hasPermission(
        userId,
        'settings',
        'update',
        ScopeType.CENTER_WIDE,
      ),
      this.settingsService.getRegistrationStatus(),
    ]);
    const lockMessage =
      selected &&
      (await this.editLockMessage(selected.id, selected.builtInType));

    const toItem = (form: (typeof forms)[number]) => ({
      id: form.id,
      name: form.name,
      activitiesCount: form._count.activities,
      isSelected: form.id === selected?.id,
    });

    return {
      forms: forms.map(toItem),
      builtInForms: forms.filter((form) => form.builtInType).map(toItem),
      activityForms: forms.filter((form) => !form.builtInType).map(toItem),
      registration,
      selected: selected && {
        id: selected.id,
        name: selected.name,
        form: withFixedFields(selected.builtInType, selected.form),
        activitiesCount: selected._count.activities,
        isLocked: Boolean(lockMessage),
        lockMessage,
        isBuiltIn: Boolean(selected.builtInType),
        registrationUrl,
      },
      permissions: {
        canCreateForm,
        canEditForm,
        canDeleteForm,
        canEditSettings,
      },
      title: selected ? `${selected.name} · النماذج` : 'النماذج',
      activeNav: 'forms',
      sectionTitle: 'النماذج',
    };
  }

  assertCenterWideScope(userScope: ScopeType) {
    if (userScope !== ScopeType.CENTER_WIDE) {
      throw new ForbiddenException(
        'يتطلب هذا الإجراء صلاحية النماذج على مستوى المركز',
      );
    }
  }
}
