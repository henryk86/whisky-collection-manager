import {composeMarkup} from './render-plan.js';
import {replaceContent, materialize} from './dom-renderer.js';
import {actionButton} from './buttons.js';
import {t} from '../i18n/index.js';
import {newBottlingIcon, inventoryScanIcon, themeSystemIcon, closeIcon, userIcon, keyIcon, logoutIcon}
  from './action-icons.js';
import {MAIN_PAGES} from '../navigation/pages.js';
import {reconcileChildren} from './dom-reconcile.js';
import {loadTemplates} from './templates.js';

const renderTemplate = await loadTemplates('components/shell.html');

/**
 * Creates the route-aware application shell and preserves the mounted modal during data refreshes.
 *
 * @param {!Object} options Optional configuration for the operation.
 * @return {(content: import("./render-plan.js").RenderContent) => void} Function that mounts or reconciles the active view.
 */
export function createShell({root, state, applyTheme, renderModal, mountContent = replaceContent}) {
  let displayedRoute = null;
  let displayedAuth = null;
  let displayedVersion = null;

  /**
   * Builds the shared drawer links for the committed route.
   * @return {import("./render-plan.js").RenderContent} Localized navigation links.
   */
  function navigationLinks() {
    return composeMarkup(MAIN_PAGES.map(item => renderTemplate('a', {
      url: item.url,
      action: item.action,
      homeAttributes: item.id === state.page || (item.id === 'home' && state.page === 'detail') ||
        (item.id === 'tastings-home' && ['tastings', 'tasting', 'external-tasting', 'tasting-flight'].includes(state.page)) ? {"aria-current": "page"} : {},
      navClass: item.navClass || '',
      viewBox: item.viewBox || '0 0 24 24',
      filled: item.filled ? 'currentColor' : 'none',
      stroke: item.filled ? 'none' : 'currentColor',
      icon: item.icon,
      label: item.label,
    })));
  }

  /**
   * Mounts a new route or reconciles the existing main content.
   *
   * @param {import("./render-plan.js").RenderContent} content Prepared view content.
   */
  function shell(content) {
    // Data updates must not tear down the header, page scroll container and
    // modal host. Rebuilding #app briefly sends long pages to the top,
    // especially after deleting a photo or attachment. A route change
    // replaces the page, not the shared controls of the same session.
    const route = [
      state.page,
      state.selected,
      state.tastingId,
      state.flightId,
      state.auth?.user?.id || 'guest',
    ].join('::');
    const main = root.querySelector?.(':scope > main');
    const sameShell = main && displayedAuth === state.auth && displayedVersion === state.version;
    if (sameShell && displayedRoute === route) {
      const scrollY = typeof window !== 'undefined' ? window.scrollY : null;
      const next = materialize(content, root.ownerDocument, main);
      // All routes share one reconciler. Interactive widgets mark their
      // subtree with data-reconcile="replace" to remount local handlers.
      reconcileChildren(main, next);
      // Guard against scroll anchoring changing the viewport when a
      // replaced section is shorter (e.g. one fewer photo tile).
      if (scrollY != null && Math.abs(window.scrollY - scrollY) > 1) {
        window.scrollTo({top: scrollY, left: 0, behavior: 'instant'});
      }
      applyTheme();
      if (state.modal) renderModal();
      return;
    }
    displayedRoute = route;
    const nav = root.querySelector?.('#site-drawer .site-nav');
    if (sameShell && nav) {
      // A user may reopen the drawer while a route is loading. Keep its
      // controls and focus alive, and update the active link in place.
      main.replaceChildren(materialize(content, root.ownerDocument, main));
      reconcileChildren(nav, materialize(navigationLinks(), root.ownerDocument, nav));
      applyTheme();
      if (state.modal) renderModal();
      return;
    }
    displayedAuth = state.auth;
    displayedVersion = state.version;
    mountContent(root, renderTemplate('back', {
      navigationLinks: navigationLinks(),
      accountActions: state.auth?.user ? renderTemplate('accountProfile', {
        username: state.auth.user.username,
        role: t(state.auth.user.role === 'admin' ? 'auth.administrator' : 'auth.standardUser'),
        userIcon,
        authOpenChangeButton: actionButton({
          label: t('auth.changeTitle'),
          action: 'auth-open-change',
          variant: 'text',
          icon: keyIcon,
          wrapLabel: true,
        }),
        authLogoutButton: actionButton({
          label: t('auth.signOut'),
          action: 'auth-logout',
          variant: 'text',
          icon: logoutIcon,
          wrapLabel: true,
        }),
      }) :
        actionButton({label: t('auth.signIn'), action: 'auth-open-login'}),
      content: content,
      footer: t('ui.shell.footer', {version: state.version ? `v${state.version}` : t('ui.status.unknownVersion'), }),
      toggleThemeButton: actionButton({size: 'default', action: 'toggle-theme', className: 'header-btn theme-toggle', title: t('ui.theme.toggle'), ariaLabel: t('ui.theme.toggle'), icon: themeSystemIcon, iconOnly: true}),
      scanButton: actionButton({action: 'scan', className: 'header-btn', title: t('collection.actions.scanInventory'), ariaLabel: t('collection.actions.scanInventory'), icon: inventoryScanIcon, label: t('collection.actions.scanInventory'), wrapLabel: true}),
      newButton: actionButton({action: 'new', variant: 'primary', title: t('collection.actions.newBottle'), ariaLabel: t('collection.actions.newBottle'), icon: newBottlingIcon, label: t('collection.actions.newBottle'), wrapLabel: true}),
      toggleMenuButton: actionButton({size: 'default', action: 'toggle-menu', className: 'header-btn menu-button', title: t('ui.navigation.menu'), ariaLabel: t('ui.navigation.openSideMenu'), trustedContent: renderTemplate('back-toggleMenuButton-content'), iconOnly: true, attributes: {'id': 'menu-button', 'aria-expanded': 'false', 'aria-controls': 'site-drawer'}}),
      closeMenuButton: actionButton({action: 'close-menu', ariaLabel: t('ui.navigation.closeMenu'), icon: closeIcon, iconOnly: true, size: 'small'}),
    }));
    applyTheme();
    if (state.modal) {
      renderModal();
    }
  }
  return shell;
}
