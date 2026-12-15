#!/usr/bin/env node
// d1-cdp.mjs —— 通过 WebView2 远程调试协议操作 OnePage 首启向导
//
// 依赖 Node 22+ 的全局 fetch / WebSocket（本机 Node 24 已验证）。
// 只连接 127.0.0.1:9222，不联网、不改应用代码。
//
// 用法：
//   node scripts/d1-cdp.mjs text
//   node scripts/d1-cdp.mjs click "开始设置"
//   node scripts/d1-cdp.mjs eval "document.querySelectorAll('button').length"
//   node scripts/d1-cdp.mjs shot artifacts/phase6/d1/10-step1.png
//   node scripts/d1-cdp.mjs buttons

const PORT = process.env.CDP_PORT || 9222;

async function listPages() {
  const res = await fetch(`http://127.0.0.1:${PORT}/json`);
  if (!res.ok) throw new Error(`CDP /json 返回 ${res.status}`);
  return res.json();
}

function connect(wsUrl) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    let seq = 0;
    const pending = new Map();
    ws.addEventListener('open', () => {
      resolve({
        send(method, params = {}) {
          const id = ++seq;
          return new Promise((res, rej) => {
            pending.set(id, { res, rej });
            ws.send(JSON.stringify({ id, method, params }));
          });
        },
        close() { ws.close(); },
      });
    });
    ws.addEventListener('error', (e) => reject(new Error(`WebSocket 连接失败: ${e.message || e}`)));
    ws.addEventListener('message', (ev) => {
      let msg;
      try { msg = JSON.parse(ev.data); } catch { return; }
      if (msg.id && pending.has(msg.id)) {
        const { res, rej } = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) rej(new Error(JSON.stringify(msg.error)));
        else res(msg.result);
      }
    });
  });
}

const [cmd, ...rest] = process.argv.slice(2);
const pages = await listPages();
const page = pages.find((p) => p.type === 'page' && /tauri|onepage|index/i.test(p.url) ) || pages.find((p) => p.type === 'page');
if (!page) throw new Error('没有可用的 page 目标');
const cdp = await connect(page.webSocketDebuggerUrl);

async function evalJs(expression) {
  const r = await cdp.send('Runtime.evaluate', {
    expression,
    returnByValue: true,
    awaitPromise: true,
  });
  if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails));
  return r.result?.value;
}

try {
  if (cmd === 'text') {
    console.log(await evalJs('document.body.innerText'));
  } else if (cmd === 'buttons') {
    const list = await evalJs(`[...document.querySelectorAll('button, a[role=button], [role=button]')].map((e,i)=>({i, text:(e.textContent||'').trim(), disabled: !!e.disabled}))`);
    console.log(JSON.stringify(list, null, 2));
  } else if (cmd === 'click') {
    const text = rest.join(' ');
    const result = await evalJs(`(() => {
      const all = [...document.querySelectorAll('button, a, [role=button]')];
      const el = all.find(e => (e.textContent || '').trim().includes(${JSON.stringify(text)}));
      if (!el) return { ok: false, candidates: all.map(e => (e.textContent||'').trim()).filter(Boolean).slice(0,40) };
      el.click();
      return { ok: true, clicked: (el.textContent||'').trim() };
    })()`);
    console.log(JSON.stringify(result, null, 2));
  } else if (cmd === 'eval') {
    const value = await evalJs(rest.join(' '));
    console.log(typeof value === 'string' ? value : JSON.stringify(value, null, 2));
  } else if (cmd === 'shot') {
    const out = rest[0] || 'shot.png';
    const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' });
    const fs = await import('node:fs/promises');
    await fs.writeFile(out, Buffer.from(data, 'base64'));
    console.log(`SHOT=${out}`);
  } else if (cmd === 'type') {
    // 在焦点元素上输入文本
    const text = rest.join(' ');
    await evalJs(`(() => {
      const el = document.activeElement;
      if (!el) return false;
      el.value = ${JSON.stringify(text)};
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    })()`);
    console.log('TYPED');
  } else {
    console.log('commands: text | buttons | click <text> | eval <js> | shot <file> | type <text>');
    process.exitCode = 2;
  }
} finally {
  cdp.close();
}