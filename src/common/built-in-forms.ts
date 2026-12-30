import { BuiltInFormPurpose, Prisma } from '../prisma/generated/client';
import { toLatinDigits } from './latin-digits';
import { COUNTRIES } from './countries';
import { cleanPhone, PHONE_ERROR, PHONE_EXAMPLE, PHONE_HINT } from './phone';

type FormComponent = Record<string, unknown> & { key: string };

type BuiltInFormDefinition = {
  name: string;
  fixedFields: FormComponent[];
  // Arabic digits and spaces are allowed in these, then cleaned.
  idKeys: string[];
  phoneKeys: string[];
};

const DIGITS = '0-9٠-٩۰-۹';
// Hidden direction marks that come with a number copied from a phone.
const MARKS = '\\u200e\\u200f\\u202a-\\u202e\\u2066-\\u2069';

const textField = (key: string, label: string, required = true) => ({
  type: 'textfield',
  key,
  label,
  input: true,
  validate: { required, maxLength: 100 },
});

const phoneField = (key: string, label: string, required = true) => ({
  type: 'textfield',
  key,
  label,
  input: true,
  placeholder: PHONE_EXAMPLE,
  description: PHONE_HINT,
  // Only the start and length; cleanPhone and PHONE check the rest.
  validate: {
    required,
    pattern: `^[${MARKS} ]*(\\+|00|٠٠|[0٠۰][7٧۷])[${DIGITS}${MARKS} ()-]{7,22}$`,
  },
  errors: { pattern: PHONE_ERROR },
});

const nationalityField = () => ({
  type: 'select',
  key: 'nationality',
  label: 'جنسية الطالب',
  input: true,
  data: { values: COUNTRIES },
  validate: { required: true },
  defaultValue: 'jordan',
});

export const STUDENT_REGISTRATION_OPTIONAL_FIELDS: Prisma.InputJsonObject[] = [
  {
    ...textField('schoolName', 'اسم المدرسة', false),
  },
  phoneField('studentPhone', 'رقم هاتف الطالب', false),
  {
    type: 'textarea',
    key: 'specialNeedsClarification',
    label: 'توضيح الاحتياجات الخاصة',
    input: true,
    validate: { required: false, maxLength: 1000 },
  },
];

// Fixed fields live in code, not in the database: the admin only builds the
// extra fields, which are saved in Forms.form and shown after these.
export const BUILT_IN_FORMS: Record<BuiltInFormPurpose, BuiltInFormDefinition> =
  {
    STUDENT_REGISTRATION: {
      name: 'تسجيل الطلاب',
      fixedFields: [
        // First: the page finds a student already in the system by these.
        {
          type: 'fieldset',
          key: 'studentIdentity',
          legend: 'هوية الطالب',
          input: false,
          components: [
            nationalityField(),
            {
              ...textField('nationalId', 'الرقم الوطني للطالب'),
              validate: { required: true, pattern: `^[${DIGITS}]{10}$` },
              errors: { pattern: 'الرقم الوطني يتكون من 10 أرقام' },
              conditional: { show: true, when: 'nationality', eq: 'jordan' },
            },
            {
              ...textField('passportNumber', 'رقم جواز السفر'),
              validate: {
                required: true,
                pattern: `^[A-Za-z${DIGITS} ]{5,20}$`,
              },
              errors: { pattern: 'رقم جواز السفر غير صالح' },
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
          ],
        },
        {
          type: 'fieldset',
          key: 'studentDetails',
          legend: 'بيانات الطالب',
          input: false,
          components: [textField('studentFullName', 'اسم الطالب الرباعي')],
        },
        {
          type: 'fieldset',
          key: 'guardianDetails',
          legend: 'بيانات ولي الأمر',
          input: false,
          components: [
            textField('guardianFullName', 'اسم ولي الأمر'),
            phoneField('guardianPrimaryPhone', 'رقم الهاتف'),
            phoneField('guardianSecondaryPhone', 'رقم هاتف إضافي', false),
          ],
        },
      ],
      idKeys: ['nationalId', 'passportNumber'],
      phoneKeys: ['guardianPrimaryPhone', 'guardianSecondaryPhone'],
    },
  };

function collectKeys(components: unknown, keys: Set<string>) {
  if (!Array.isArray(components)) return keys;
  for (const component of components as Record<string, unknown>[]) {
    if (typeof component?.key === 'string') keys.add(component.key);
    collectKeys(component?.components, keys);
    if (Array.isArray(component?.columns))
      for (const column of component.columns as Record<string, unknown>[])
        collectKeys(column?.components, keys);
  }
  return keys;
}

export function fixedFieldKeys(purpose: BuiltInFormPurpose) {
  return collectKeys(BUILT_IN_FORMS[purpose].fixedFields, new Set());
}

// The extra fields can't reuse a fixed field's key: it would overwrite its value.
export function fixedKeyClash(
  purpose: BuiltInFormPurpose,
  components: unknown,
): string | undefined {
  const fixed = fixedFieldKeys(purpose);
  const clash = [...collectKeys(components, new Set())].find((key) =>
    fixed.has(key),
  );
  return clash && `المفتاح «${clash}» محجوز لحقل أساسي، استخدم مفتاحًا آخر`;
}

// Activity forms: the apply page asks for these first, in its own HTML.
// Shown here only so the admin's previews match that page.
export const ACTIVITY_FIXED_FIELDS: FormComponent[] = [
  {
    type: 'fieldset',
    key: 'studentDetails',
    legend: 'بيانات الطالب',
    input: false,
    components: [
      nationalityField(),
      {
        ...textField('nationalId', 'الرقم الوطني للطالب'),
        validate: { required: true, maxLength: 20 },
        conditional: { show: true, when: 'nationality', eq: 'jordan' },
      },
      {
        ...textField('passportNumber', 'رقم جواز السفر'),
        validate: { required: true, maxLength: 50 },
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
    ],
  },
];

export function fixedFieldsOf(purpose: BuiltInFormPurpose | null) {
  return purpose ? BUILT_IN_FORMS[purpose].fixedFields : ACTIVITY_FIXED_FIELDS;
}

export function withFixedFields(
  purpose: BuiltInFormPurpose | null,
  form: unknown,
) {
  const extras = (form as { components?: unknown[] } | null)?.components;
  return {
    display: 'form',
    components: [
      ...fixedFieldsOf(purpose),
      ...(Array.isArray(extras) ? extras : []),
    ],
  };
}

// Fixed values go to real columns; everything else is kept as formAnswers.
export function splitAnswers(
  purpose: BuiltInFormPurpose,
  answers: Record<string, unknown>,
) {
  const fixed = fixedFieldKeys(purpose);
  const { idKeys, phoneKeys } = BUILT_IN_FORMS[purpose];
  const entries = Object.entries(answers);
  const fixedValues = Object.fromEntries(
    entries
      .filter(([key]) => fixed.has(key))
      .map(([key, value]) => [
        key,
        typeof value !== 'string'
          ? value
          : idKeys.includes(key)
            ? toLatinDigits(value).replace(/\s/g, '').toUpperCase()
            : phoneKeys.includes(key)
              ? cleanPhone(value)
              : value,
      ]),
  );
  return {
    fixedValues,
    formAnswers: Object.fromEntries(entries.filter(([key]) => !fixed.has(key))),
  };
}
