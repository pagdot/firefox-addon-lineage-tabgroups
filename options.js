/* === Helpers ================================================== */
const $ = s => document.querySelector(s);
const $$ = s => document.querySelectorAll(s);

/* === Elements ================================================= */
const groupOpenersBtn = $('#groupOpenersBtn');

/* === Group existing tabs with their opener ================== */
groupOpenersBtn.addEventListener('click', async () => {
  groupOpenersBtn.disabled = true;
  const original = groupOpenersBtn.textContent;
  groupOpenersBtn.textContent = 'Grouping…';
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const res = await chrome.runtime.sendMessage({ type: 'groupWithOpeners', windowId: tab.windowId });
    groupOpenersBtn.textContent =
      res && res.grouped > 0 ? `Grouped ${res.grouped} ✓` : 'Nothing to group';
  } catch (e) {
    groupOpenersBtn.textContent = 'Failed';
  }
  setTimeout(() => {
    groupOpenersBtn.textContent = original;
    groupOpenersBtn.disabled = false;
  }, 1600);
});
