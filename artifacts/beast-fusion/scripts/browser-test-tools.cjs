// Minimal CDP client for optional isolated browser checks; no application auth bypass.
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function browserTab(targetId, port = 9228) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/devtools/page/${targetId}`);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let seq = 0; const pending = new Map(); let paused;
  const listeners = new Set();
  const cmd = (method, params = {}) => new Promise((res, rej) => { const id = ++seq; pending.set(id, { res, rej }); ws.send(JSON.stringify({ id, method, params })); });
  ws.onmessage = ev => {
    const m = JSON.parse(ev.data);
    if (m.id) { const p = pending.get(m.id); if (p) { pending.delete(m.id); m.error ? p.rej(new Error(m.error.message)) : p.res(m.result); } }
    else if (m.method === 'Fetch.requestPaused') void paused?.(m.params);
    if (!m.id) for (const listener of listeners) listener(m);
  };
  const evaluate = async expression => { const r = await cmd('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description?.split('\n')[0] || r.exceptionDetails.text); return r.result.value; };
  const wait = async (expression, ms = 25000) => { const start = Date.now(); while (Date.now() - start < ms) { if (await evaluate(expression)) return; await sleep(250); } throw new Error(`Browser condition timed out: ${expression.slice(0, 110)}`); };
  const click = async selector => { await wait(`!!document.querySelector(${JSON.stringify(selector)})&&!document.querySelector(${JSON.stringify(selector)}).disabled`); await evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`); };
  const fill = (selector, value) => evaluate(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event('input',{bubbles:true}));})()`);
  await cmd('Page.enable'); await cmd('Runtime.enable');
  await cmd('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  return { cmd, evaluate, wait, click, fill, sleep,
    navigate: url => cmd('Page.navigate', { url: `http://127.0.0.1:80${url}` }),
    route: fn => { paused = fn; },
    onEvent: fn => { listeners.add(fn); return () => listeners.delete(fn); },
    close: () => ws.close(),
  };
}
module.exports = { browserTab, sleep };
