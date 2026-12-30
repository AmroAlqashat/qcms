import { config } from 'dotenv';
import { actionKeys, resourceKeys } from './permission-catalog-labels';
import {
  Prisma,
  PrismaClient,
  ScopeType,
} from '../src/prisma/generated/client';
import { createPrismaAdapter } from '../src/prisma/prisma-adapter';

// C = CENTER_WIDE, H = ASSIGNED_CLASS, O = OWN_ACCOUNT.
const crudActions = [
  { action: 'إنشاء', key: 'create' },
  { action: 'عرض', key: 'read' },
  { action: 'تحديث', key: 'update' },
  { action: 'حذف', key: 'delete' },
] as const;

type CrudActionKey = (typeof crudActions)[number]['key'];

type PermissionResourceDefinition = {
  resource: string;
  category: string;
  scopes: string;
  scopeOverrides?: Partial<Record<CrudActionKey, string>>;
  actions?: readonly CrudActionKey[];
};

// List an action only when the app checks it.
const permissionResources: readonly PermissionResourceDefinition[] = [
  {
    resource: 'دعوات الموظفين',
    category: 'الموظفون والصلاحيات',
    scopes: 'C',
    actions: ['read', 'delete'],
  },
  {
    resource: 'الموظفون',
    category: 'الموظفون والصلاحيات',
    scopes: 'C',
    scopeOverrides: { read: 'CO', update: 'CO' },
  },
  {
    resource: 'المنح المباشرة',
    category: 'الموظفون والصلاحيات',
    scopes: 'C',
    actions: ['read', 'update'],
  },
  {
    resource: 'قوالب الصلاحيات',
    category: 'الموظفون والصلاحيات',
    scopes: 'C',
  },
  {
    resource: 'تعيينات الفصول للموظفين',
    category: 'الموظفون والصلاحيات',
    scopes: 'C',
    actions: ['update'],
  },
  {
    resource: 'تعيينات الأنشطة للموظفين',
    category: 'الموظفون والصلاحيات',
    scopes: 'C',
    actions: ['update'],
  },
  {
    resource: 'الأرشيف',
    category: 'السجل والأرشيف',
    scopes: 'C',
    actions: ['read', 'create', 'update'],
  },
  {
    resource: 'الفصول الدراسية',
    category: 'الحلقات والأنشطة',
    scopes: 'C',
    actions: ['create', 'read'],
  },
  {
    resource: 'الحلقات',
    category: 'الحلقات والأنشطة',
    scopes: 'CH',
    actions: ['create', 'read', 'update'],
  },
  {
    resource: 'الأنشطة',
    scopeOverrides: { read: 'CH' },
    category: 'الحلقات والأنشطة',
    scopes: 'C',
    actions: ['create', 'read', 'update'],
  },
  {
    resource: 'النماذج',
    category: 'الحلقات والأنشطة',
    scopes: 'C',
  },
  {
    resource: 'تسجيلات الطلاب',
    category: 'الطلاب',
    scopes: 'CH',
  },
  {
    resource: 'مشاركو الأنشطة',
    category: 'الحلقات والأنشطة',
    scopes: 'CH',
    actions: ['create', 'read', 'update'],
  },
  {
    resource: 'حضور الحلقات',
    category: 'الحلقات والأنشطة',
    scopes: 'CH',
    actions: ['read', 'create', 'update'],
  },
  {
    resource: 'تفويض الوصول',
    category: 'الحلقات والأنشطة',
    scopes: 'CH',
    actions: ['create', 'read', 'delete'],
  },
  {
    resource: 'طلبات التفويض',
    category: 'الحلقات والأنشطة',
    scopes: 'CH',
    actions: ['read', 'update'],
  },
  {
    resource: 'الطلاب',
    category: 'الطلاب',
    scopes: 'CH',
    actions: ['read', 'update'],
  },
  {
    resource: 'أولياء الأمور',
    category: 'الطلاب',
    scopes: 'CH',
    actions: ['read', 'update'],
  },
  {
    resource: 'روابط الطلاب بأولياء الأمور',
    category: 'الطلاب',
    scopes: 'CH',
    actions: ['create', 'delete'],
  },
  {
    resource: 'تسجيلات الفصول',
    category: 'الطلاب',
    scopes: 'C',
    actions: ['read', 'update'],
  },
  {
    resource: 'الحالات الخاصة',
    category: 'الطلاب',
    scopes: 'C',
    actions: ['read', 'update'],
  },
  {
    resource: 'الإعدادات',
    category: 'الإعدادات',
    scopes: 'C',
    actions: ['read', 'update'],
  },
];

