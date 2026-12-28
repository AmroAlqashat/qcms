import 'dotenv/config';
import {
  BuiltInFormPurpose,
  Prisma,
  PrismaClient,
} from '../src/prisma/generated/client';
import { createPrismaAdapter } from '../src/prisma/prisma-adapter';
import {
  BUILT_IN_FORMS,
  STUDENT_REGISTRATION_OPTIONAL_FIELDS,
} from '../src/common/built-in-forms';
import { COUNTRIES } from '../src/common/countries';

const starterForm = {
  id: 'a1387869-0b48-4db5-be4c-68c18ace06e8',
  name: 'تسجيل طالب في نشاط',
  form: {
    display: 'form',
    components: [
      {
        type: 'textfield',
        key: 'firstName',
        label: 'اسم الطالب الأول',
        input: true,
        validate: { required: true },
      },
      {
        type: 'select',
        key: 'nationality',
        label: 'جنسية الطالب',
        input: true,
        data: { values: COUNTRIES },
        validate: { required: true },
        defaultValue: 'jordan',
      },
      {
        type: 'textfield',
        key: 'nationalId',
        label: 'الرقم الوطني للطالب',
        input: true,
        validate: { required: true },
        conditional: { show: true, when: 'nationality', eq: 'jordan' },
      },
      {
        type: 'textfield',
        key: 'passportNumber',
        label: 'رقم جواز السفر',
        input: true,
        validate: { required: true },
        customConditional: "show = data.nationality !== 'jordan';",
      },
      {
        type: 'datetime',
        key: 'dateOfBirth',
        label: 'تاريخ ميلاد الطالب',
        input: true,
        enableTime: false,
        format: 'yyyy-MM-dd',
        validate: { required: true },
      },
      {
        type: 'button',
        key: 'submit',
        label: 'تسجيل الطالب',
        action: 'submit',
        theme: 'primary',
        input: true,
      },
    ],
  },
};

const registrationForm = {
  builtInType: BuiltInFormPurpose.STUDENT_REGISTRATION,
  name: BUILT_IN_FORMS.STUDENT_REGISTRATION.name,
  form: {
    display: 'form',
    components: [
      ...STUDENT_REGISTRATION_OPTIONAL_FIELDS,
      {
        type: 'button',
        key: 'submit',
        label: 'إرسال الطلب',
        action: 'submit',
        theme: 'primary',
        input: true,
      },
    ],
  },
};

function addOptionalRegistrationFields(form: Prisma.InputJsonValue) {
  const asObject = (
    value: Prisma.InputJsonValue,
  ): Prisma.InputJsonObject | undefined =>
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    !('toJSON' in value)
      ? (value as Prisma.InputJsonObject)
      : undefined;
  const formObject = asObject(form) ?? {};
  const components: (Prisma.InputJsonValue | null)[] = Array.isArray(
    formObject.components,
  )
    ? [...(formObject.components as Prisma.InputJsonArray)]
    : [];
  const componentKey = (component: Prisma.InputJsonValue | null) => {
    if (component === null) return undefined;
    const object = asObject(component);
    return typeof object?.key === 'string' ? object.key : undefined;
  };
  const existingKeys = new Set(components.map(componentKey));
  const missingFields = STUDENT_REGISTRATION_OPTIONAL_FIELDS.filter((field) =>
    typeof field.key === 'string' ? !existingKeys.has(field.key) : false,
  );
  const submitIndex = components.findIndex(
    (component) => componentKey(component) === 'submit',
  );
  components.splice(
    submitIndex < 0 ? components.length : submitIndex,
    0,
    ...missingFields,
  );
  return { ...formObject, display: 'form', components };
}

async function main() {
  const prisma = new PrismaClient({ adapter: createPrismaAdapter() });
  try {
    await prisma.forms.upsert({
      where: { id: starterForm.id },
      create: starterForm,
      update: {},
    });
    const existingRegistrationForm = await prisma.forms.findUnique({
      where: { builtInType: registrationForm.builtInType },
      select: { form: true },
    });
    await prisma.forms.upsert({
      where: { builtInType: registrationForm.builtInType },
      create: registrationForm,
      update: {
        name: registrationForm.name,
        form: addOptionalRegistrationFields(
          (existingRegistrationForm?.form ??
            registrationForm.form) as Prisma.InputJsonValue,
        ),
      },
    });
    console.log(
      'Activity starter form and student registration form are available.',
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
