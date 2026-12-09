// Copy buttons: <button data-copy="id-of-a-textarea">. Used on /admin/digest, the USDC address on /request/<id>
// and the README/website code in the badge pickers (claim page, Peek badge).
document.addEventListener('click', async (e) => {
  const btn = e.target.closest('[data-copy]');
  if (!btn) return;
  const box = document.getElementById(btn.dataset.copy);
  if (!box) return;
  const label = btn.dataset.label ?? (btn.dataset.label = btn.textContent);
  try {
    await navigator.clipboard.writeText(box.value ?? box.textContent);
    btn.textContent = 'Copied!';
  } catch {
    if (box.select) box.select();
    btn.textContent = 'Press Ctrl+C (or ⌘C) to copy';
  }
  setTimeout(() => { btn.textContent = label; }, 2500);
});
