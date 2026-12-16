import 'dotenv/config';
import {
  BuiltInFormPurpose,
  PrismaClient,
} from '../src/prisma/generated/client';
import { createPrismaAdapter } from '../src/prisma/prisma-adapter';
import { BUILT_IN_FORMS } from '../src/common/built-in-forms';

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
        data: {
          values: [
            { label: 'أردنية', value: 'jordan' },
            { label: 'جنسية أخرى', value: 'other' },
          ],
        },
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
        conditional: { show: true, when: 'nationality', eq: 'other' },
      },
      {
        type: 'textfield',
        key: 'foreignNationality',
        label: 'اسم الجنسية',
        input: true,
        validate: { required: true },
        conditional: { show: true, when: 'nationality', eq: 'other' },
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

// Starts with no extra fields: the admin adds them from the forms page.
const registrationForm = {
  builtInType: BuiltInFormPurpose.STUDENT_REGISTRATION,
  name: BUILT_IN_FORMS.STUDENT_REGISTRATION.name,
  form: {
    display: 'form',
    components: [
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

async function main() {
  const prisma = new PrismaClient({ adapter: createPrismaAdapter() });
  try {
    await prisma.forms.upsert({
      where: { id: starterForm.id },
      create: starterForm,
      update: {},
    });
    await prisma.forms.upsert({
      where: { builtInType: registrationForm.builtInType },
      create: registrationForm,
      update: { name: registrationForm.name },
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
