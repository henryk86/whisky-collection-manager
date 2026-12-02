import {labels, node, panels} from './panels.js';

/**
 * Creates the non-modal toolbar outside the application's reconciled #app.
 * The snapshot reader is independent of panel renderers and can be replaced
 * by deterministic fixture data in visual regression tests.
 * @param {() => !Object} readSnapshot Reads the current sanitized metrics.
 * @param {{interval?: number, onOpen?: (id: string) => void}=} options Refresh cadence and optional environment sampling callback.
 * @return {{refresh: () => void, destroy: () => void}} Toolbar lifecycle controls.
 */
export function mountToolbar(readSnapshot, {interval = 750, onOpen} = {}) {
  const root = node('aside', undefined, 'wcm-debug');
  root.id = 'wcm-debug';
  const bar = node('div', undefined, 'wcm-debug-bar');
  const brand = node('span', 'WCM Debug', 'wcm-debug-brand');
  const tabs = node('div', undefined, 'wcm-debug-tabs');
  const minimize = /** @type {HTMLButtonElement} */ (node('button', '−', 'wcm-debug-minimize'));
  minimize.type = 'button';
  const detail = node('section', undefined, 'wcm-debug-detail');
  detail.id = 'wcm-debug-detail';
  detail.hidden = true;
  const heading = node('div', undefined, 'wcm-debug-heading');
  const title = node('h2');
  title.id = 'wcm-debug-detail-title';
  detail.setAttribute('aria-labelledby', title.id);
  const close = /** @type {HTMLButtonElement} */ (node('button', '×', 'wcm-debug-close'));
  close.type = 'button';
  heading.append(title, close);
  const content = node('div', undefined, 'wcm-debug-content');
  detail.append(heading, content);
  bar.append(brand, tabs, minimize);
  root.append(detail, bar);
  document.body.append(root);
  let active = '';
  let minimized = false;
  let lastDetail = '';
  const buttons = new Map();
  for (const panel of panels) {
    const button = /** @type {HTMLButtonElement} */ (node('button'));
    button.type = 'button';
    button.dataset.debugPanel = panel.id;
    button.setAttribute('aria-controls', detail.id);
    button.setAttribute('aria-expanded', 'false');
    const label = node('span', undefined, 'wcm-debug-label');
    const summary = node('strong');
    button.append(label, summary);
    tabs.append(button);
    buttons.set(panel.id, {button, label, summary});
    button.addEventListener('click', () => {
      active = active === panel.id ? '' : panel.id;
      lastDetail = '';
      if (active) onOpen?.(active);
      refresh();
    });
  }

  /** Closes the expanded panel and returns keyboard focus to its opener. */
  function closePanel() {
    const opener = buttons.get(active)?.button;
    active = '';
    lastDetail = '';
    refresh();
    opener?.focus();
  }

  close.addEventListener('click', closePanel);
  root.addEventListener('keydown', event => {
    if (event.key === 'Escape' && active) {event.stopPropagation(); closePanel();}
  });
  minimize.addEventListener('click', () => {
    minimized = !minimized;
    active = '';
    lastDetail = '';
    refresh();
  });

  /** Refreshes labels and summaries while preserving the toolbar's controls and panel scroll position. */
  function refresh() {
    const data = readSnapshot();
    const l = labels(data.language);
    root.setAttribute('aria-label', l.title);
    root.dataset.minimized = String(minimized);
    minimize.textContent = minimized ? 'WCM Debug +' : '−';
    minimize.title = minimized ? l.expand : l.minimize;
    minimize.setAttribute('aria-label', minimize.title);
    minimize.setAttribute('aria-expanded', String(!minimized));
    close.title = l.close;
    close.setAttribute('aria-label', l.close);
    detail.hidden = minimized || !active;
    if (minimized) return;
    for (const panel of panels) {
      const {button, label, summary} = buttons.get(panel.id);
      label.textContent = l[panel.id];
      summary.textContent = panel.summary(data);
      button.setAttribute('aria-expanded', String(active === panel.id));
      button.dataset.alert = String(panel.id === 'api' && data.api.failed > 0 || panel.id === 'errors' && data.errorCount > 0);
    }
    if (!active) return;
    // Serialize only the already-redacted view model. Avoid needless DOM
    // replacement if nothing changed, particularly while reading a long list.
    const fingerprint = JSON.stringify([active, data]);
    if (fingerprint === lastDetail) return;
    lastDetail = fingerprint;
    title.textContent = l[active];
    const scrollTop = content.scrollTop;
    content.replaceChildren(...panels.find(panel => panel.id === active).render(data, l));
    content.scrollTop = scrollTop;
  }

  refresh();
  const timer = interval > 0 ? setInterval(() => {if (!minimized) refresh();}, interval) : null;
  return {refresh,
    /** Stops local rendering and removes the entire toolbar. */
    destroy() {if (timer !== null) clearInterval(timer); root.remove();},
  };
}
