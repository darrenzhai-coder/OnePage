(async () => {
  const now = () => performance.now();
  const raf2 = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  const waitFor = (fn, timeout = 3000) =>
    new Promise((resolve, reject) => {
      const t0 = now();
      const tick = () => {
        let ok = false;
        try {
          ok = !!fn();
        } catch (e) {
          ok = false;
        }
        if (ok) return resolve(Math.round(now() - t0));
        if (now() - t0 > timeout) return reject(new Error('timeout'));
        setTimeout(tick, 16);
      };
      tick();
    });

  const waitForEl = async (fn, timeout = 3000) => {
    const t0 = now();
    while (now() - t0 <= timeout) {
      let value = null;
      try {
        value = fn();
      } catch (e) {
        value = null;
      }
      if (value) return { value, ms: Math.round(now() - t0) };
      await new Promise((r) => setTimeout(r, 16));
    }
    throw new Error('timeout');
  };

  const out = {};

  // 关掉可能开着的搜索面板
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  await new Promise((r) => setTimeout(r, 250));

  // ---- #62 搜索：打开 → 输入 → 结果出现 ----
  const searchBtn = [...document.querySelectorAll('button')].find((b) => (b.textContent || '').includes('搜索'));
  if (!searchBtn) return JSON.stringify({ error: 'no-search-button' });
  const tSearch = now();
  searchBtn.click();
  const inputWait = await waitForEl(
    () => [...document.querySelectorAll('input')].find((i) => (i.placeholder || '').includes('搜索任务')),
    2000,
  );
  const input = inputWait.value;
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
  // 先清空，确保不是复用上一次的搜索结果
  setter.call(input, '');
  input.dispatchEvent(new Event('input', { bubbles: true }));
  await new Promise((r) => setTimeout(r, 120));
  const tInput = now();
  setter.call(input, '复习');
  input.dispatchEvent(new Event('input', { bubbles: true }));
  const sinceInput = await waitFor(() => document.body.innerText.includes('· 考试复习'), 4000);
  out.searchOpenToInputMs = Math.round(tInput - tSearch);
  out.searchInputToResultMs = sinceInput;
  out.searchTotalMs = Math.round(now() - tSearch);
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  await new Promise((r) => setTimeout(r, 250));

  // ---- #58 视图切换：日/周/月/学期 各 5 次，点击 → 双 rAF ----
  const labels = ['日', '周', '月', '学期'];
  out.switch = {};
  for (const label of labels) {
    const times = [];
    for (let i = 0; i < 5; i += 1) {
      const btns = [...document.querySelectorAll('button')].filter(
        (b) => (b.textContent || '').trim() === label && (b.offsetWidth || b.offsetHeight),
      );
      const btn = btns[btns.length - 1];
      if (!btn) {
        times.push(null);
        continue;
      }
      const t0 = now();
      btn.click();
      await raf2();
      times.push(Math.round(now() - t0));
    }
    out.switch[label] = times;
  }

  // 回到周视图
  const weekBtn = [...document.querySelectorAll('button')]
    .filter((b) => (b.textContent || '').trim() === '周' && (b.offsetWidth || b.offsetHeight))
    .pop();
  if (weekBtn) {
    weekBtn.click();
    await raf2();
  }

  return JSON.stringify(out);
})()