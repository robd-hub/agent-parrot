// /admin/findings: reads the chosen causes file in the browser and sends it to the site.
(() => {
  const file = document.getElementById('fc-file');
  const status = document.getElementById('fc-status');
  if (!file || !status) return;
  file.addEventListener('change', async () => {
    const [f] = file.files;
    if (!f) return;
    file.disabled = true;
    try {
      const { agents } = JSON.parse(await f.text());
      const res = await fetch('/admin/findings', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ agents }) });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(out.error || `The site answered ${res.status}.`);
      status.textContent = `Done. ${out.saved} ${out.saved === 1 ? 'agent' : 'agents'} loaded.${out.errors.length ? ` Left out: ${out.errors.join(' ')}` : ''} Reload the page to see the table.`;
    } catch (err) {
      status.textContent = `Not loaded. ${err.message}`;
    }
    file.disabled = false;
    file.value = '';
  });
})();
