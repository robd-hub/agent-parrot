// /admin/deep-peeks: reads the chosen results files in the browser and sends them to the site in small parts.
(() => {
  const file = document.getElementById('dp-file');
  const status = document.getElementById('dp-status');
  if (!file || !status) return;
  const SIZE = Math.min(50, Number(file.dataset.max) || 50);
  file.addEventListener('change', async () => {
    let saved = 0;
    let skipped = 0;
    file.disabled = true;
    try {
      for (const f of file.files) {
        const list = JSON.parse(await f.text());
        if (!Array.isArray(list)) throw new Error(`${f.name} is not a Deep Peek results file.`);
        for (let i = 0; i < list.length; i += SIZE) {
          status.textContent = `Loading ${f.name}: ${i} of ${list.length}`;
          const res = await fetch('/admin/deep-peeks', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ servers: list.slice(i, i + SIZE) }) });
          if (!res.ok) throw new Error(`The site answered ${res.status}.`);
          const out = await res.json();
          saved += out.saved;
          skipped += out.skipped;
        }
      }
      status.textContent = `Done. ${saved} servers loaded${skipped ? `, ${skipped} skipped` : ''}.`;
    } catch (err) {
      status.textContent = `Stopped after ${saved} servers. ${err.message}`;
    }
    file.disabled = false;
    file.value = '';
  });
})();
