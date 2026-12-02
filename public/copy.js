// Copy buttons: <button data-copy="id-of-a-textarea">. Used on /admin/digest and the USDC address on /request/<id>.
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
