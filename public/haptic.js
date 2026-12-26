/* A tick under the finger for every button. Shared: build.py puts it into the app, the other pages load it.
   iOS Safari has no vibration API; the Taptic Engine only answers a real finger on a native switch or on its
   label (since iOS 26.5 a scripted click no longer counts). So each button carries an invisible label for one
   hidden native switch. The label, unlike a switch laid on top, leaves scrolling alone. A tap toggles the switch
   (that is the tick), and only then the button gets its click, so a button that redraws itself still ticks.
   Elsewhere (Android) a short vibration. Sliders, colour pickers and links in running text have none. */
(() => {
  const BTN = 'button,[data-haptic]', SKIP = '.sw2,claude-share button'; // the app's own switches have a native one over them; Claude's share button wants the untouched tap
  if (!('switch' in HTMLInputElement.prototype && navigator.maxTouchPoints > 0)) {
    if (navigator.vibrate) document.addEventListener('click', (e) => {
      const b = e.isTrusted && e.detail > 0 && e.target.closest && e.target.closest(BTN);
      if (b && !b.disabled) try { navigator.vibrate(10); } catch (er) { /* not allowed here */ }
    }, true);
    return;
  }
  const sw = document.createElement('input');
  sw.type = 'checkbox'; sw.id = 'hapticSwitch'; sw.tabIndex = -1; sw.setAttribute('switch', ''); sw.setAttribute('aria-hidden', 'true');
  sw.style.cssText = 'position:fixed;left:0;top:0;margin:0;opacity:0;pointer-events:none;z-index:-1';
  const st = document.createElement('style'); st.textContent = '.hap{position:absolute;inset:0;border-radius:inherit;cursor:inherit;-webkit-tap-highlight-color:transparent;-webkit-user-select:none;user-select:none}:disabled>.hap{display:none}';
  let due = null; // the button waiting for its click
  const fire = () => {
    const d = due; due = null; if (!d || !d.b.isConnected || d.b.disabled) return;
    d.b.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, composed: true, view: window, detail: d.detail, clientX: d.x, clientY: d.y }));
  };
  sw.addEventListener('click', (e) => { e.stopPropagation(); fire(); });
  const fit = (b) => {
    if (b.matches(SKIP) || (b.lastElementChild && b.lastElementChild.className === 'hap')) return;
    b.querySelectorAll('.hap').forEach(o => o.remove());
    const l = document.createElement('label'); l.className = 'hap'; l.htmlFor = sw.id; l.setAttribute('aria-hidden', 'true');
    l.addEventListener('click', (e) => {
      if (b.tagName === 'A' && (e.metaKey || e.ctrlKey)) return;
      e.stopPropagation();
      due = { b, detail: e.detail, x: e.clientX, y: e.clientY };
      setTimeout(fire, 0); // should the label ever fail to pass the tap on, the button still works
    });
    if (getComputedStyle(b).position === 'static') b.style.position = 'relative';
    b.append(l);
  };
  const scan = (n) => { if (n.nodeType !== 1) return; const own = n.closest(BTN); if (own) fit(own); n.querySelectorAll(BTN).forEach(fit); };
  const start = () => {
    document.head.append(st); document.body.append(sw); scan(document.body);
    new MutationObserver((L) => { for (const m of L) { scan(m.target.nodeType === 1 && m.target.matches(BTN) ? m.target : document.createTextNode('')); m.addedNodes.forEach(scan); } }).observe(document.body, { childList: true, subtree: true });
  };
  if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
})();
