-- Save every phone as + then the country code. Other shapes stay as they are.
UPDATE "Guardians" SET "primaryPhone" = regexp_replace("primaryPhone", '^(\+962|00962|962|0)0?(7\d{8})$', '+962\2') WHERE "primaryPhone" ~ '^(\+962|00962|962|0)0?(7\d{8})$';
UPDATE "Guardians" SET "secondaryPhone" = regexp_replace("secondaryPhone", '^(\+962|00962|962|0)0?(7\d{8})$', '+962\2') WHERE "secondaryPhone" ~ '^(\+962|00962|962|0)0?(7\d{8})$';
UPDATE "Students" SET "studentPhone" = regexp_replace("studentPhone", '^(\+962|00962|962|0)0?(7\d{8})$', '+962\2') WHERE "studentPhone" ~ '^(\+962|00962|962|0)0?(7\d{8})$';
UPDATE "StaffMembers" SET "phone" = regexp_replace("phone", '^(\+962|00962|962|0)0?(7\d{8})$', '+962\2') WHERE "phone" ~ '^(\+962|00962|962|0)0?(7\d{8})$';
UPDATE "delegates" SET "phone" = regexp_replace("phone", '^(\+962|00962|962|0)0?(7\d{8})$', '+962\2') WHERE "phone" ~ '^(\+962|00962|962|0)0?(7\d{8})$';
UPDATE "Guests" SET "guardianPhone" = regexp_replace("guardianPhone", '^(\+962|00962|962|0)0?(7\d{8})$', '+962\2') WHERE "guardianPhone" ~ '^(\+962|00962|962|0)0?(7\d{8})$';
UPDATE "TermRegistrations"
SET "formAnswers" = jsonb_set("formAnswers", '{studentPhone}', to_jsonb(regexp_replace("formAnswers"->>'studentPhone', '^(\+962|00962|962|0)0?(7\d{8})$', '+962\2')))
WHERE "formAnswers"->>'studentPhone' ~ '^(\+962|00962|962|0)0?(7\d{8})$';

-- The student phone box is saved with the registration form: add the example and the rule.
UPDATE "Forms"
SET "form" = jsonb_set("form", '{components}', (
  SELECT jsonb_agg(
    CASE WHEN component->>'key' = 'studentPhone' AND component->>'type' = 'textfield'
      THEN component || jsonb_build_object('validate', $json${"pattern":"^[\\u200e\\u200f\\u202a-\\u202e\\u2066-\\u2069 ]*(\\+|00|٠٠|[0٠۰][7٧۷])[0-9٠-٩۰-۹\\u200e\\u200f\\u202a-\\u202e\\u2066-\\u2069 ()-]{7,22}$"}$json$::jsonb || jsonb_build_object('required', COALESCE(component->'validate'->'required', 'false'::jsonb))) || $json${"placeholder":"+962791234567","description":"اكتب رمز الدولة ثم الرقم بدون الصفر الأول. مثال: \u200e+962791234567\u200e","errors":{"pattern":"رقم الهاتف غير صحيح. مثال: \u200e+962791234567\u200e"}}$json$::jsonb
      ELSE component END
    ORDER BY position)
  FROM jsonb_array_elements("form"->'components') WITH ORDINALITY AS item(component, position)))
WHERE "builtInType" = 'STUDENT_REGISTRATION' AND "form"->'components' @> '[{"key": "studentPhone"}]';
