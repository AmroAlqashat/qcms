import { BuiltInFormPurpose } from '../prisma/generated/client';
import { toLatinDigits } from './latin-digits';

type FormComponent = Record<string, unknown> & { key: string };

type BuiltInFormDefinition = {
  name: string;
  fixedFields: FormComponent[];
  // Fields typed as digits: Arabic digits and spaces are allowed, then cleaned.
  digitKeys: string[];
};

const DIGITS = '0-9٠-٩۰-۹';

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
  validate: { required, pattern: `^\\+?[${DIGITS} ]{7,20}$` },
  errors: { pattern: 'أدخل رقم هاتف صحيحًا بالأرقام فقط' },
});

// Fixed fields live in code, not in the database: the admin only builds the
// extra fields, which are saved in Forms.form and shown after these.
export const BUILT_IN_FORMS: Record<BuiltInFormPurpose, BuiltInFormDefinition> =
  {
    STUDENT_REGISTRATION: {
      name: 'تسجيل الطلاب',
      fixedFields: [
        {
          type: 'fieldset',
          key: 'studentDetails',
          legend: 'بيانات الطالب',
          input: false,
          components: [
            textField('studentFullName', 'اسم الطالب الرباعي'),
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
              ...textField('nationalId', 'الرقم الوطني للطالب'),
              validate: { required: true, pattern: `^[${DIGITS}]{1,20}$` },
              errors: { pattern: 'أدخل الرقم الوطني بالأرقام فقط' },
              conditional: { show: true, when: 'nationality', eq: 'jordan' },
            },
            {
              ...textField('passportNumber', 'رقم جواز السفر'),
              validate: { required: true, maxLength: 50 },
              conditional: { show: true, when: 'nationality', eq: 'other' },
            },
            {
              ...textField('foreignNationality', 'اسم الجنسية'),
              validate: { required: true, maxLength: 100 },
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
          ],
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
      digitKeys: [
        'nationalId',
        'passportNumber',
        'guardianPrimaryPhone',
        'guardianSecondaryPhone',
      ],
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
        ...textField('nationalId', 'الرقم الوطني للطالب'),
        validate: { required: true, maxLength: 20 },
        conditional: { show: true, when: 'nationality', eq: 'jordan' },
      },
      {
        ...textField('passportNumber', 'رقم جواز السفر'),
        validate: { required: true, maxLength: 50 },
        conditional: { show: true, when: 'nationality', eq: 'other' },
      },
      {
        ...textField('foreignNationality', 'اسم الجنسية'),
        validate: { required: true, maxLength: 100 },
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
  const { digitKeys } = BUILT_IN_FORMS[purpose];
  const entries = Object.entries(answers);
  const fixedValues = Object.fromEntries(
    entries
      .filter(([key]) => fixed.has(key))
      .map(([key, value]) => [
        key,
        digitKeys.includes(key) && typeof value === 'string'
          ? toLatinDigits(value).replace(/\s/g, '')
          : value,
      ]),
  );
  return {
    fixedValues,
    formAnswers: Object.fromEntries(entries.filter(([key]) => !fixed.has(key))),
  };
}
