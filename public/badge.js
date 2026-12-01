// Badge pickers (claim page "Your badge", Peek result "Peeked by Polly"): pick a look and a colour, see the badge
// redraw, copy the code. Each .badge-tailor box says which image it is (data-path, data-key, data-value).
document.querySelectorAll('.badge-tailor').forEach((box) => {
  const { base, path, key, value, link, alt } = box.dataset;
  const el = (name) => box.querySelector(`[data-b="${name}"]`);
  const colour = el('accent');
  const DEFAULT = '#12b76a';
  let custom = false;
  const update = () => {
    const style = box.querySelector('input[type="radio"]:checked')?.value ?? 'dark';
    const q = new URLSearchParams({ [key]: value });
    if (style !== 'flat') q.set('style', style);
    if (custom && colour.value.toLowerCase() !== DEFAULT) q.set('accent', colour.value.slice(1).toLowerCase());
    const img = `${base}?${q}`;
    el('img').src = `${path}?${q}`;
    el('preview').className = `badge-preview badge-preview-${style}`;
    el('md').value = `[![${alt}](${img})](${link})`;
    el('html').value = `<a href="${link}"><img src="${img}" alt="${alt}"></a>`;
  };
  box.addEventListener('change', update);
  colour.addEventListener('input', () => { custom = true; update(); });
  el('reset').addEventListener('click', () => { colour.value = DEFAULT; custom = false; update(); });
});
