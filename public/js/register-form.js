// Public student registration page: the built-in form (fixed + extra fields)
// rendered by Form.io and sent as JSON to the same URL.
//
// On submit:
//   1. Form.io checks the fields (form.submit() rejects if invalid;
//      nosubmit = true stops it from sending anything itself)
//   2. POST { _csrf, formAnswers }
//   3. 201 -> success message; 422 / 409 -> message box
(() => {
  // The page has its own submit button, so Form.io's buttons are removed.
  function withoutButtons(components) {
    return (components ?? [])
      .filter((component) => component.type !== 'button')
      .map((component) => ({
        ...component,
        ...(component.components && { components: withoutButtons(component.components) }),
        ...(component.columns && {
          columns: component.columns.map((column) => ({
            ...column,
            components: withoutButtons(column.components),
          })),
        }),
      }));
  }

  async function init() {
    const page = document.querySelector('[data-register-page]');
    const root = document.querySelector('[data-register-form]');
    const schemaElement = document.querySelector('[data-form-schema]');
    if (!page || !root || !schemaElement || !window.Formio) return;

    const errorBox = page.querySelector('[data-register-error-box]');
    const errorMessage = page.querySelector('[data-register-error-message]');
    const submitButton = page.querySelector('[data-register-submit]');
    const submitLabel = page.querySelector('[data-register-submit-label]');
    const success = document.querySelector('[data-register-success]');

    let form;
    try {
      const schema = JSON.parse(schemaElement.textContent);
      schema.components = withoutButtons(schema.components);
      root.replaceChildren();
      form = await Formio.createForm(root, schema, {
        ...window.qcmsFormioI18n(),
        noAlerts: true,
      });
      form.nosubmit = true;
    } catch {
      const message = document.createElement('p');
      message.className = 'text-sm text-red-700';
      message.setAttribute('role', 'alert');
      message.textContent = 'تعذر تحميل النموذج. حدّث الصفحة وحاول مرة أخرى.';
      root.replaceChildren(message);
      root.removeAttribute('aria-busy');
      submitButton.disabled = true;
      return;
    }
    root.removeAttribute('aria-busy');

    function showError(message) {
      errorMessage.textContent = message;
      errorBox.hidden = false;
      errorBox.focus();
    }

    function setBusy(busy) {
      submitButton.disabled = busy;
      submitLabel.textContent = busy ? 'جارٍ الإرسال…' : 'إرسال الطلب';
    }

    const lookupBox = page.querySelector('[data-register-lookup-box]');
    const lookupButton = page.querySelector('[data-register-lookup]');
    const lookupLabel = page.querySelector('[data-register-lookup-label]');
    const lookupMessage = page.querySelector('[data-register-lookup-message]');
    form.getComponent('studentIdentity').element.after(lookupBox);

    const lookupColors = {
      success: 'text-[#1f7a4d]',
      info: 'text-[#92600c]',
      error: 'text-red-700',
    };
    function showLookupMessage(type, message) {
      lookupMessage.classList.remove(...Object.values(lookupColors));
      lookupMessage.classList.add(lookupColors[type]);
      lookupMessage.textContent = message;
      lookupMessage.hidden = false;
    }

    // What the last lookup filled in; cleared before another student's data.
    let filled = {};
    function fill(answers) {
      const cleared = Object.fromEntries(Object.keys(filled).map((key) => [key, '']));
      form.submission = { data: { ...form.submission.data, ...cleared, ...answers } };
      filled = answers;
    }

    lookupButton.addEventListener('click', async () => {
      errorBox.hidden = true;
      lookupMessage.hidden = true;
      const { nationality, nationalId, passportNumber, dateOfBirth } = form.submission.data;
      lookupButton.disabled = true;
      lookupLabel.textContent = 'جارٍ البحث…';
      try {
        const response = await fetch(page.dataset.action + '/lookup', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({
            _csrf: page.dataset.csrf,
            nationality,
            nationalId,
            passportNumber,
            dateOfBirth: (dateOfBirth ?? '').slice(0, 10),
          }),
        });
        const body = await response.json().catch(() => ({}));

        if (response.ok) {
          fill(body);
          showLookupMessage('success', 'وجدنا بيانات الطالب وعبّأناها. راجعها وعدّل ما تغيّر.');
        } else if (response.status === 404) {
          fill({});
          showLookupMessage(
            'info',
            'لم نجد طالبًا بهذا الرقم وتاريخ الميلاد. إن كان طالبًا جديدًا فأكمل تعبئة النموذج، وإلا فتأكد من الرقم والتاريخ.',
          );
        } else {
          const [error] = Object.values(body.errors ?? {});
          showLookupMessage('error', error ?? body.message ?? 'تعذر جلب البيانات. حاول مرة أخرى.');
        }
      } catch {
        showLookupMessage('error', 'تعذر الاتصال بالخادم. تحقق من اتصالك ثم حاول مرة أخرى.');
      }
      lookupButton.disabled = false;
      lookupLabel.textContent = 'تعبئة بيانات الطالب';
    });

    page.addEventListener('submit', async (event) => {
      event.preventDefault();
      errorBox.hidden = true;
      setBusy(true);

      let submission;
      try {
        submission = await form.submit();
      } catch {
        setBusy(false);
        root.querySelector('.has-error input, .has-error select, .has-error textarea')?.focus();
        return;
      }

      try {
        const response = await fetch(page.dataset.action, {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({ _csrf: page.dataset.csrf, formAnswers: submission.data }),
        });
        const body = await response.json().catch(() => ({}));

        if (response.ok) {
          page.hidden = true;
          success.hidden = false;
          success.focus();
          return;
        }

        showError(body.errors?.formAnswers ?? body.message ?? 'تعذر إرسال الطلب. حاول مرة أخرى.');
      } catch {
        showError('تعذر الاتصال بالخادم. تحقق من اتصالك ثم حاول مرة أخرى.');
      }
      setBusy(false);
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
