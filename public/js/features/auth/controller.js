import {arrowRightIcon, closeIcon, deleteIcon, keyIcon, lockIcon, plusIcon, successIcon, unlockIcon, userIcon} from '../../ui/action-icons.js';
import {composeMarkup} from '../../ui/render-plan.js';
import {replaceContent} from '../../ui/dom-renderer.js';
import {actionButton} from '../../ui/buttons.js';
import {request} from '../../api.js';
import {t} from '../../i18n/index.js';
import {toast} from '../../ui/notifications.js';
import {passwordVisibilityToggle, togglePasswordVisibility} from '../../ui/password-visibility.js';
import {loadTemplates} from '../../ui/templates.js';

const renderTemplate = await loadTemplates('auth/controller.html');


/**
 * Authentication pages intentionally replace, rather than cover, the
 * collection UI.
 *
 * @param {!Object} options Optional configuration for the operation.
 * @return {!Object} Authentication lifecycle, user-management rendering and action handlers.
 */
export function createAuthController({root, state, render, refresh, applyTheme,
  showModal, closeModal, resetResources, suspendView = () => {}, resumeView = () => {},
  onSetupResume = async () => {}}) {
  let mode = 'login';
  let pendingDelete = null;
  let pendingRequired = null;
  let pendingUsers = null;
  let setupFlow = false;
  let setupDismissPending = false;

  /**
   * Resolves an authentication translation key.
   *
   * @param {*} key Key used to select or group values.
   * @return {*} Localized text from the authentication catalog.
   */
  const tr = key => t(`auth.${key}`);

  /**
   * Prepares labeled authentication input, including a visibility toggle for passwords.
   *
   * @param {*} id Identifier of the affected record.
   * @param {*} label Label shown to the user.
   * @param {!Object=} options Options controlling the operation.
   * @return {!import('../../ui/render-plan.js').RenderPlan} Labeled authentication input, including a visibility toggle for passwords.
   */
  const field = (
    id,
    label,
    {type = 'password', name = id, autocomplete = 'off', minLength = null, value = ''} = {}
  ) => {
    const isPassword = type === 'password';
    return renderTemplate('formField', {
      isPassword: isPassword ? ' auth-password-field' : '',
      id: id,
      label: label,
      authPasswordInput: isPassword
        ? renderTemplate('authPasswordInput', {
          id: id,
          name: name,
          autocomplete: autocomplete,
          minlengthAttributes: minLength ? {"minlength": minLength} : {},
          valueAttributes: value ? {"value": value} : {},
          passwordToggle: passwordVisibilityToggle(id),
        })
        : renderTemplate('fieldInput', {
          id: id,
          name: name,
          type: type,
          autocomplete: autocomplete,
          minlengthAttributes: minLength ? {"minlength": minLength} : {},
          valueAttributes: value ? {"value": value} : {},
        }),
    });
  };

  /**
   * Prepares application branding for the authentication screen.
   * @return {!import('../../ui/render-plan.js').RenderPlan} Application branding for the authentication screen.
   */
  const brand = () => renderTemplate('authBrand');

  /**
   * Prepares authentication page containing the supplied form and title.
   *
   * @param {*} title Title displayed or stored by this operation.
   * @param {*} body Body content to validate or process.
   * @return {!import('../../ui/render-plan.js').RenderPlan} Authentication page containing the supplied form and title.
   */
  const panel = (title, body) =>
    renderTemplate('authPage', {
      brand: brand(),
      title: title,
      body: body,
    });

  /**
   * Prepares initially hidden authentication error region.
   * @return {!import('../../ui/render-plan.js').RenderPlan} Initially hidden authentication error region.
   */
  const errorText = () => renderTemplate('authError');

  /**
   * Prepares authentication error message with its status icon.
   *
   * @param {*} text Text to process.
   * @return {!import('../../ui/render-plan.js').RenderPlan} Authentication error message with its status icon.
   */
  const errorMarkup = text => renderTemplate('authErrorIcon', {text: text, });

  /**
   * Renders the controller state.
   */
  function show() {
    suspendView();
    if (state.modal) closeModal(true);
    const mandatory = !!state.auth?.user?.mustChangePassword;
    if (mandatory) mode = 'change';
    if (mode === 'setup') {
      replaceContent(root, panel(tr('setupNoticeTitle'), renderTemplate('authSetupNotice', {
        activate: actionButton({icon: lockIcon, label: tr('setupNoticeActivate'), action: 'auth-setup-activate', variant: 'primary'}),
        errorText: errorText(),
        skip: actionButton({icon: arrowRightIcon, label: tr('setupNoticeContinue'), action: 'auth-setup-continue'}),
      })));
      applyTheme();
      root.querySelector('[data-act="auth-setup-activate"]')?.focus();
      return;
    }
    if (mode === 'setup-activate') {
      replaceContent(root, panel(tr('setupNoticeTitle'), renderTemplate('authLoginForm', {
        field: '',
        passwordField: field('password', tr('setupNoticePassword'), {autocomplete: 'current-password'}),
        errorText: errorText(),
        content: actionButton({icon: closeIcon, label: tr('cancel'), action: 'auth-setup-back', className: 'auth-secondary-action'}),
        actionButton: actionButton({icon: lockIcon, variant: 'primary', type: 'submit', className: 'auth-submit', label: tr('setupNoticeActivate')}),
      })));
      applyTheme();
      root.querySelector('#password')?.focus();
      return;
    }
    if (mode === 'change') {
      const canCancel = !mandatory;
      replaceContent(
        root,
        panel(
          tr(mandatory ? 'firstChangeTitle' : 'changeTitle'),
          renderTemplate('authChangeForm', {
            field: field('currentPassword', tr('currentPassword'), {autocomplete: 'current-password'}),
            newPasswordField: field('newPassword', tr('newPassword'), {autocomplete: 'new-password', minLength: 12}),
            confirmPasswordField: field('confirmPassword', tr('confirmPassword'), {autocomplete: 'new-password', minLength: 12}),
            passwordHint: tr('passwordHint'),
            errorText: errorText(),
            canCancel: canCancel ?
              actionButton({
                icon: closeIcon,
                label: tr('cancel'),
                action: 'auth-cancel',
                className: 'auth-secondary-action',
              }) : '',
            actionButton: actionButton({icon: successIcon, variant: 'primary', type: 'submit', className: 'auth-submit', label: tr('savePassword')}),
          })
        )
      );
    } else {
      replaceContent(root, panel(tr('loginTitle'),
        renderTemplate('authLoginForm', {
          field: field('username', tr('username'), {type: 'text', autocomplete: 'username'}),
          passwordField: field('password', tr('password'), {autocomplete: 'current-password'}),
          errorText: errorText(),
          content: !state.auth?.required ?
            actionButton({
              icon: closeIcon,
              label: tr('cancel'),
              action: 'auth-cancel',
              className: 'auth-secondary-action',
            }) : '',
          actionButton: actionButton({icon: arrowRightIcon, variant: 'primary', type: 'submit', className: 'auth-submit', label: tr('signIn')}),
        })));
    }
    applyTheme();
    root.querySelector(mandatory || mode === 'change' ? '#currentPassword' : '#username')?.focus();
  }

  /**
   * Updates the DOM elements managed by error.
   *
   * @param {*} form Login or password form containing the error output.
   * @param {*} reason Request failure carrying status and API error code, when available.
   */
  function error(form, reason) {
    const output = form.querySelector('.auth-error');
    if (!output) return;
    let message = tr('failed');
    if (form.id === 'auth-login-form') {
      if (reason?.status === 401 || reason?.code === 'api.errors.invalidCredentials') message = tr('invalidCredentials');
      else if (typeof reason?.message === 'string' && reason.message.trim()) message = reason.message;
    } else if (typeof reason?.message === 'string' && reason.message.trim()) message = reason.message;
    replaceContent(output, errorMarkup(message));
    output.hidden = false;
  }

  /**
   * Loads the session and opens login or password-change UI when access is blocked.
   * @return {!Promise<*>} True if collection initialization may proceed.
   */
  async function init() {
    state.auth = await request('/api/auth/session');
    if (state.auth.user?.mustChangePassword) {
      mode = 'change'; show(); return false;
    }
    if (state.auth.required && !state.auth.user) {
      mode = 'login'; show(); return false;
    }
    const setupId = state.auth.setupNoticeId;
    if (typeof setupId === 'string' && setupId) {
      mode = 'setup';
      setupFlow = true;
      show();
      return false;
    }
    resumeView();
    return true;
  }

  /**
   * Opens the authentication dialog in login mode.
   */
  function openLogin() {mode = 'login'; show();}

  /**
   * Opens the authentication dialog in password-change mode.
   */
  function openChange() {mode = 'change'; show();}

  /**
   * Clears cached resources and resumes the app only if the session allows access.
   * @return {!Promise<*>} Completion of the session-dependent resource refresh.
   */
  async function resume() {
    resetResources();
    if (state.auth?.required && !state.auth?.user) {
      mode = 'login'; show(); return;
    }
    if (state.auth?.user?.mustChangePassword) {mode = 'change'; show(); return;}
    resumeView();
    await refresh();
    if (setupFlow) {
      setupFlow = false;
      await onSetupResume();
    }
  }

  /**
   * Ends the server session, clears sensitive client state and resumes the appropriate view.
   * @return {!Promise<*>} Completion of logout and subsequent access handling.
   */
  async function logout() {
    state.auth = await request('/api/auth/logout', {method: 'POST'});
    state.authUsers = null;
    await resume();
  }

  /**
   * Asks for confirmation before changing whether authentication is required.
   *
   * @param {boolean} required Whether authentication should become mandatory.
   */
  function changeSetting(required) {
    pendingRequired = required;
    showModal(
      tr('loginRequired'),
      renderTemplate('changeSettingP', {
        required: required ? tr('enableConfirm') : tr('disableConfirm'),
        closeModalButton: actionButton({
          icon: closeIcon,
          label: tr('cancel'),
          action: 'close-modal',
        }),
        authConfirmRequiredButton: actionButton({
          icon: successIcon,
          label: tr('apply'),
          action: 'auth-confirm-required',
          variant: 'primary',
        }),
      })
    );
  }

  /**
   * Fetches user management data when the current session has administrator permission.
   * @return {!Promise<*>} Completion of the user-list refresh.
   */
  async function loadUsers() {
    const session = state.auth;
    if (!session?.canManageUsers) return;
    const task = request('/api/auth/users').then(result => {
      if (state.auth !== session || !session.canManageUsers || pendingUsers?.task !== task) return;
      state.authUsers = result.users;
      state.auth.required = result.required;
      const host = root.querySelector('#auth-users-content');
      if (host) replaceContent(host, usersSection());
      else if (state.page === 'settings') render();
    }).finally(() => {if (pendingUsers?.task === task) pendingUsers = null;});
    pendingUsers = {session, task};
    await task;
  }

  /**
   * Restores the selected user-management section after navigation or a session
   * reset, without retaining its private data across authentication boundaries.
   * @return {Promise<void>} Completion of the necessary list request.
   */
  async function ensureUsers() {
    if (state.page !== 'settings' || state.settingsSection !== 'users' || !state.auth?.canManageUsers || state.authUsers !== null) return;
    await (pendingUsers?.session === state.auth ? pendingUsers.task : loadUsers());
  }

  /**
   * Prepares user administration panel with account actions.
   * @return {import('../../ui/render-plan.js').RenderPlan|string} User administration panel with account actions (or scalar/empty text when no plan is needed).
   */
  function usersSection() {
    if (!state.auth?.canManageUsers) return '';
    const users = state.authUsers || [];
    return renderTemplate('panel', {
      loginRequired: tr('loginRequired'),
      loginSettingDescription: tr('loginSettingDescription'),
      required: state.auth.required ? tr('enabled') : tr('disabled'),
      authToggleRequiredButton: actionButton({
        icon: state.auth.required ? unlockIcon : lockIcon,
        label: state.auth.required ? tr('disable') : tr('enable'),
        action: 'auth-toggle-required',
      }),
      users: tr('users'),
      userList: composeMarkup(users.map(user => {
        const demotionBlocked = user.role === 'admin' && !users.some(other => other.id !== user.id && other.role === 'admin' && !other.mustChangePassword);
        return renderTemplate('authUserRow', {
          username: user.username,
          role: user.role === 'admin' ? tr('administrator') : tr('standardUser'),
          mustChangePassword: user.mustChangePassword ? ' · ' + tr('changePending') : '',
          authResetUser: renderTemplate('authResetUser', {
            actions: composeMarkup(
              actionButton({
                icon: userIcon,
                label: tr(user.role === 'admin' ? 'makeUser' : 'makeAdministrator'),
                action: 'auth-change-role', data: {id: user.id},
                disabled: demotionBlocked,
                title: demotionBlocked ? t('api.errors.lastActiveAdministrator') : '',
              }),
              user.id !== state.auth.user.id ? actionButton({
                icon: keyIcon,
                label: tr('resetPassword'), action: 'auth-reset-user', data: {id: user.id},
              }) : '',
              user.id !== state.auth.user.id && user.role === 'user' ? actionButton({
                icon: deleteIcon,
                label: tr('delete'), action: 'auth-delete-user', variant: 'destructive', data: {id: user.id},
              }) : ''
            ),
          }),
        });
      })),
      createUser: tr('createUser'),
      field: field('username', tr('username'), {type: 'text', autocomplete: 'off'}),
      temporaryPasswordField: field('password', tr('temporaryPassword'), {autocomplete: 'new-password', minLength: 12}),
      newUserHint: tr('newUserHint'),
      actionButton: actionButton({icon: plusIcon, variant: 'primary', type: 'submit', label: tr('createUser')}),
    });
  }

  /**
   * Dispatches authentication actions based on the clicked control's action name.
   *
   * @param {*} button Clicked authentication action control with a data-act attribute.
   */
  async function handleAction(button) {
    const act = button.dataset.act;
    if (act === 'auth-setup-activate') {
      if (setupDismissPending) return;
      mode = 'setup-activate';
      show();
    } else if (act === 'auth-setup-back') {
      if (root.querySelector('#auth-login-form button[type="submit"]:disabled')) return;
      mode = 'setup';
      show();
    } else if (act === 'auth-setup-continue') {
      if (setupDismissPending || mode !== 'setup') return;
      setupDismissPending = true;
      const form = root.querySelector('.auth-form');
      const buttons = form.querySelectorAll('button');
      for (const control of buttons) control.disabled = true;
      const output = /** @type {HTMLElement} */ (form.querySelector('.auth-error'));
      output.hidden = true;
      try {
        state.auth = await request('/api/auth/setup-dismiss', {
          method: 'POST', body: JSON.stringify({setupNoticeId: state.auth.setupNoticeId}),
        });
        if (state.auth.setupNoticeId) {show(); return;}
        mode = 'login';
        await resume();
      } catch (reason) {
        if (!form.isConnected) throw reason;
        error(form, reason);
      } finally {
        setupDismissPending = false;
        for (const control of buttons) control.disabled = false;
      }
    } else if (act === 'auth-open-login') openLogin();
    else if (act === 'auth-logout') await logout();
    else if (act === 'auth-open-change') openChange();
    else if (act === 'auth-cancel') await resume();
    else if (act === 'auth-toggle-required') changeSetting(!state.auth.required);
    else if (act === 'auth-toggle-password') {
      togglePasswordVisibility(button);
    } else if (act === 'auth-confirm-required') {
      if (typeof pendingRequired !== 'boolean') return;
      const value = pendingRequired; pendingRequired = null;
      const result = await request('/api/auth/config', {method: 'PATCH', body: JSON.stringify({required: value})});
      state.auth.required = result.required;
      closeModal();
      await loadUsers();
    } else if (act === 'auth-change-role') {
      if (!state.auth?.canManageUsers) return;
      const user = state.authUsers?.find(u => u.id === button.dataset.id);
      if (!user) return;
      const role = user.role === 'admin' ? 'user' : 'admin';
      showModal(tr('changeRole'), renderTemplate('authRoleForm', {
        id: user.id,
        role,
        message: t(role === 'admin' ? 'auth.promoteConfirm' : 'auth.demoteConfirm', {username: user.username}),
        sessionHint: tr(user.id === state.auth.user.id ? 'selfRoleSessionHint' : 'roleSessionHint'),
        closeModalButton: actionButton({icon: closeIcon, label: tr('cancel'), action: 'close-modal'}),
        confirmButton: actionButton({icon: userIcon, label: tr(role === 'admin' ? 'makeAdministrator' : 'makeUser'), type: 'submit', variant: 'primary'}),
      }));
    } else if (act === 'auth-reset-user') {
      const user = state.authUsers?.find(u => u.id === button.dataset.id);
      if (!user) return;
      showModal(tr('resetPassword'), renderTemplate('handleActionP', {
        username: user.username,
        id: user.id,
        field: field('auth-reset-password', tr('temporaryPassword'), {name: 'password', autocomplete: 'new-password', minLength: 12}),
        newUserHint: tr('resetPasswordHint'),
        closeModalButton: actionButton({
          icon: closeIcon,
          label: tr('cancel'),
          action: 'close-modal',
        }),
        actionButton: actionButton({icon: successIcon, variant: 'primary', type: 'submit', label: tr('apply')}),
      }));
    } else if (act === 'auth-delete-user') {
      const user = state.authUsers?.find(u => u.id === button.dataset.id);
      if (!user) return;
      pendingDelete = user.id;
      showModal(
        tr('deleteUser'),
        renderTemplate('handleActionP2', {
          deleteConfirm: tr('deleteConfirm'),
          username: user.username,
          closeModalButton: actionButton({
            icon: closeIcon,
            label: tr('cancel'),
            action: 'close-modal',
          }),
          authConfirmDeleteButton: actionButton({
            icon: deleteIcon,
            label: tr('delete'),
            action: 'auth-confirm-delete',
            variant: 'destructive',
          }),
        })
      );
    } else if (act === 'auth-confirm-delete') {
      if (!pendingDelete) return;
      const id = pendingDelete; pendingDelete = null;
      await request(`/api/auth/users/${encodeURIComponent(id)}`, {method: 'DELETE'});
      closeModal(); await loadUsers();
    }
  }

  /**
   * Intercepts authentication forms and submits the corresponding login or user-management operation.
   *
   * @param {!Event} event Submission from an authentication form.
   * @return {boolean} Whether the authentication controller handled the submission.
   */
  function handleSubmit(event) {
    const form = /** @type {HTMLFormElement & {elements: {username?: HTMLInputElement, password?: HTMLInputElement, currentPassword?: HTMLInputElement, newPassword?: HTMLInputElement, confirmPassword?: HTMLInputElement}}} */ (event.target);
    if (![
      'auth-login-form',
      'auth-change-form',
      'auth-create-form',
      'auth-reset-form',
      'auth-role-form',
    ].includes(form.id)) return false;
    event.preventDefault();
    const submit = /** @type {HTMLButtonElement} */ (form.querySelector('button[type="submit"]'));
    if (submit?.disabled) return true;
    if (submit) submit.disabled = true;
    const output = /** @type {HTMLElement} */ (form.querySelector('.auth-error'));
    if (output) {output.hidden = true; output.textContent = '';}
    (async () => {
      if (form.id === 'auth-login-form') {
        const activation = mode === 'setup-activate';
        state.auth = await request(
          '/api/auth/login',
          {
            method: 'POST',
            body: JSON.stringify({
              username: activation ? 'admin' : form.elements.username.value,
              password: form.elements.password.value,
              ...(activation ? {setupNoticeId: state.auth.setupNoticeId} : {}),
            }),
          }
        );
        form.elements.password.value = '';
        await resume();
      } else if (form.id === 'auth-change-form') {
        if (form.elements.newPassword.value !== form.elements.confirmPassword.value) throw Error(tr('passwordMismatch'));
        state.auth = await request(
          '/api/auth/password',
          {
            method: 'POST',
            body: JSON.stringify({
              currentPassword: form.elements.currentPassword.value,
              newPassword: form.elements.newPassword.value,
            }),
          }
        );
        await resume();
        toast(tr('passwordSaved'));
      } else if (form.id === 'auth-create-form') {
        await request(
          '/api/auth/users',
          {
            method: 'POST',
            body: JSON.stringify({
              username: form.elements.username.value,
              password: form.elements.password.value,
            }),
          }
        );
        await loadUsers(); toast(tr('userCreated'));
      } else if (form.id === 'auth-role-form') {
        const id = form.dataset.userId;
        await request(`/api/auth/users/${encodeURIComponent(id)}/role`, {
          method: 'PATCH', body: JSON.stringify({role: form.dataset.role}),
        });
        closeModal();
        if (id === state.auth.user?.id) {
          state.auth = {...state.auth, user: null, canManageUsers: false};
          state.authUsers = null;
          await resume();
        } else await loadUsers();
        toast(tr('roleChanged'));
      } else if (form.id === 'auth-reset-form') {
        await request(
          `/api/auth/users/${encodeURIComponent(form.dataset.userId)}/reset-password`,
          {
            method: 'POST',
            body: JSON.stringify({password: form.elements.password.value}),
          }
        );
        closeModal(); await loadUsers(); toast(tr('passwordReset'));
      }
    })().catch(reason => {
      if (form.id === 'auth-login-form' || form.id === 'auth-change-form') error(form, reason);
      else toast(reason.message, true);
    }).finally(() => {if (submit.isConnected) submit.disabled = false;});
    return true;
  }
  return {
    init,
    openLogin,
    openChange,
    resume,
    logout,
    loadUsers,
    ensureUsers,
    usersSection,
    handleAction,
    handleSubmit,
  };
}
