// Edit student page: Jordanians have a national ID, everyone else a passport.
(() => {
  const form = document.querySelector('[data-student-form]');
  const nationality = form?.querySelector('[data-nationality]');
  if (!nationality) return;

  function toggle(selector, visible) {
    const box = form.querySelector(selector);
    const input = box.querySelector('input');
    box.hidden = !visible;
    input.disabled = !visible;
    input.required = visible;
  }

  function update() {
    const isJordanian = nationality.value === 'jordan';
    toggle('[data-national-id]', isJordanian);
    toggle('[data-passport]', !isJordanian);
  }

  nationality.addEventListener('change', update);
  update();
})();
