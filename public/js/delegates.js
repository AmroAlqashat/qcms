(() => {
  const targetsOf = (group) => [
    ...group.querySelectorAll('input[name="targets"]'),
  ];
  function syncSelectAll(group) {
    const all = group.querySelector('[data-select-all]');
    if (!all) return;
    const targets = targetsOf(group);
    const checked = targets.filter((input) => input.checked).length;
    all.checked = checked === targets.length;
    all.indeterminate = checked > 0 && checked < targets.length;
  }
  function initialize() {
    document.querySelectorAll('[data-delegate-action]').forEach(syncSelectAll);
  }
  document.addEventListener('change', (event) => {
    const group = event.target.closest('[data-delegate-action]');
    if (!group) return;
    if (event.target.matches('[data-select-all]'))
      targetsOf(group).forEach((input) => {
        input.checked = event.target.checked;
      });
    syncSelectAll(group);
  });
  // The list behind the dialog doesn't have the new delegate yet. The close
  // button removes the dialog before its close event, so both are needed.
  function refreshList(dialog) {
    if (dialog?.querySelector?.('[data-delegate-created]'))
      window.location.assign('/delegates');
  }
  document.addEventListener('click', (event) => {
    const button = event.target.closest('[data-dialog-close]');
    if (button) refreshList(button.closest('dialog'));
  });
  document.addEventListener('close', (event) => refreshList(event.target), true);
  document.addEventListener('DOMContentLoaded', initialize);
  document.addEventListener('htmx:afterSwap', initialize);
})();
