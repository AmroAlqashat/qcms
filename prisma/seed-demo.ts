// Demo data covering every part of the app, for manual testing only.
// Run after the base seed:  npm run seed && npm run seed:demo
//
// Safe to run again: rows use fixed ids (or unique fields) and are upserted,
// and every date is set relative to today, so "yesterday" stays yesterday.
// Never run it on a real center's database.
import 'dotenv/config';
import 'reflect-metadata';
import {
  ActivityLevel,
  AttendanceStatus,
  BuiltInFormPurpose,
  DelegateRequestStatus,
  JobTitle,
  Prisma,
  PrismaClient,
  RegistrationStatus,
  ScopeType,
  StaffStatus,
  StudentHalaqaAttendance,
  TermType,
} from '../src/prisma/generated/client';
import { createPrismaAdapter } from '../src/prisma/prisma-adapter';
import * as argon2 from 'argon2';
import { initializeSuperadmin } from '../src/setup/helpers/initialize-superadmin';
import { validateFormComponents } from '../src/forms/helpers/validate-form-components';
import { validateFormAnswers } from '../src/forms/helpers/validate-form-answers';
import {
  type DelegateActionKey,
  delegateActions,
} from '../src/delegates/delegate-actions';
import { isMeetingDay, today } from '../src/halaqas/helpers/session-day';
import { seedPermissions } from './seed-permissions';
import {
  BUILT_IN_FORMS,
  fixedKeyClash,
  STUDENT_REGISTRATION_OPTIONAL_FIELDS,
  withFixedFields,
} from '../src/common/built-in-forms';

const prisma = new PrismaClient({ adapter: createPrismaAdapter() });

// Test credentials (local development only).
const ADMIN_EMAIL = 'admin@gmail.com';
const ADMIN_PASSWORD = 'adminadmin';
// Every demo staff account that can log in uses this password.
const DEMO_STAFF_PASSWORD = 'demo12345';

// Fixed ids: "de300000-<group>-4000-8000-<number>".
const id = (group: string, n: number) =>
  `de300000-${group}-4000-8000-${String(n).padStart(12, '0')}`;

// ---------- dates (Asia/Amman is UTC+3 all year) ----------
const DAY = 86_400_000;
const ammanDay = (offsetDays: number) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Amman' }).format(
    new Date(Date.now() + offsetDays * DAY),
  );
// A moment in Amman, `offsetDays` from today, at hh:mm.
const at = (offsetDays: number, time: string) =>
  new Date(`${ammanDay(offsetDays)}T${time}:00+03:00`);
// Birth dates are stored at UTC midnight (see applications.service.ts).
const birthDate = (ymd: string) => new Date(`${ymd}T00:00:00.000Z`);

// Halaqa schedule: 7 days (Sunday first), '' = no meeting that day.
const schedule = (days: number[], start: string, end: string) => ({
  startTime: Array.from({ length: 7 }, (_, d) =>
    days.includes(d) ? start : '',
  ),
  endTime: Array.from({ length: 7 }, (_, d) => (days.includes(d) ? end : '')),
});

// ---------- the demo form: one of every allowed field type ----------
const DEMO_FORM_ID = id('0f00', 1);
const demoForm = {
  display: 'form',
  components: [
    {
      type: 'panel',
      key: 'generalPanel',
      title: 'معلومات عامة',
      input: false,
      components: [
        {
          type: 'columns',
          key: 'nameColumns',
          input: false,
          columns: [
            {
              width: 6,
              size: 'md',
              components: [
                {
                  type: 'textfield',
                  key: 'nickname',
                  label: 'اسم الشهرة',
                  input: true,
                },
              ],
            },
            {
              width: 6,
              size: 'md',
              components: [
                {
                  type: 'number',
                  key: 'age',
                  label: 'العمر',
                  input: true,
                  validate: { required: true, min: 5, max: 20 },
                },
              ],
            },
          ],
        },
        {
          type: 'email',
          key: 'contactEmail',
          label: 'بريد ولي الأمر',
          input: true,
        },
        {
          type: 'phoneNumber',
          key: 'contactPhone',
          label: 'رقم التواصل',
          input: true,
          inputMask: '',
          validate: { required: true },
        },
      ],
    },
    {
      type: 'fieldset',
      key: 'detailsFieldset',
      legend: 'تفاصيل المشاركة',
      input: false,
      components: [
        {
          type: 'select',
          key: 'shirtSize',
          label: 'مقاس القميص',
          input: true,
          dataSrc: 'values',
          data: {
            values: [
              { label: 'صغير', value: 's' },
              { label: 'متوسط', value: 'm' },
              { label: 'كبير', value: 'l' },
            ],
          },
          validate: { required: true },
        },
        {
          type: 'radio',
          key: 'transport',
          label: 'وسيلة المواصلات',
          input: true,
          values: [
            { label: 'باص المركز', value: 'bus' },
            { label: 'مع ولي الأمر', value: 'parent' },
          ],
          validate: { required: true },
        },
        {
          type: 'selectboxes',
          key: 'meals',
          label: 'الوجبات',
          input: true,
          values: [
            { label: 'فطور', value: 'breakfast' },
            { label: 'غداء', value: 'lunch' },
          ],
        },
        {
          type: 'datetime',
          key: 'arrivalDate',
          label: 'موعد الوصول',
          input: true,
          enableTime: false,
          format: 'yyyy-MM-dd',
        },
        {
          type: 'textarea',
          key: 'notes',
          label: 'ملاحظات',
          input: true,
          validate: { maxLength: 500 },
        },
      ],
    },
    {
      type: 'checkbox',
      key: 'agree',
      label: 'أوافق على شروط النشاط',
      input: true,
      validate: { required: true },
    },
    {
      type: 'button',
      key: 'submit',
      label: 'إرسال',
      action: 'submit',
      input: true,
    },
  ],
};

const answers = (overrides: Record<string, unknown> = {}) => ({
  nickname: 'أبو حمزة',
  age: 12,
  contactEmail: 'parent@example.com',
  contactPhone: '+962791234567',
  shirtSize: 'm',
  transport: 'bus',
  meals: { breakfast: true, lunch: false },
  arrivalDate: `${ammanDay(3)}T00:00:00+03:00`,
  notes: 'لا توجد ملاحظات',
  agree: true,
  ...overrides,
});

// A short form nobody uses yet: it can still be edited and deleted.
const SHORT_FORM_ID = id('0f00', 2);
const shortForm = {
  display: 'form',
  components: [
    {
      type: 'textfield',
      key: 'guardianName',
      label: 'اسم ولي الأمر',
      input: true,
      validate: { required: true, maxLength: 100 },
    },
    {
      type: 'button',
      key: 'submit',
      label: 'إرسال',
      input: true,
      action: 'submit',
    },
  ],
};

// Used by one activity that has no participants yet: the form itself is
// locked (linked to an activity), but the activity can still switch forms.
const VISIT_FORM_ID = id('0f00', 3);
const visitForm = {
  display: 'form',
  components: [
    {
      type: 'radio',
      key: 'canWalk',
      label: 'هل يستطيع الطالب المشي مسافة طويلة؟',
      input: true,
      values: [
        { label: 'نعم', value: 'yes' },
        { label: 'لا', value: 'no' },
      ],
      validate: { required: true },
    },
    {
      type: 'button',
      key: 'submit',
      label: 'إرسال',
      input: true,
      action: 'submit',
    },
  ],
};

// Extra fields of the built-in student registration form.
const registrationExtras = {
  display: 'form',
  components: [
    ...STUDENT_REGISTRATION_OPTIONAL_FIELDS,
    {
      type: 'select',
      key: 'memorizedParts',
      label: 'كم جزءًا يحفظ الطالب؟',
      input: true,
      dataSrc: 'values',
      data: {
        values: [
          { label: 'لا شيء بعد', value: 'none' },
          { label: 'من 1 إلى 5 أجزاء', value: '1to5' },
          { label: 'من 6 إلى 15 جزءًا', value: '6to15' },
          { label: 'أكثر من 15 جزءًا', value: 'over15' },
        ],
      },
      validate: { required: true },
    },
    {
      type: 'radio',
      key: 'studiedBefore',
      label: 'هل درس الطالب في مركز تحفيظ من قبل؟',
      input: true,
      values: [
        { label: 'نعم', value: 'yes' },
        { label: 'لا', value: 'no' },
      ],
      validate: { required: true },
    },
    {
      type: 'textarea',
      key: 'notes',
      label: 'ملاحظات لإدارة المركز',
      input: true,
      validate: { maxLength: 500 },
    },
    {
      type: 'button',
      key: 'submit',
      label: 'إرسال الطلب',
      input: true,
      action: 'submit',
    },
  ],
};

