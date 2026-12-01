// Cost Check order form: reads the chosen questions file into the "paste them here" box, so the file is sent with
// the form (no upload service needed), and shows a rough count. The server reads the questions again and decides.
(() => {
  const file = document.getElementById('cc-file');
  const box = document.getElementById('cc-questions');
  const name = document.getElementById('cc-fileName');
  const count = document.getElementById('cc-count');
  if (!file || !box) return;
  const MAX = 200000;
  const guess = (text) => {
    const t = text.replace(/\r\n?/g, '\n').trim();
    if (!t) return 0;
    if (/^---$/m.test(t)) return t.split(/^---$/m).filter((p) => p.trim()).length;
    const lines = t.split('\n').filter((l) => l.trim());
    return /(^|,)\s*"?question"?\s*(,|$)/i.test(lines[0]) ? lines.length - 1 : lines.length;
  };
  const show = () => {
    const n = guess(box.value);
    count.textContent = n ? `About ${n} question${n === 1 ? '' : 's'}${n > 100 ? ': a Cost Check covers up to 100' : ''}.` : '';
  };
  file.addEventListener('change', () => {
    const f = file.files && file.files[0];
    if (!f) return;
    if (f.size > MAX) {
      count.textContent = 'That file is over 200 KB. Send your best 100 questions, or get in touch.';
      file.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      box.value = String(reader.result || '');
      if (name) name.value = f.name.replace(/[^\w. -]/g, '').slice(0, 120);
      show();
    };
    reader.readAsText(f);
  });
  box.addEventListener('input', () => {
    if (name && !box.value.trim()) name.value = '';
    show();
  });
  show();
})();