const permissionCatalog = permissionResources.flatMap(
  ({ resource, category, scopes, scopeOverrides, actions }) =>
    crudActions
      .filter(({ key }) => !actions || actions.includes(key))
      .map(({ action, key }) => ({
        resource,
        action,
        category,
        scopes: scopeOverrides?.[key] ?? scopes,
      })),
);

const scopeByCode: Record<string, ScopeType> = {
  C: ScopeType.CENTER_WIDE,
  H: ScopeType.ASSIGNED_CLASS,
  O: ScopeType.OWN_ACCOUNT,
};

function getScopeType(code: string): ScopeType {
  const scopeType = scopeByCode[code];
  if (!scopeType) {
    throw new Error(`رمز نطاق الصلاحية غير مدعوم: ${code}`);
  }
  return scopeType;
}

export async function seedPermissions(tx: Prisma.TransactionClient) {
  const resources = new Map<string, number>();
  const actions = new Map<string, number>();
  const superadminRoles = await tx.roles.findMany({
    where: { isSuperAdminRole: true },
    select: { id: true },
  });

  const permissionIds: string[] = [];
  for (const item of permissionCatalog) {
    if (!resources.has(item.resource)) {
      const engName = resourceKeys[item.resource];
      if (!engName) throw new Error('مفتاح مورد الصلاحية مفقود');
      const resource = await tx.permission_resources.upsert({
        where: { eng_name: engName },
        update: { arb_name: item.resource },
        create: { eng_name: engName, arb_name: item.resource },
        select: { id: true },
      });
      resources.set(item.resource, resource.id);
    }
    if (!actions.has(item.action)) {
      const engName = actionKeys[item.action];
      if (!engName) throw new Error('مفتاح إجراء الصلاحية مفقود');
      const action = await tx.permission_actions.upsert({
        where: { eng_name: engName },
        update: { arb_name: item.action },
        create: { eng_name: engName, arb_name: item.action },
        select: { id: true },
      });
      actions.set(item.action, action.id);
    }

    const resource = resources.get(item.resource)!;
    const action = actions.get(item.action)!;
    const allowedScopes = [...item.scopes].map(getScopeType);
    const permission = await tx.permissions.upsert({
      where: { resource_action: { resource, action } },
      update: { category: item.category, allowedScopes },
      create: { resource, action, category: item.category, allowedScopes },
    });

    permissionIds.push(permission.id);

    // Superadmin roles always hold every permission, including ones added
    // after setup (initialize-superadmin only grants what existed then).
    // Same scope rule as setup: center-wide when allowed. Normal roles get
    // new permissions only when an admin assigns them.
    if (superadminRoles.length) {
      const scopes = allowedScopes.includes(ScopeType.CENTER_WIDE)
        ? [ScopeType.CENTER_WIDE]
        : allowedScopes;
      await tx.rolePermissions.createMany({
        data: superadminRoles.flatMap((role) =>
          scopes.map((scopeType) => ({
            roleId: role.id,
            permissionId: permission.id,
            scopeType,
          })),
        ),
        skipDuplicates: true,
      });
    }
  }

  // Permissions that left the catalog do nothing, so remove them everywhere.
  const removed = { permissionId: { notIn: permissionIds } };
  await tx.rolePermissions.deleteMany({ where: removed });
  await tx.directPermissionGrants.deleteMany({ where: removed });
  await tx.permissions.deleteMany({ where: { id: { notIn: permissionIds } } });
  await tx.permission_resources.deleteMany({
    where: { permissions: { none: {} } },
  });

  return permissionCatalog.length;
}

// Importing this file only exposes the seed function; CLI execution owns its client.
if (require.main === module) {
  config();
  const prisma = new PrismaClient({ adapter: createPrismaAdapter() });
  prisma
    .$transaction((tx) => seedPermissions(tx), { timeout: 30_000 })
    .then((count) => console.log(`Seeded ${count} permissions.`))
    .catch(() => {
      console.error(
        'Permission seed failed. Check the connection and migrations.',
      );
      process.exitCode = 1;
    })
    .finally(async () => {
      await prisma.$disconnect();
    });
}