const registrationAnswers = (
  memorizedParts: string,
  studiedBefore: string,
) => ({ memorizedParts, studiedBefore });

// Check our own demo data with the app's own rules, so the demo never
// contains something the app itself would reject.
function assertValid() {
  for (const [name, form] of [
    ['demo', demoForm],
    ['short', shortForm],
    ['visit', visitForm],
  ] as const) {
    const formError = validateFormComponents(form.components);
    if (formError) throw new Error(`${name} form invalid: ${formError}`);
  }
  for (const sample of [answers(), answers({ transport: 'parent' })]) {
    const result = validateFormAnswers(demoForm, sample);
    if (result.error) throw new Error(`Demo answers invalid: ${result.error}`);
  }

  const extrasError =
    validateFormComponents(registrationExtras.components) ??
    fixedKeyClash(
      BuiltInFormPurpose.STUDENT_REGISTRATION,
      registrationExtras.components,
    );
  if (extrasError) throw new Error(`Registration form invalid: ${extrasError}`);
  const registration = validateFormAnswers(
    withFixedFields(
      BuiltInFormPurpose.STUDENT_REGISTRATION,
      registrationExtras,
    ),
    {
      studentFullName: 'طالب تجريبي',
      nationalId: '9900000099',
      dateOfBirth: '2014-01-01T00:00:00.000Z',
      guardianFullName: 'ولي أمر تجريبي',
      guardianPrimaryPhone: '+962790000000',
      ...registrationAnswers('none', 'no'),
    },
  );
  if (registration.error)
    throw new Error(`Registration answers invalid: ${registration.error}`);
}

async function main() {
  assertValid();
  await prisma.$transaction((tx) => seedPermissions(tx), { timeout: 60_000 });

  // ---------- admin ----------
  const adminHash = await argon2.hash(ADMIN_PASSWORD, {
    type: argon2.argon2id,
  });
  let admin = await prisma.staffMembers.findFirst({
    where: { email: ADMIN_EMAIL },
    select: { id: true },
  });
  if (admin) {
    await prisma.staffMembers.update({
      where: { id: admin.id },
      data: {
        passwordHash: adminHash,
        status: StaffStatus.ACTIVE,
        mustChangePassword: false,
        isDeleted: false,
      },
    });
  } else {
    // Same path as the /setup page: superadmin role, settings, setup done.
    admin = await prisma.$transaction(
      async (tx) => {
        await tx.systemSetups.upsert({
          where: { id: 1 },
          create: { id: 1 },
          update: {},
        });
        return initializeSuperadmin(tx, {
          email: ADMIN_EMAIL,
          fullName: 'مدير النظام',
          passwordHash: adminHash,
        });
      },
      { timeout: 60_000 },
    );
  }
  const adminId = admin.id;

  // ---------- roles ----------
  const permissions = await prisma.permissions.findMany({
    select: {
      id: true,
      allowedScopes: true,
      permission_resources: { select: { eng_name: true } },
      permission_actions: { select: { eng_name: true } },
    },
  });
  const permissionId = (resource: string, action: string) =>
    permissions.find(
      (p) =>
        p.permission_resources.eng_name === resource &&
        p.permission_actions.eng_name === action,
    )!.id;
  // Everyone lands on their own profile after signing in.
  const ownProfile = {
    permissionId: permissionId('staff_members', 'read'),
    scopeType: ScopeType.OWN_ACCOUNT,
  };
  const SUPERVISOR_RESOURCES = new Set([
    'terms',
    'halaqas',
    'halaqa_attendance',
    'activities',
    'activity_participants',
    'students',
    'enrollments',
    'term_registrations',
    'forms',
    'archive',
  ]);

  async function upsertRole(
    name: string,
    description: string,
    grants: { permissionId: string; scopeType: ScopeType }[],
  ) {
    const role = await prisma.roles.upsert({
      where: { name },
      update: { description },
      create: { name, description },
      select: { id: true },
    });
    // Reset the role's permissions so reruns match this file exactly.
    await prisma.rolePermissions.deleteMany({ where: { roleId: role.id } });
    await prisma.rolePermissions.createMany({
      data: grants.map((grant) => ({ ...grant, roleId: role.id })),
    });
    return role.id;
  }

  const supervisorRoleId = await upsertRole(
    'مشرف الأنشطة',
    'إدارة الفصول والحلقات والأنشطة والنماذج على مستوى المركز (بيانات تجريبية).',
    [
      ownProfile,
      ...permissions
        .filter(
          (p) =>
            SUPERVISOR_RESOURCES.has(p.permission_resources.eng_name) &&
            p.allowedScopes.includes(ScopeType.CENTER_WIDE),
        )
        .map((p) => ({ permissionId: p.id, scopeType: ScopeType.CENTER_WIDE })),
    ],
  );
  // Every permission that can be limited to the teacher's own halaqas.
  const teacherRoleId = await upsertRole(
    'معلم',
    'صلاحيات على الحلقات المسندة للمعلم فقط (بيانات تجريبية).',
    [
      ownProfile,
      ...permissions
        .filter((p) => p.allowedScopes.includes(ScopeType.ASSIGNED_CLASS))
        .map((p) => ({
          permissionId: p.id,
          scopeType: ScopeType.ASSIGNED_CLASS,
        })),
    ],
  );

  // A role nobody holds: shows in the roles list with 0 staff.
  const attendanceRoleId = await upsertRole(
    'مراجع الحضور',
    'قراءة الأنشطة والمشاركين فقط (بيانات تجريبية، غير مسند لأحد).',
    permissions
      .filter(
        (p) =>
          ['activities', 'activity_participants'].includes(
            p.permission_resources.eng_name,
          ) && p.allowedScopes.includes(ScopeType.CENTER_WIDE),
      )
      .slice(0, 2)
      .map((p) => ({ permissionId: p.id, scopeType: ScopeType.CENTER_WIDE })),
  );
  void attendanceRoleId;

  // ---------- staff ----------
  const staffHash = await argon2.hash(DEMO_STAFF_PASSWORD, {
    type: argon2.argon2id,
  });
  const staffRows = [
    {
      key: 'supervisor',
      email: 'supervisor@demo.test',
      fullName: 'سعيد المشرف',
      jobTitle: JobTitle.ADMIN,
      status: StaffStatus.ACTIVE,
      canLogin: true,
      roleId: supervisorRoleId,
    },
    {
      key: 'teacher1',
      email: 'teacher1@demo.test',
      fullName: 'عبد الله المعلم',
      jobTitle: JobTitle.TEACHER,
      status: StaffStatus.ACTIVE,
      canLogin: true,
      roleId: teacherRoleId,
    },
    {
      key: 'teacher2',
      email: 'teacher2@demo.test',
      fullName: 'محمود المعلم',
      jobTitle: JobTitle.TEACHER,
      status: StaffStatus.ACTIVE,
      canLogin: true,
      roleId: teacherRoleId,
    },
    {
      key: 'finance',
      email: 'finance@demo.test',
      fullName: 'هالة المحاسبة',
      jobTitle: JobTitle.FINANCE,
      status: StaffStatus.ACTIVE,
      canLogin: true,
      roleId: undefined,
    },
    {
      key: 'invited',
      email: 'invited@demo.test',
      fullName: null,
      jobTitle: null,
      status: StaffStatus.PENDING,
      canLogin: false,
      roleId: undefined,
    },
    {
      key: 'inactive',
      email: 'inactive@demo.test',
      fullName: 'موظف موقوف',
      jobTitle: JobTitle.MISC,
      status: StaffStatus.INACTIVE,
      canLogin: true,
      roleId: undefined,
    },
    {
      key: 'deleted',
      email: 'deleted@demo.test',
      fullName: 'موظف محذوف',
      jobTitle: JobTitle.MISC,
      status: StaffStatus.INACTIVE,
      canLogin: false,
      roleId: undefined,
      isDeleted: true,
    },
  ];
  const staff: Record<string, string> = {};
  for (const [index, row] of staffRows.entries()) {
    const data = {
      fullName: row.fullName,
      jobTitle: row.jobTitle,
      status: row.status,
      passwordHash: row.canLogin ? staffHash : null,
      mustChangePassword: !row.canLogin,
      isDeleted: row.isDeleted ?? false,
      nationalId: row.fullName ? `20000000${index}` : null,
      phone: row.fullName ? `+96279000000${index}` : null,
      dateOfBirth: row.fullName ? birthDate(`199${index}-03-1${index}`) : null,
    };
    const saved = await prisma.staffMembers.upsert({
      where: { email: row.email },
      update: data,
      create: { email: row.email, ...data },
      select: { id: true },
    });
    staff[row.key] = saved.id;
    if (row.roleId)
      await prisma.roleStaffAssignments.upsert({
        where: { staffId_roleId: { staffId: saved.id, roleId: row.roleId } },
        update: { revokedAt: null },
        create: { staffId: saved.id, roleId: row.roleId, grantedById: adminId },
      });
  }

  // Direct grants (no role): finance can read forms and their own profile.
  for (const grant of [
    {
      permissionId: permissionId('forms', 'read'),
      scopeType: ScopeType.CENTER_WIDE,
    },
    ownProfile,
  ])
    await prisma.directPermissionGrants.upsert({
      where: {
        staffId_permissionId_scopeType: { staffId: staff.finance, ...grant },
      },
      update: { revokedAt: null },
      create: { staffId: staff.finance, ...grant, grantedById: adminId },
    });

  // Finance once had the supervisor role; it was revoked (history only).
  await prisma.roleStaffAssignments.upsert({
    where: {
      staffId_roleId: { staffId: staff.finance, roleId: supervisorRoleId },
    },
    update: { revokedAt: at(-5, '09:00') },
    create: {
      staffId: staff.finance,
      roleId: supervisorRoleId,
      grantedById: adminId,
      revokedAt: at(-5, '09:00'),
    },
  });

  // ---------- terms ----------
  const termRows = [
    {
      termId: '20261',
      type: TermType.STANDARD,
      startDate: at(-30, '00:00'),
      endDate: at(90, '00:00'),
      archivedAt: null,
    },
    {
      termId: '20262',
      type: TermType.CONTINUOUS,
      startDate: null,
      endDate: null,
      archivedAt: null,
    },
    {
      termId: '20252',
      type: TermType.STANDARD,
      startDate: at(-200, '00:00'),
      endDate: at(-40, '00:00'),
      archivedAt: at(-30, '12:00'),
    },
  ];
  const terms: Record<string, string> = {};
  for (const { termId, ...data } of termRows) {
    const term = await prisma.terms.upsert({
      where: { termId },
      update: data,
      create: { termId, ...data },
      select: { id: true },
    });
    terms[termId] = term.id;
  }

  // ---------- halaqas ----------
  const halaqaRows = [
    {
      key: 'abuBakr',
      id: id('0a1a', 1),
      name: 'حلقة أبي بكر',
      termId: terms['20261'],
      meetingDays: schedule([0, 2], '16:00', '18:00'),
      archivedAt: null,
    },
    {
      key: 'omar',
      id: id('0a1a', 2),
      name: 'حلقة عمر',
      termId: terms['20261'],
      meetingDays: schedule([1, 3], '17:00', '19:00'),
      archivedAt: null,
    },
    {
      key: 'fajr',
      id: id('0a1a', 3),
      name: 'حلقة الفجر',
      termId: terms['20262'],
      meetingDays: schedule([6], '06:00', '07:30'),
      archivedAt: null,
    },
    {
      key: 'old',
      id: id('0a1a', 4),
      name: 'حلقة الفصل الماضي',
      termId: terms['20252'],
      meetingDays: schedule([0], '16:00', '17:00'),
      archivedAt: at(-30, '12:00'),
    },
    {
      // Archived on its own while its term is still active: can be restored.
      key: 'closed',
      id: id('0a1a', 5),
      name: 'حلقة عثمان (مغلقة)',
      termId: terms['20261'],
      meetingDays: schedule([4], '16:00', '18:00'),
      archivedAt: at(-3, '12:00'),
    },
    {
      // Meets every day, so attendance can be taken on any day.
      key: 'ali',
      id: id('0a1a', 6),
      name: 'حلقة علي (كل يوم)',
      termId: terms['20262'],
      meetingDays: schedule([0, 1, 2, 3, 4, 5, 6], '18:00', '19:00'),
      archivedAt: null,
    },
    {
      key: 'empty',
      id: id('0a1a', 7),
      name: 'حلقة بلال (بلا معلم ولا طلاب)',
      termId: terms['20261'],
      meetingDays: schedule([1], '16:00', '18:00'),
      archivedAt: null,
    },
  ];
  const halaqas: Record<string, string> = {};
  for (const { key, id: halaqaId, ...data } of halaqaRows) {
    await prisma.halaqas.upsert({
      where: { id: halaqaId },
      update: data,
      create: { id: halaqaId, ...data },
    });
    halaqas[key] = halaqaId;
  }

  // Teachers see only their own halaqa. Teacher 2 taught Abu Bakr before
  // (ended): an ended assignment gives no access.
  const classAssignments = [
    {
      id: id('0c1a', 1),
      staffId: staff.teacher1,
      halaqaId: halaqas.abuBakr,
      endedAt: null,
    },
    {
      id: id('0c1a', 2),
      staffId: staff.teacher2,
      halaqaId: halaqas.omar,
      endedAt: null,
    },
    {
      id: id('0c1a', 3),
      staffId: staff.teacher2,
      halaqaId: halaqas.abuBakr,
      endedAt: at(-20, '12:00'),
    },
    {
      id: id('0c1a', 4),
      staffId: staff.teacher2,
      halaqaId: halaqas.fajr,
      endedAt: null,
    },
    // Two teachers on the same halaqa.
    {
      id: id('0c1a', 5),
      staffId: staff.teacher1,
      halaqaId: halaqas.ali,
      endedAt: null,
    },
    {
      id: id('0c1a', 6),
      staffId: staff.teacher2,
      halaqaId: halaqas.ali,
      endedAt: null,
    },
  ];
  for (const row of classAssignments)
    await prisma.staffClassAssignments.upsert({
      where: { id: row.id },
      update: row,
      create: row,
    });

  // ---------- students ----------
  const studentRows: {
    key: string;
    nationalId?: string;
    nationality?: string;
    passportNumber?: string;
    fullName: string;
    dob: string;
    phone: string;
    school: string;
    notes?: string;
    expected: string;
  }[] = [
    {
      key: 'ahmad',
      nationalId: '9900000001',
      fullName: 'أحمد علي',
      dob: '2013-04-12',
      phone: '+962786000001',
      school: 'مدرسة النور',
      expected: 'يقبل في أنشطة حلقة أبي بكر وأنشطة المركز',
    },
    {
      key: 'sara',
      nationalId: '9900000002',
      fullName: 'سارة محمود',
      dob: '2012-09-03',
      phone: '+962786000002',
      school: 'مدرسة خديجة',
      expected: 'نُقلت إلى حلقة عمر: تُرفض في نشاط حلقة أبي بكر',
    },
    {
      key: 'yousef',
      nationalId: '9900000003',
      fullName: 'يوسف خالد',
      dob: '2014-01-25',
      phone: '+962786000003',
      school: 'مدرسة الأقصى',
      expected: 'انتهى تسجيله في أبي بكر: يُرفض في نشاطها',
    },
    {
      key: 'maryam',
      nationalId: '9900000004',
      fullName: 'مريم سعيد',
      dob: '2011-11-30',
      phone: '+962786000004',
      school: 'مدرسة خديجة',
      expected: 'غير مسجلة في حلقة: أنشطة المركز فقط',
    },
    {
      key: 'khaled',
      nationalId: '9900000005',
      fullName: 'خالد يوسف',
      dob: '2013-07-07',
      phone: '+962786000005',
      school: 'مدرسة الفاروق',
      expected: 'مسجّل مسبقًا في رحلة الحديقة: 409',
    },
    {
      key: 'layla',
      nationalId: '9900000006',
      fullName: 'ليلى أحمد',
      dob: '2013-04-12',
      phone: '+962786000006',
      school: 'مدرسة خديجة',
      expected: 'نفس تاريخ ميلاد أحمد: يقبل بشكل طبيعي',
    },
    {
      key: 'noor',
      nationalId: '9900000007',
      fullName: 'نور حسن',
      dob: '2012-02-02',
      phone: '+962786000007',
      school: 'مدرسة الزهراء',
      expected:
        'تسجيلها في حلقة عثمان المؤرشفة لا يُحتسب: تُرفض في أنشطة الحلقات',
    },
    {
      key: 'omarSamer',
      nationalId: '9900000008',
      fullName: 'عمر سامر',
      dob: '2013-02-10',
      phone: '+962785000001',
      school: 'مدرسة الأقصى',
      expected: 'حاضر دائمًا: 100%',
    },
    {
      key: 'zaid',
      nationalId: '9900000009',
      fullName: 'زيد ماهر',
      dob: '2012-06-18',
      phone: '+962786000009',
      school: 'مدرسة الأقصى',
      expected: 'يتأخر كثيرًا',
    },
    {
      key: 'hamza',
      nationalId: '9900000010',
      fullName: 'حمزة ماهر',
      dob: '2014-03-22',
      phone: '+962786000010',
      school: 'مدرسة النور',
      expected: 'أخو زيد، يغيب كثيرًا',
    },
    {
      key: 'bilal',
      nationalId: '9900000011',
      fullName: 'بلال رامي',
      dob: '2013-10-05',
      phone: '+962786000011',
      school: 'مدرسة الفاروق',
      notes: 'مراجعات طبية أسبوعية، يُعذر عند الغياب.',
      expected: 'يغيب بعذر كثيرًا',
    },
    {
      key: 'anas',
      nationalId: '9900000012',
      fullName: 'أنس فراس',
      dob: '2012-12-01',
      phone: '+962786000012',
      school: 'مدرسة الأقصى',
      expected: 'غائب دائمًا: 0%',
    },
    {
      key: 'tariq',
      nationalId: '9900000013',
      fullName: 'طارق زياد',
      dob: '2011-08-14',
      phone: '+962785000002',
      school: 'مدرسة النور',
      expected: 'متأخر دائمًا: 100%',
    },
    {
      key: 'ahmad2',
      nationalId: '9900000014',
      fullName: 'أحمد علي',
      dob: '2012-05-20',
      phone: '+962786000014',
      school: 'مدرسة الفاروق',
      expected: 'نفس اسم طالب آخر، برقم وطني مختلف',
    },
    {
      key: 'ibrahim',
      nationalId: '9900000015',
      fullName: 'إبراهيم سعيد',
      dob: '2013-01-09',
      phone: '+962786000015',
      school: 'مدرسة الأقصى',
      expected: 'خرج من أبي بكر ثم عاد: تُحسب أيام عودته فقط',
    },
    {
      key: 'hana',
      nationalId: '9900000016',
      fullName: 'هناء وليد',
      dob: '2012-04-04',
      phone: '+962786000016',
      school: 'مدرسة خديجة',
      expected: 'في حلقتين معًا (عمر والفجر)، ولها وليّا أمر',
    },
    {
      key: 'rama',
      nationalId: '9900000017',
      fullName: 'راما وليد',
      dob: '2014-07-19',
      phone: '+962786000017',
      school: 'مدرسة خديجة',
      expected: 'أخت هناء',
    },
    {
      key: 'dana',
      nationalId: '9900000018',
      fullName: 'دانا سامي',
      dob: '2013-03-03',
      phone: '+962786000018',
      school: 'مدرسة خديجة',
      expected: 'سُجلت اليوم: لا حضور لها بعد',
    },
    {
      key: 'salma',
      fullName: 'سلمى حسين',
      dob: '2012-10-27',
      phone: '+962786000019',
      school: 'مدرسة الزهراء',
      nationality: 'syria',
      passportNumber: 'N0099001',
      expected: 'جواز سفر سوري',
    },
    {
      key: 'jana',
      nationalId: '9900000020',
      fullName: 'جنى عماد',
      dob: '2013-09-16',
      phone: '+962786000020',
      school: 'مدرسة خديجة',
      expected: 'سُجلت قبل 8 أيام: أيامها أقل من غيرها',
    },
    {
      key: 'longName',
      nationalId: '9900000021',
      fullName:
        'عبد الرحمن محمد عبد اللطيف إسماعيل الحسيني الهاشمي النتشة التميمي',
      dob: '2011-01-31',
      phone: '+962786000021',
      school: 'مدرسة الملك عبد الله الثاني الثانوية الشاملة للبنين',
      notes:
        'ملاحظة طويلة لاختبار العرض: يحتاج إلى الجلوس في الصف الأول بسبب ضعف النظر، ويفضّل التواصل مع والده مساءً بعد صلاة العشاء.\nسطر ثانٍ من الملاحظة.',
      expected: 'اسم وملاحظات طويلة',
    },
    {
      key: 'adult',
      fullName: 'مصطفى إبراهيم',
      dob: '2004-05-05',
      school: 'جامعة الأردن',
      nationality: 'egypt',
      passportNumber: 'A0099002',
      phone: '+962785000003',
      expected: 'بالغ بجواز سفر مصري، بلا ولي أمر ولم يرسل النموذج',
    },
    {
      key: 'musab',
      nationalId: '9900000023',
      fullName: 'مصعب نادر',
      dob: '2010-11-11',
      phone: '+962786000023',
      school: 'مدرسة الفاروق',
      expected: 'منتظم في حلقة الفجر',
    },
    {
      key: 'muadh',
      nationalId: '9900000024',
      fullName: 'معاذ نادر',
      dob: '2012-08-08',
      phone: '+962786000024',
      school: 'مدرسة الأقصى',
      expected: 'منتظم في حلقة الفجر، أخو مصعب',
    },
    {
      key: 'siraj',
      nationalId: '9900000025',
      fullName: 'سراج بهاء',
      dob: '2013-06-06',
      phone: '+962786000025',
      school: 'مدرسة النور',
      expected: 'منتظم في حلقة الفجر',
    },
    {
      key: 'yazan',
      nationalId: '9900000026',
      fullName: 'يزن طلال',
      dob: '2014-02-14',
      phone: '+962786000026',
      school: 'مدرسة الفاروق',
      expected: 'حلقة علي: لا حضور محفوظ',
    },
    {
      key: 'karam',
      nationalId: '9900000027',
      fullName: 'كرم طلال',
      dob: '2015-05-25',
      phone: '+962786000027',
      school: 'مدرسة الأقصى',
      expected: 'أصغر طالب، أخو يزن',
    },
    {
      key: 'laith',
      nationalId: '9900000028',
      fullName: 'ليث جمال',
      dob: '2013-12-12',
      phone: '+962786000028',
      school: 'مدرسة النور',
      expected: 'حلقة علي: لا حضور محفوظ',
    },
    {
      key: 'newBoy',
      nationalId: '9900000029',
      fullName: 'آدم شادي',
      dob: '2014-09-09',
      phone: '+962786000029',
      school: 'مدرسة النور',
      expected: 'بلا حلقة: طلب تسجيل بانتظار القرار',
    },
    {
      key: 'newGirl',
      nationalId: '9900000030',
      fullName: 'تالا شادي',
      dob: '2013-04-17',
      phone: '+962786000030',
      school: 'مدرسة خديجة',
      expected: 'بلا حلقة: طلب تسجيل بانتظار القرار',
    },
    {
      key: 'newAlone',
      nationalId: '9900000031',
      fullName: 'كريم وائل',
      dob: '2012-03-30',
      phone: '+962785000004',
      school: 'مدرسة النور',
      expected: 'بلا حلقة وليس لولي أمره طالب آخر، طلبه بانتظار القرار',
    },
    {
      key: 'returning',
      nationalId: '9900000032',
      fullName: 'ريان عصام',
      dob: '2011-07-21',
      phone: '+962786000032',
      school: 'مدرسة الفاروق',
      expected: 'كان في حلقة الفصل الماضي ويريد العودة',
    },
    {
      key: 'refused',
      nationalId: '9900000033',
      fullName: 'سيف مازن',
      dob: '2014-10-10',
      phone: '+962786000033',
      school: 'مدرسة الأقصى',
      expected: 'بلا حلقة: رُفض طلبه',
    },
  ];
  const students: Record<string, string> = {};
  for (const row of studentRows) {
    const data = {
      fullName: row.fullName,
      dateOfBirth: birthDate(row.dob),
      studentPhone: row.phone,
      school: row.school,
      specialCaseNotes: row.notes ?? null,
    };
    const identity = {
      nationality: row.nationality ?? 'jordan',
      nationalId: row.nationalId ?? null,
      passportNumber: row.passportNumber ?? null,
    };
    const existing = await prisma.students.findFirst({
      where: { studentNat: identity },
      select: { id: true },
    });
    const student = existing
      ? await prisma.students.update({
          where: { id: existing.id },
          data,
          select: { id: true },
        })
      : await prisma.students.create({
          data: { ...data, studentNat: { create: identity } },
          select: { id: true },
        });
    students[row.key] = student.id;
  }

  // Enrollments: current (endedAt null) and finished ones.
  const enrollments = [
    {
      id: id('0e01', 1),
      studentId: students.ahmad,
      halaqaId: halaqas.abuBakr,
      enrolledAt: at(-30, '10:00'),
      endedAt: null,
    },
    {
      id: id('0e01', 2),
      studentId: students.sara,
      halaqaId: halaqas.abuBakr,
      enrolledAt: at(-30, '10:00'),
      endedAt: at(-10, '10:00'),
    },
    {
      id: id('0e01', 3),
      studentId: students.sara,
      halaqaId: halaqas.omar,
      enrolledAt: at(-10, '10:00'),
      endedAt: null,
    },
    {
      id: id('0e01', 4),
      studentId: students.yousef,
      halaqaId: halaqas.abuBakr,
      enrolledAt: at(-30, '10:00'),
      endedAt: at(-5, '10:00'),
    },
    {
      id: id('0e01', 5),
      studentId: students.khaled,
      halaqaId: halaqas.abuBakr,
      enrolledAt: at(-30, '10:00'),
      endedAt: null,
    },
    {
      id: id('0e01', 6),
      studentId: students.layla,
      halaqaId: halaqas.omar,
      enrolledAt: at(-30, '10:00'),
      endedAt: null,
    },
    {
      id: id('0e01', 7),
      studentId: students.maryam,
      halaqaId: halaqas.old,
      enrolledAt: at(-200, '10:00'),
      endedAt: at(-40, '10:00'),
    },
    {
      // Still enrolled in a halaqa that was archived (not ended).
      id: id('0e01', 8),
      studentId: students.noor,
      halaqaId: halaqas.closed,
      enrolledAt: at(-30, '10:00'),
      endedAt: null,
    },
    // [student, halaqa, enrolled, ended] in days from today.
    ...(
      [
        ['omarSamer', 'abuBakr', -30, null],
        ['zaid', 'abuBakr', -30, null],
        ['hamza', 'abuBakr', -30, null],
        ['bilal', 'abuBakr', -30, null],
        ['anas', 'abuBakr', -30, null],
        ['tariq', 'abuBakr', -30, null],
        ['ahmad2', 'abuBakr', -30, null],
        ['ibrahim', 'abuBakr', -30, -18],
        ['ibrahim', 'abuBakr', -9, null],
        ['hana', 'omar', -30, null],
        ['hana', 'fajr', -30, null],
        ['rama', 'omar', -30, null],
        ['dana', 'omar', 0, null],
        ['salma', 'omar', -30, null],
        ['jana', 'omar', -8, null],
        ['longName', 'omar', -30, null],
        ['adult', 'fajr', -30, null],
        ['musab', 'fajr', -30, null],
        ['muadh', 'fajr', -30, null],
        ['siraj', 'fajr', -30, null],
        ['yazan', 'ali', -2, null],
        ['karam', 'ali', -2, null],
        ['laith', 'ali', -2, null],
        ['returning', 'old', -200, -40],
      ] as [string, string, number, number | null][]
    ).map(([student, halaqa, enrolled, ended], index) => ({
      id: id('0e01', index + 9),
      studentId: students[student],
      halaqaId: halaqas[halaqa],
      enrolledAt: at(enrolled, '00:01'),
      endedAt: ended === null ? null : at(ended, '10:00'),
    })),
  ];
  for (const row of enrollments)
    await prisma.enrollments.upsert({
      where: { id: row.id },
      update: row,
      create: row,
    });

  // Sara moved from Abu Bakr to Omar.
  const transfer = {
    id: id('0712', 1),
    studentId: students.sara,
    fromHalaqaId: halaqas.abuBakr,
    toHalaqaId: halaqas.omar,
    actingStaffId: adminId,
    transferredAt: at(-10, '10:00'),
  };
  await prisma.halaqaTransfers.upsert({
    where: { id: transfer.id },
    update: transfer,
    create: transfer,
  });

  // ---------- halaqa attendance ----------
  // The last 4 weeks. Today and one past day (missedDay) are not saved, so
  // they can be taken by hand. Halaqa Ali has nothing saved.
  const { PRESENT, LATE, ABSENT, EXCUSED } = StudentHalaqaAttendance;
  const patterns: Record<string, StudentHalaqaAttendance[]> = {
    omarSamer: [PRESENT],
    zaid: [LATE, PRESENT, LATE],
    hamza: [ABSENT, PRESENT, ABSENT],
    bilal: [EXCUSED, PRESENT],
    anas: [ABSENT],
    tariq: [LATE],
  };
  const usualPattern = [PRESENT, PRESENT, LATE, PRESENT, ABSENT, EXCUSED];
  const studentKeys = Object.fromEntries(
    Object.entries(students).map(([key, studentId]) => [studentId, key]),
  );
  const attendanceRows: Prisma.HalaqaAttendancesCreateManyInput[] = [];
  const sessionDays: Record<string, string[]> = {};
  const missedDay: Record<string, string> = {};
  for (const [halaqa, recordedById, lastOffset] of [
    ['abuBakr', staff.teacher1, -1],
    ['omar', staff.teacher2, -1],
    ['fajr', staff.teacher2, -1],
    ['closed', adminId, -4],
  ] as const) {
    const { meetingDays } = halaqaRows.find(({ key }) => key === halaqa)!;
    const days = Array.from({ length: 28 }, (_, i) => ammanDay(i - 28)).filter(
      (day) => day <= ammanDay(lastOffset) && isMeetingDay(meetingDays, day),
    );
    // Archived halaqas have no missed day: it can't be taken any more.
    if (halaqa !== 'closed') missedDay[halaqa] = days.splice(-2, 1)[0];
    sessionDays[halaqa] = days;

    for (const [index, day] of days.entries()) {
      const takenAt = new Date(`${day}T20:00:00+03:00`);
      for (const [n, enrollment] of enrollments.entries()) {
        if (
          enrollment.halaqaId !== halaqas[halaqa] ||
          enrollment.enrolledAt > takenAt ||
          (enrollment.endedAt && enrollment.endedAt < takenAt)
        )
          continue;
        const own = patterns[studentKeys[enrollment.studentId]];
        attendanceRows.push({
          id: id('0a7d', attendanceRows.length + 1),
          enrollmentId: enrollment.id,
          sessionDate: new Date(day),
          status: own
            ? own[index % own.length]
            : usualPattern[(index + n) % usualPattern.length],
          attendedAt: takenAt,
          recordedById,
        });
      }
    }
  }
  // Only this file's rows are replaced; days saved by hand are kept.
  await prisma.halaqaAttendances.deleteMany({
    where: { id: { startsWith: 'de300000-0a7d-' } },
  });
  await prisma.halaqaAttendances.createMany({
    data: attendanceRows,
    skipDuplicates: true,
  });

  // ---------- guardians ----------
  // The extra phone is optional, so some guardians have none.
  const guardians = [
    {
      id: id('0911', 1),
      fullName: 'علي أحمد',
      primaryPhone: '+962791111111',
      secondaryPhone: '+962781111111',
      children: ['ahmad', 'layla'],
    },
    {
      id: id('0911', 2),
      fullName: 'محمود سالم',
      primaryPhone: '+962792222222',
      secondaryPhone: null,
      children: ['sara'],
    },
    {
      id: id('0911', 3),
      fullName: 'خالد عمر',
      primaryPhone: '+962793333333',
      secondaryPhone: '+962775000003',
      children: ['yousef', 'khaled'],
    },
    {
      id: id('0911', 4),
      fullName: 'سامر عمر',
      primaryPhone: '+962795000004',
      secondaryPhone: '+962775000004',
      children: ['omarSamer'],
    },
    {
      id: id('0911', 5),
      fullName: 'ماهر زيد',
      primaryPhone: '+962795000005',
      secondaryPhone: '+962785000005',
      children: ['zaid', 'hamza', 'tariq'],
    },
    {
      id: id('0911', 6),
      fullName: 'رامي بلال',
      primaryPhone: '+962795000006',
      secondaryPhone: '+962775000006',
      children: ['bilal', 'ahmad2'],
    },
    // Hana and Rama have two guardians.
    {
      id: id('0911', 7),
      fullName: 'وليد حمدان',
      primaryPhone: '+962795000007',
      secondaryPhone: '+962775000007',
      children: ['hana', 'rama'],
    },
    {
      id: id('0911', 8),
      fullName: 'سناء عبد الله',
      primaryPhone: '+962795000008',
      secondaryPhone: null,
      children: ['hana', 'rama', 'dana'],
    },
    {
      id: id('0911', 9),
      fullName: 'حسين الشامي',
      primaryPhone: '+963933000009',
      secondaryPhone: '+962775000009',
      children: ['salma', 'jana', 'longName'],
    },
    {
      id: id('0911', 10),
      fullName: 'نادر مصعب',
      primaryPhone: '+962795000010',
      secondaryPhone: null,
      children: ['musab', 'muadh'],
    },
    {
      id: id('0911', 11),
      fullName: 'ولي أمر بلا طلاب',
      primaryPhone: '+962795000011',
      secondaryPhone: null,
      children: [],
    },
    {
      id: id('0911', 12),
      fullName: 'طلال يزن',
      primaryPhone: '+962795000012',
      secondaryPhone: '+962775000012',
      children: ['yazan', 'karam'],
    },
    {
      id: id('0911', 13),
      fullName: 'شادي آدم',
      primaryPhone: '+962795000013',
      secondaryPhone: '+962775000013',
      children: ['newBoy', 'newGirl', 'returning', 'refused'],
    },
    {
      id: id('0911', 14),
      fullName: 'سعيد إبراهيم',
      primaryPhone: '+962795000014',
      secondaryPhone: '+962775000014',
      children: ['maryam', 'ibrahim'],
    },
    {
      id: id('0911', 15),
      fullName: 'حسن نور',
      primaryPhone: '+962795000015',
      secondaryPhone: '+962775000015',
      children: ['noor'],
    },
    {
      id: id('0911', 16),
      fullName: 'فراس أنس',
      primaryPhone: '+962795000016',
      secondaryPhone: null,
      children: ['anas'],
    },
    {
      id: id('0911', 17),
      fullName: 'بهاء سراج',
      primaryPhone: '+962795000017',
      secondaryPhone: '+962775000017',
      children: ['siraj'],
    },
    {
      id: id('0911', 18),
      fullName: 'جمال ليث',
      primaryPhone: '+962795000018',
      secondaryPhone: '+962775000018',
      children: ['laith'],
    },
    {
      id: id('0911', 19),
      fullName: 'وائل كريم',
      primaryPhone: '+962795000019',
      secondaryPhone: null,
      children: ['newAlone'],
    },
  ];
  let linkNumber = 0;
  for (const { children, ...guardian } of guardians) {
    await prisma.guardians.upsert({
      where: { id: guardian.id },
      update: guardian,
      create: guardian,
    });
    for (const child of children) {
      const link = {
        id: id('0915', ++linkNumber),
        guardianId: guardian.id,
        studentId: students[child],
      };
      await prisma.guardianStudentLinks.upsert({
        where: { id: link.id },
        update: link,
        create: link,
      });
    }
  }

  // ---------- special case notes ----------
  const notes = [
    {
      studentId: students.ahmad,
      note: 'يعاني من حساسية من المكسرات.',
    },
    {
      studentId: students.yousef,
      note: 'انتقل إلى مدينة أخرى، تواصل مع ولي الأمر قبل إعادة التسجيل.',
    },
  ];
  for (const row of notes)
    await prisma.students.update({
      where: { id: row.studentId },
      data: { specialCaseNotes: row.note },
    });

  // ---------- term registrations ----------
  // Every request keeps the student's own school and phone.
  const studentAnswers = Object.fromEntries(
    studentRows.map((row) => [
      students[row.key],
      { schoolName: row.school, studentPhone: row.phone },
    ]),
  );
  const registrations = [
    {
      studentId: students.maryam,
      termId: terms['20261'],
      status: RegistrationStatus.PENDING,
      decidedById: null,
      decidedAt: null,
      rejectionReason: null,
      formAnswers: registrationAnswers('1to5', 'no'),
    },
    {
      studentId: students.layla,
      termId: terms['20261'],
      status: RegistrationStatus.APPROVED,
      decidedById: adminId,
      decidedAt: at(-29, '09:00'),
      rejectionReason: null,
      formAnswers: registrationAnswers('6to15', 'yes'),
    },
    {
      studentId: students.yousef,
      termId: terms['20262'],
      status: RegistrationStatus.REJECTED,
      decidedById: adminId,
      decidedAt: at(-3, '09:00'),
      rejectionReason: 'لا توجد مقاعد شاغرة في حلقة الفجر.',
      formAnswers: registrationAnswers('none', 'no'),
    },
  ];
  for (const row of registrations) {
    const data = {
      ...row,
      formAnswers: { ...studentAnswers[row.studentId], ...row.formAnswers },
    };
    await prisma.termRegistrations.upsert({
      where: {
        studentId_termId: { studentId: row.studentId, termId: row.termId },
      },
      update: data,
      create: data,
    });
  }

  // Sent from the public page, which doesn't save a term.
  const openRegistrations = [
    {
      studentId: students.newBoy,
      status: RegistrationStatus.PENDING,
      formAnswers: registrationAnswers('1to5', 'yes'),
    },
    {
      studentId: students.returning,
      status: RegistrationStatus.PENDING,
      formAnswers: registrationAnswers('6to15', 'yes'),
    },
    {
      studentId: students.newGirl,
      status: RegistrationStatus.PENDING,
      formAnswers: registrationAnswers('none', 'no'),
    },
    {
      studentId: students.newAlone,
      status: RegistrationStatus.PENDING,
      formAnswers: registrationAnswers('1to5', 'no'),
    },
    {
      studentId: students.refused,
      status: RegistrationStatus.REJECTED,
      decidedAt: at(-4, '09:00'),
      rejectionReason: 'العمر أقل من المطلوب.',
      formAnswers: registrationAnswers('none', 'no'),
    },
    // Approved means placed: Jana is in halaqa Omar.
    {
      studentId: students.jana,
      status: RegistrationStatus.APPROVED,
      decidedAt: at(-8, '00:01'),
      formAnswers: registrationAnswers('1to5', 'no'),
    },
  ];
  for (const [index, row] of openRegistrations.entries()) {
    const data = {
      ...row,
      formAnswers: { ...studentAnswers[row.studentId], ...row.formAnswers },
      submittedAt: at(-15 + index, '10:00'),
      decidedById: row.decidedAt ? adminId : null,
      decidedAt: row.decidedAt ?? null,
      rejectionReason: row.rejectionReason ?? null,
    };
    await prisma.termRegistrations.upsert({
      where: { id: id('07e9', index + 1) },
      update: data,
      create: { id: id('07e9', index + 1), ...data },
    });
  }

  // Everyone else in a halaqa sent the form a day before joining. The adult
  // didn't: the lookup finds no answers for him.
  const sentForm = new Set([
    students.adult,
    ...registrations.map((row) => row.studentId),
    ...openRegistrations.map((row) => row.studentId),
  ]);
  const memorizedOptions = ['1to5', 'none', '6to15', 'over15'];
  for (const [index, { studentId, enrolledAt }] of enrollments.entries()) {
    if (sentForm.has(studentId)) continue;
    sentForm.add(studentId);
    const memorized = memorizedOptions[index % memorizedOptions.length];
    const data = {
      studentId,
      status: RegistrationStatus.APPROVED,
      submittedAt: new Date(enrolledAt.getTime() - 24 * 60 * 60 * 1000),
      decidedById: adminId,
      decidedAt: enrolledAt,
      rejectionReason: null,
      formAnswers: {
        ...studentAnswers[studentId],
        ...registrationAnswers(memorized, memorized === 'none' ? 'no' : 'yes'),
      },
    };
    await prisma.termRegistrations.upsert({
      where: { id: id('07ea', index + 1) },
      update: data,
      create: { id: id('07ea', index + 1), ...data },
    });
  }

  // ---------- forms ----------
  const formRows = [
    {
      id: DEMO_FORM_ID,
      name: 'استبيان النشاط (تجريبي)',
      form: demoForm,
      note: 'مرتبط بأنشطة فيها مشاركون: مقفل للتعديل والحذف',
    },
    {
      id: SHORT_FORM_ID,
      name: 'نموذج مختصر (غير مستخدم)',
      form: shortForm,
      note: 'غير مرتبط بأي نشاط: يمكن تعديله وحذفه',
    },
    {
      id: VISIT_FORM_ID,
      name: 'نموذج زيارة المكتبة',
      form: visitForm,
      note: 'مرتبط بنشاط بلا مشاركين: مقفل، والنشاط يمكنه تغيير نموذجه',
    },
  ];
  for (const { note, ...row } of formRows) {
    void note;
    await prisma.forms.upsert({
      where: { id: row.id },
      update: row,
      create: row,
    });
  }

  await prisma.forms.upsert({
    where: { builtInType: BuiltInFormPurpose.STUDENT_REGISTRATION },
    update: { form: registrationExtras },
    create: {
      builtInType: BuiltInFormPurpose.STUDENT_REGISTRATION,
      name: BUILT_IN_FORMS.STUDENT_REGISTRATION.name,
      form: registrationExtras,
    },
  });

  // ---------- activities ----------
  const activityRows = [
    {
      key: 'trip',
      name: 'رحلة إلى الحديقة',
      level: ActivityLevel.CENTER_WIDE,
      halaqaIds: [],
      date: at(10, '09:00'),
      isFormEnabled: true,
      formClosesAt: at(7, '23:00'),
      archivedAt: null,
      note: 'مفتوح، فيه مشاركون: النموذج مقفل للتعديل',
    },
    {
      key: 'contest',
      name: 'مسابقة الحفظ',
      level: ActivityLevel.HALAQA_SPECIFIC,
      halaqaIds: [halaqas.abuBakr],
      date: at(6, '17:00'),
      isFormEnabled: true,
      formClosesAt: null,
      archivedAt: null,
      note: 'مفتوح لطلاب حلقة أبي بكر فقط',
    },
    {
      key: 'lecture',
      name: 'محاضرة آداب طالب العلم',
      level: ActivityLevel.CENTER_WIDE,
      halaqaIds: [],
      date: at(4, '18:00'),
      isFormEnabled: false,
      formClosesAt: null,
      archivedAt: null,
      note: 'التسجيل معطّل',
    },
    {
      key: 'sports',
      name: 'اليوم الرياضي',
      level: ActivityLevel.CENTER_WIDE,
      halaqaIds: [],
      date: at(5, '08:00'),
      isFormEnabled: true,
      formClosesAt: at(-1, '23:00'),
      archivedAt: null,
      note: 'انتهى موعد الإغلاق',
    },
    {
      key: 'yesterday',
      name: 'لقاء أولياء الأمور',
      level: ActivityLevel.CENTER_WIDE,
      halaqaIds: [],
      date: at(-1, '18:00'),
      isFormEnabled: true,
      formClosesAt: null,
      archivedAt: null,
      note: 'انتهى (أمس)، الحضور مسجّل',
    },
    {
      key: 'today',
      name: 'جلسة مراجعة اليوم',
      level: ActivityLevel.HALAQA_SPECIFIC,
      halaqaIds: [halaqas.abuBakr],
      date: at(0, '23:59'),
      isFormEnabled: true,
      formClosesAt: null,
      archivedAt: null,
      note: 'اليوم: يمكن تسجيل الحضور',
    },
    {
      key: 'archived',
      name: 'نشاط مؤرشف',
      level: ActivityLevel.CENTER_WIDE,
      halaqaIds: [],
      date: at(-20, '18:00'),
      isFormEnabled: false,
      formClosesAt: null,
      archivedAt: at(-15, '12:00'),
      note: 'مؤرشف: صفحة التسجيل 404',
    },
    {
      key: 'oldTerm',
      name: 'نشاط حلقة الفصل الماضي',
      level: ActivityLevel.HALAQA_SPECIFIC,
      halaqaIds: [halaqas.old],
      date: at(8, '17:00'),
      isFormEnabled: true,
      formClosesAt: null,
      // Archived with its term and halaqa (the archive cascade).
      archivedAt: at(-30, '12:00'),
      note: 'أُرشف مع فصله وحلقته: صفحة التسجيل 404',
    },
    {
      key: 'gathering',
      name: 'حفل ختام الحلقات',
      level: ActivityLevel.HALAQA_SPECIFIC,
      halaqaIds: [halaqas.abuBakr, halaqas.omar],
      date: at(12, '17:00'),
      isFormEnabled: true,
      formClosesAt: at(10, '23:00'),
      archivedAt: null,
      note: 'لحلقتين (أبي بكر وعمر): يقبل طلاب الحلقتين، ويراه المعلمان',
    },
    {
      key: 'library',
      name: 'زيارة المكتبة',
      level: ActivityLevel.HALAQA_SPECIFIC,
      halaqaIds: [halaqas.omar, halaqas.closed],
      date: at(9, '10:00'),
      isFormEnabled: true,
      formClosesAt: null,
      archivedAt: null,
      formId: VISIT_FORM_ID,
      note: 'لحلقة عمر وحلقة مؤرشفة، بلا مشاركين: يمكن تغيير نموذجه',
    },
  ];
  const activities: Record<string, string> = {};
  for (const [index, row] of activityRows.entries()) {
    const activityId = id('0ac7', index + 1);
    // `key` and `note` are only for this file and the summary table.
    const { key, note, halaqaIds, formId, ...fields } = row;
    void note;
    const data = {
      ...fields,
      isCenterWide: fields.level === ActivityLevel.CENTER_WIDE,
      location: 'مسجد المركز',
      formId: formId ?? DEMO_FORM_ID,
    };
    await prisma.activities.upsert({
      where: { id: activityId },
      update: data,
      create: { id: activityId, ...data },
    });
    await prisma.halaqaActivities.deleteMany({ where: { activityId } });
    if (halaqaIds.length) {
      await prisma.halaqaActivities.createMany({
        data: halaqaIds.map(
          (halaqaId: string): { activityId: string; halaqaId: string } => ({
            activityId,
            halaqaId,
          }),
        ),
      });
    }
    activities[key] = activityId;
  }

  // Staff working on activities ("إسناد الأنشطة" on the staff page).
  // Teacher 1 is the only one on the contest: removing them is refused.
  // The ended row is history and must not show as assigned.
  const activityAssignments = [
    { n: 1, staff: 'teacher1', activity: 'contest', endedAt: null },
    { n: 2, staff: 'supervisor', activity: 'trip', endedAt: null },
    { n: 3, staff: 'supervisor', activity: 'sports', endedAt: null },
    { n: 4, staff: 'teacher2', activity: 'gathering', endedAt: null },
    { n: 5, staff: 'teacher1', activity: 'gathering', endedAt: null },
    { n: 6, staff: 'teacher1', activity: 'today', endedAt: at(-2, '12:00') },
  ];
  for (const row of activityAssignments) {
    const data = {
      staffId: staff[row.staff],
      activityId: activities[row.activity],
      endedAt: row.endedAt,
    };
    await prisma.staffActivityAssignments.upsert({
      where: { id: id('0aa1', row.n) },
      update: data,
      create: { id: id('0aa1', row.n), ...data },
    });
  }

  // ---------- guests ----------
  const guest = {
    id: id('0957', 1),
    fullName: 'عمر الضيف',
    guardianName: 'سالم عمر',
    guardianPhone: '+962794444444',
  };
  await prisma.guests.upsert({
    where: { id: guest.id },
    update: guest,
    create: guest,
  });

  // ---------- participants ----------
  // Every participant has answers: manual registration fills the form too.
  const participants: {
    activity: string;
    studentId?: string;
    guestId?: string;
    formAnswers: Prisma.InputJsonObject;
    attendanceStatus?: AttendanceStatus;
  }[] = [
    { activity: 'trip', studentId: students.khaled, formAnswers: answers() },
    {
      activity: 'trip',
      studentId: students.maryam,
      formAnswers: answers({
        transport: 'parent',
        meals: { breakfast: false, lunch: true },
      }),
    },
    {
      activity: 'trip',
      guestId: guest.id,
      formAnswers: answers({ nickname: 'الضيف', transport: 'parent' }),
    },
    {
      activity: 'yesterday',
      studentId: students.ahmad,
      formAnswers: answers(),
      attendanceStatus: AttendanceStatus.PRESENT,
    },
    {
      activity: 'yesterday',
      studentId: students.layla,
      formAnswers: answers(),
      attendanceStatus: AttendanceStatus.ABSENT,
    },
    {
      activity: 'yesterday',
      guestId: guest.id,
      formAnswers: answers({ nickname: 'الضيف' }),
      attendanceStatus: AttendanceStatus.PRESENT,
    },
    { activity: 'today', studentId: students.ahmad, formAnswers: answers() },
    {
      activity: 'today',
      studentId: students.khaled,
      formAnswers: answers({
        age: 11,
        meals: { breakfast: true, lunch: true },
      }),
    },
    {
      activity: 'gathering',
      studentId: students.sara,
      formAnswers: answers({ nickname: 'أم سارة', shirtSize: 's' }),
    },
  ];
  for (const [index, row] of participants.entries()) {
    const participantId = id('0a77', index + 1);
    const data = {
      activityId: activities[row.activity],
      studentId: row.studentId ?? null,
      guestId: row.guestId ?? null,
      formAnswers: row.formAnswers,
      attendanceStatus: row.attendanceStatus ?? null,
      attendedAt: row.attendanceStatus ? at(-1, '18:30') : null,
    };
    await prisma.activityParticipants.upsert({
      where: { id: participantId },
      update: data,
      create: { id: participantId, ...data },
    });
  }

  // ---------- helpers ----------
  // They sign in with the username and the demo staff password.
  const delegateRows: {
    n: number;
    username: string | null;
    name: string | null;
    phone: string | null;
    createdBy: string;
    targets: [DelegateActionKey, string][];
    note: string;
  }[] = [
    {
      n: 1,
      username: 'helper-de300001',
      name: 'سامر المساعد',
      phone: '+962796000001',
      createdBy: 'teacher1',
      targets: [
        ['HALAQA_ATTENDANCE', halaqas.abuBakr],
        ['ACTIVITY_ATTENDANCE', activities.today],
      ],
      note: 'نشط: حلقة ونشاط',
    },
    {
      n: 2,
      username: 'helper-de300002',
      name: null,
      phone: null,
      createdBy: 'teacher1',
      targets: [['HALAQA_ATTENDANCE', halaqas.ali]],
      note: 'لم يسجّل الدخول بعد: يُطلب منه الاسم والهاتف',
    },
    {
      n: 3,
      username: null,
      name: 'خالد المساعد السابق',
      phone: '+962796000003',
      createdBy: 'teacher1',
      targets: [],
      note: 'انتهى وصوله، وله طلب ما زال بانتظار القرار',
    },
    {
      n: 4,
      username: 'helper-de300004',
      name: 'منى المساعدة',
      phone: '+962796000004',
      createdBy: 'teacher2',
      targets: [['HALAQA_ATTENDANCE', halaqas.omar]],
      note: 'مساعدة المعلم الثاني: لا يراها المعلم الأول',
    },
  ];
  for (const row of delegateRows) {
    const delegateId = id('0de1', row.n);
    const data = {
      username: row.username,
      passwordHash: row.username ? staffHash : null,
      name: row.name,
      phone: row.phone,
      accessExpiresAt: row.username
        ? new Date(Date.now() + DAY)
        : at(-1, '20:00'),
      createdById: staff[row.createdBy],
    };
    await prisma.delegates.upsert({
      where: { id: delegateId },
      update: data,
      create: { id: delegateId, ...data },
    });
    await prisma.delegatePermissions.deleteMany({ where: { delegateId } });
    await prisma.delegatePermissions.createMany({
      data: row.targets.flatMap(([key, targetId]) => {
        const action = delegateActions[key];
        return [action.permission, ...action.pagePermissions].map((needed) => ({
          delegateId,
          permissionId: permissionId(
            needed.permission_resource,
            needed.permission_action,
          ),
          scope: ScopeType.ASSIGNED_CLASS,
          [action.target]: targetId,
        }));
      }),
    });
  }

  // What the helper sends for a whole halaqa on one day.
  const halaqaRequest = (halaqa: string, day: string) => ({
    key: 'HALAQA_ATTENDANCE' as const,
    targetId: halaqas[halaqa],
    body: {
      date: day,
      students: enrollments
        .filter(
          (row) =>
            row.halaqaId === halaqas[halaqa] &&
            row.endedAt === null &&
            today(row.enrolledAt) <= day,
        )
        .map((row, index) => ({
          enrollmentId: row.id,
          status: usualPattern[index % usualPattern.length],
        })),
    },
  });
  const todayRoster = participants.flatMap(({ activity }, index) =>
    activity === 'today' ? [id('0a77', index + 1)] : [],
  );
  const delegateRequests = [
    {
      delegate: 1,
      ...halaqaRequest('abuBakr', missedDay.abuBakr),
      status: DelegateRequestStatus.PENDING,
      createdAt: at(-1, '21:00'),
      note: 'يُقبل ويُحفظ',
    },
    {
      delegate: 1,
      key: 'ACTIVITY_ATTENDANCE' as const,
      targetId: activities.today,
      body: { roster: todayRoster, present: todayRoster.slice(0, 1) },
      status: DelegateRequestStatus.PENDING,
      createdAt: new Date(),
      note: 'يُقبل ويُحفظ (نشاط اليوم)',
    },
    {
      delegate: 3,
      ...halaqaRequest('abuBakr', sessionDays.abuBakr.at(-1)!),
      status: DelegateRequestStatus.PENDING,
      createdAt: at(-1, '19:00'),
      note: 'قبوله يُرفض: حضور ذلك اليوم محفوظ',
    },
    {
      delegate: 3,
      ...halaqaRequest('abuBakr', sessionDays.abuBakr[0]),
      status: DelegateRequestStatus.ACCEPTED,
      createdAt: at(-2, '18:00'),
      note: 'مقبول (سجل)',
    },
    {
      delegate: 3,
      ...halaqaRequest('abuBakr', sessionDays.abuBakr[1]),
      status: DelegateRequestStatus.REJECTED,
      createdAt: at(-2, '19:00'),
      note: 'مرفوض (سجل)',
    },
    {
      delegate: 4,
      ...halaqaRequest('omar', missedDay.omar),
      status: DelegateRequestStatus.PENDING,
      createdAt: at(-1, '21:00'),
      note: 'يراه المعلم الثاني فقط',
    },
  ];
  for (const [index, row] of delegateRequests.entries()) {
    const action = delegateActions[row.key];
    const data = {
      delegateId: id('0de1', row.delegate),
      arabicActionName: action.arabicName,
      method: action.method,
      path: action.path.replace(':id', row.targetId),
      body: row.body,
      status: row.status,
      createdAt: row.createdAt,
      decidedAt:
        row.status === DelegateRequestStatus.PENDING ? null : at(-1, '09:00'),
    };
    await prisma.delegateRequests.upsert({
      where: { id: id('0de9', index + 1) },
      update: data,
      create: { id: id('0de9', index + 1), ...data },
    });
  }

  // ---------- summary ----------
  const origin = `http://localhost:${process.env.PORT ?? 3000}`;
  console.log(
    '\nStaff (demo password: DEMO_STAFF_PASSWORD in prisma/seed-demo.ts)',
  );
  console.table([
    { email: ADMIN_EMAIL, role: 'superadmin' },
    ...staffRows.map((row) => ({
      email: row.email,
      role: `${row.jobTitle ?? '-'} / ${row.status}${row.isDeleted ? ' / deleted' : ''}${row.canLogin ? '' : ' / no login'}`,
    })),
  ]);
  console.log('Students (apply with national ID or passport + date of birth)');
  console.table(
    studentRows.map((row) => ({
      name: row.fullName,
      identity: row.nationalId ?? `${row.passportNumber} (${row.nationality})`,
      dateOfBirth: row.dob,
      expected: row.expected,
    })),
  );
  console.log('Activities');
  console.table(
    activityRows.map((row) => ({
      name: row.name,
      state: row.note,
      apply: `${origin}/applications/activities/${activities[row.key]}`,
    })),
  );
  console.log('Forms');
  console.table([
    ...formRows.map((row) => ({ name: row.name, state: row.note })),
    {
      name: BUILT_IN_FORMS.STUDENT_REGISTRATION.name,
      state: `built-in, 6 extra fields: ${origin}/students/registration (closed until opened from the forms page)`,
    },
  ]);
  console.log('Activity assignments');
  console.table(
    activityAssignments.map((row) => ({
      staff: row.staff,
      activity: row.activity,
      state: row.endedAt ? 'ended (history)' : 'active',
    })),
  );
  console.log('Halaqa days left unsaved on purpose (can be taken by hand)');
  console.table(missedDay);
  console.log('Helpers (sign in with the demo staff password)');
  console.table(
    delegateRows.map((row) => ({
      username: row.username ?? '-',
      createdBy: row.createdBy,
      state: row.note,
    })),
  );
  console.log('Helper requests');
  console.table(
    delegateRequests.map((row) => ({
      action: delegateActions[row.key].arabicName,
      status: row.status,
      expected: row.note,
    })),
  );
}

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
