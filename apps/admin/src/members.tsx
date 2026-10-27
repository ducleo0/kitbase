import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type SyntheticEvent,
} from 'react';
import {
  Button,
  Dialog,
  Input,
  Menu,
  WorkspaceIcon,
} from '../../../packages/ui/src/index.js';
import {
  memberListSchema,
  invitationAppliedSchema,
  inviteMemberResultSchema,
  resendInvitationResultSchema,
  emailSchema,
  type MemberList,
} from '../../../packages/platform/identity/invitation-schema.js';
import { request, RequestError } from './request.js';
import { vi } from './i18n/vi.js';
const t = (key: keyof typeof vi, values: Record<string, string> = {}) =>
  Object.entries(values).reduce<string>(
    (text, [name, value]) => text.replaceAll(`{${name}}`, value),
    vi[key],
  );
const date = (value: string) =>
  new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(new Date(value));
type Pending = MemberList['pending'][number];
type Member = MemberList['active'][number];
function emailParts(email: string) {
  const at = email.lastIndexOf('@');
  return (
    <>
      <span className="email-local">{email.slice(0, at)}</span>
      <span className="email-domain">{email.slice(at)}</span>
    </>
  );
}
export function MembersPage({
  workspaceId,
  workspaceName,
  canManage,
  onError,
  onRoleChanged,
}: {
  workspaceId: string;
  workspaceName: string;
  canManage: boolean;
  onError: (error: unknown) => void;
  onRoleChanged: () => Promise<void>;
}) {
  const [list, setList] = useState<MemberList>();
  const [loading, setLoading] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [form, setForm] = useState(false);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<'owner' | 'staff'>('staff');
  const [fieldError, setFieldError] = useState('');
  const [operationError, setOperationError] = useState('');
  const [busy, setBusy] = useState(false);
  const [menu, setMenu] = useState<Pending>();
  const [revoke, setRevoke] = useState<Pending>();
  const [memberMenu, setMemberMenu] = useState<Member>();
  const [editRole, setEditRole] = useState<Member>();
  const [remove, setRemove] = useState<Member>();
  const [notice, setNotice] = useState('');
  const [mailFailure, setMailFailure] = useState<{
    invitation: Pending;
    resend: boolean;
  }>();
  const alive = useRef(true);
  const controller = useRef<AbortController | null>(null);
  const operation = useRef<{ signature: string; key: string } | null>(null);
  const closeMenu = useCallback(() => {
    setMenu(undefined);
  }, []);
  const closeMemberMenu = useCallback(() => {
    setMemberMenu(undefined);
  }, []);
  function handle(error: unknown) {
    if (error instanceof RequestError && [401, 403, 404].includes(error.status))
      onError(error);
    else setOperationError(t('common.offline'));
  }
  async function load() {
    controller.current?.abort();
    const current = new AbortController();
    controller.current = current;
    setLoading(false);
    setLoadFailed(false);
    const delay = window.setTimeout(() => {
      if (alive.current) setLoading(true);
    }, 300);
    try {
      const result = memberListSchema.parse(
        await request(`/api/w/${workspaceId}/members`, {
          signal: current.signal,
        }),
      );
      if (alive.current && !current.signal.aborted) setList(result);
    } catch (error) {
      if (!alive.current || current.signal.aborted) return;
      setLoadFailed(true);
      if (
        error instanceof RequestError &&
        [401, 403, 404].includes(error.status)
      )
        onError(error);
    } finally {
      window.clearTimeout(delay);
      if (alive.current && !current.signal.aborted) setLoading(false);
    }
  }
  useEffect(() => {
    alive.current = true;
    void load();
    return () => {
      alive.current = false;
      controller.current?.abort();
    };
  }, [workspaceId]);
  async function run(name: string, input: object) {
    const signature = JSON.stringify({ name, input });
    if (operation.current?.signature !== signature)
      operation.current = { signature, key: crypto.randomUUID() };
    const result = invitationAppliedSchema.parse(
      await request(`/api/w/${workspaceId}/commands`, {
        method: 'POST',
        body: JSON.stringify({
          commands: [{ name: `identity.${name}`, input }],
          idempotencyKey: operation.current.key,
        }),
      }),
    );
    operation.current = null;
    return result;
  }
  async function send(event: SyntheticEvent) {
    event.preventDefault();
    if (busy) return;
    const normalized = email.trim().toLowerCase();
    if (!emailSchema.safeParse(normalized).success) {
      setFieldError(t('auth.login.error_invalid'));
      return;
    }
    setBusy(true);
    setFieldError('');
    setOperationError('');
    setNotice('');
    setMailFailure(undefined);
    try {
      const response = await run('invite_member', { email: normalized, role });
      if (!alive.current) return;
      const result = inviteMemberResultSchema.parse(response.outputs[0]);
      setForm(false);
      if (response.emailFailed)
        setMailFailure({
          invitation: {
            invitationId: result.invitationId,
            email: normalized,
            role,
            expiresAt: result.expiresAt,
          },
          resend: false,
        });
      else
        setNotice(
          t(
            result.reused
              ? result.roleChanged
                ? 'invite.form.resent_role_changed'
                : 'invite.form.resent_existing'
              : 'invite.sent',
            {
              email: normalized,
              role: t(`workspace.role.${role}`),
              date: date(result.expiresAt),
            },
          ),
        );
      await load();
    } catch (error) {
      if (!alive.current) return;
      if (
        error instanceof RequestError &&
        error.code === 'invite.form.error_member'
      ) {
        setFieldError(t('invite.form.error_member', { email: normalized }));
        operation.current = null;
      } else handle(error);
    } finally {
      if (alive.current) setBusy(false);
    }
  }
  async function change(invitation: Pending, action: 'resend' | 'revoke') {
    if (busy) return;
    if (action === 'resend') setMenu(undefined);
    setBusy(true);
    setOperationError('');
    setNotice('');
    try {
      const response = await run(`${action}_invitation`, {
        invitationId: invitation.invitationId,
      });
      if (!alive.current) return;
      setMenu(undefined);
      setRevoke(undefined);
      if (action === 'resend') {
        if (response.emailFailed) setMailFailure({ invitation, resend: true });
        else {
          setMailFailure(undefined);
          const result = resendInvitationResultSchema.parse(
            response.outputs[0],
          );
          setNotice(
            t('members.resent', {
              email: invitation.email,
              date: date(result.expiresAt),
            }),
          );
        }
      } else {
        setMailFailure(undefined);
        setNotice(t('members.revoked'));
      }
      await load();
    } catch (error) {
      if (alive.current) handle(error);
    } finally {
      if (alive.current) setBusy(false);
    }
  }
  async function changeMember(member: Member, role?: 'owner' | 'staff') {
    if (busy) return;
    setBusy(true);
    setOperationError('');
    setNotice('');
    try {
      await run(role ? 'change_member_role' : 'remove_member', {
        memberId: member.memberId,
        ...(role ? { role } : {}),
      });
      if (!alive.current) return;
      setEditRole(undefined);
      setRemove(undefined);
      setNotice(
        t(role ? 'members.role_changed' : 'members.removed', {
          name: member.email.split('@')[0] ?? member.email,
          ...(role ? { role: t(`workspace.role.${role}`) } : {}),
        }),
      );
      await load();
      if (member.isMe && role === 'staff') await onRoleChanged();
    } catch (error) {
      if (!alive.current) return;
      if (
        error instanceof RequestError &&
        error.code === 'members.error_last_owner'
      ) {
        setOperationError(t('members.error_last_owner'));
        await load();
      } else handle(error);
    } finally {
      if (alive.current) setBusy(false);
    }
  }
  const pending = list?.pending ?? [];
  const header = (
    <div className="members-head">
      <h1>{t('members.title')}</h1>
      {canManage && list && !loadFailed && (
        <Button
          tone="primary"
          disabled={busy}
          onClick={() => {
            setEmail('');
            setRole('staff');
            setFieldError('');
            setOperationError('');
            setForm(true);
          }}
        >
          <WorkspaceIcon kind="plus" />
          {t('members.invite')}
        </Button>
      )}
    </div>
  );
  return (
    <div className="members-page">
      {header}
      {loadFailed ? (
        <div className="member-list members-load-error" role="alert">
          <div>
            <p>{t('members.load_error')}</p>
            <p className="muted">{t('common.offline')}</p>
          </div>
          <Button
            onClick={() => {
              void load();
            }}
          >
            {t('common.retry')}
          </Button>
        </div>
      ) : loading && !list ? (
        <section aria-busy="true">
          <h2>{t('members.section_active')}</h2>
          <div className="member-list">
            {[0, 1, 2].map((i) => (
              <div className="member-row" key={i}>
                <span className="member-avatar skeleton" />
                <div className="member-who">
                  <span className="skeleton skeleton-line" />
                  <span className="skeleton skeleton-line short" />
                </div>
              </div>
            ))}
          </div>
          <span className="sr-only" role="status">
            {t('common.loading')}
          </span>
        </section>
      ) : list ? (
        <>
          {!canManage && (
            <p className="members-notice">{t('members.owner_only')}</p>
          )}
          <section>
            <h2>
              {t('members.section_active')} · {list.active.length}
            </h2>
            <div className="member-list">
              {list.active.map((member) => (
                <div className="member-row" key={member.memberId}>
                  <span className="member-avatar" aria-hidden="true">
                    {member.email.slice(0, 2).toLocaleUpperCase('vi-VN')}
                  </span>
                  <div className="member-who">
                    <span className="member-name">
                      {member.email.split('@')[0]}
                      {member.isMe && <small> · {t('members.you')}</small>}
                    </span>
                    <span className="member-email" title={member.email}>
                      {emailParts(member.email)}
                    </span>
                    <span className="member-role-mobile">
                      {t(`workspace.role.${member.role}`)}
                    </span>
                  </div>
                  <span className="member-role">
                    {t(`workspace.role.${member.role}`)}
                  </span>
                  {canManage && (
                    <Button
                      className="member-actions"
                      aria-haspopup="menu"
                      aria-label={t('members.actions_for', {
                        name: member.email.split('@')[0] ?? member.email,
                      })}
                      onClick={() => {
                        setOperationError('');
                        setMemberMenu(member);
                      }}
                    >
                      •••
                    </Button>
                  )}
                </div>
              ))}
            </div>
          </section>
          <section>
            <h2>
              {t('members.section_pending')} · {pending.length}
            </h2>
            <div className="member-list">
              {pending.length ? (
                pending.map((invitation) => (
                  <div className="member-row" key={invitation.invitationId}>
                    <span className="member-avatar" aria-hidden="true">
                      <svg
                        width="18"
                        height="18"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.7"
                      >
                        <rect x="3" y="5" width="18" height="14" rx="2" />
                        <path d="m3 6 9 7 9-7" />
                      </svg>
                    </span>
                    <div className="member-who">
                      <span
                        className="member-name member-email"
                        title={invitation.email}
                      >
                        {emailParts(invitation.email)}
                      </span>
                      <span className="member-detail">
                        {t(`workspace.role.${invitation.role}`)} ·{' '}
                        {t('members.pending_expires', {
                          date: date(invitation.expiresAt),
                        })}
                      </span>
                    </div>
                    {canManage && (
                      <Button
                        className="member-actions"
                        aria-haspopup="menu"
                        aria-label={t('members.actions_for_invite', {
                          email: invitation.email,
                        })}
                        disabled={busy}
                        onClick={() => {
                          setMenu(invitation);
                        }}
                      >
                        ···
                      </Button>
                    )}
                  </div>
                ))
              ) : (
                <p className="members-empty">{t('members.empty_pending')}</p>
              )}
            </div>
          </section>
        </>
      ) : null}
      {operationError && !form && !revoke && (
        <p role="alert" className="error">
          {operationError}
        </p>
      )}
      {notice && (
        <div className="toast" role="status">
          {notice}
        </div>
      )}
      {mailFailure && (
        <div className="toast members-mail-error" role="alert">
          <div>
            <p>
              {t(
                mailFailure.resend
                  ? 'members.resend_failed'
                  : 'invite.email_failed',
              )}
            </p>
            <p className="muted">{mailFailure.invitation.email}</p>
            <Button
              tone="ghost"
              disabled={busy}
              onClick={() => {
                void change(mailFailure.invitation, 'resend');
              }}
            >
              {t('members.resend')}
            </Button>
          </div>
          <Button
            tone="ghost"
            aria-label={t('common.close')}
            onClick={() => {
              setMailFailure(undefined);
            }}
          >
            ×
          </Button>
        </div>
      )}
      {form && (
        <Dialog
          title={t('invite.form.title')}
          onClose={() => {
            if (!busy) setForm(false);
          }}
        >
          <form
            className="stack invite-form"
            noValidate
            onSubmit={(event) => {
              void send(event);
            }}
          >
            <div className="field">
              <label htmlFor="invite-email">
                {t('invite.form.email_label')}
              </label>
              <Input
                id="invite-email"
                type="email"
                inputMode="email"
                autoComplete="off"
                autoFocus
                value={email}
                disabled={busy}
                aria-invalid={!!fieldError}
                aria-describedby="invite-error"
                onChange={(event) => {
                  setEmail(event.target.value);
                  setFieldError('');
                  operation.current = null;
                }}
              />
              <div id="invite-error" className="invite-field-error">
                {fieldError && (
                  <span role="alert" className="error">
                    {fieldError}
                  </span>
                )}
              </div>
            </div>
            <fieldset className="field invite-roles">
              <legend>{t('invite.form.role_label')}</legend>
              {(['staff', 'owner'] as const).map((value) => (
                <label className="invite-role" key={value}>
                  <input
                    type="radio"
                    name="invite-role"
                    value={value}
                    checked={role === value}
                    disabled={busy}
                    onChange={() => {
                      setRole(value);
                      operation.current = null;
                    }}
                  />
                  <span>
                    <b>{t(`workspace.role.${value}`)}</b>
                    <small>
                      {t(
                        value === 'owner'
                          ? 'workspace.role.owner_desc'
                          : 'workspace.role.staff_desc',
                      )}
                    </small>
                  </span>
                </label>
              ))}
            </fieldset>
            <p className="fine">{t('invite.form.note')}</p>
            {operationError && (
              <p role="alert" className="error">
                {operationError}
              </p>
            )}
            <div className="actions">
              <Button
                disabled={busy}
                onClick={() => {
                  setForm(false);
                }}
              >
                {t('common.later')}
              </Button>
              <Button
                type="submit"
                tone="primary"
                disabled={busy}
                aria-busy={busy}
              >
                {t(busy ? 'common.loading' : 'invite.form.submit')}
              </Button>
            </div>
          </form>
        </Dialog>
      )}
      {menu && (
        <Menu
          label={t('members.actions_for_invite', { email: menu.email })}
          onClose={closeMenu}
        >
          <Button
            role="menuitem"
            disabled={busy}
            onClick={() => {
              void change(menu, 'resend');
            }}
          >
            {t('members.resend')}
          </Button>
          <hr />
          <Button
            role="menuitem"
            tone="danger"
            onClick={() => {
              setRevoke(menu);
              setMenu(undefined);
            }}
          >
            {t('members.revoke')}
          </Button>
        </Menu>
      )}
      {memberMenu && (
        <Menu
          label={t('members.actions_for', {
            name: memberMenu.email.split('@')[0] ?? memberMenu.email,
          })}
          onClose={closeMemberMenu}
        >
          <b>{memberMenu.email.split('@')[0]}</b>
          <span>{t(`workspace.role.${memberMenu.role}`)}</span>
          <hr />
          <Button
            role="menuitem"
            aria-disabled={
              memberMenu.role === 'owner' && list?.activeOwnerCount === 1
            }
            aria-describedby={
              memberMenu.role === 'owner' && list?.activeOwnerCount === 1
                ? 'last-owner-note'
                : undefined
            }
            onClick={() => {
              if (memberMenu.role === 'owner' && list?.activeOwnerCount === 1)
                return;
              setEditRole(memberMenu);
              setMemberMenu(undefined);
            }}
          >
            {t('members.change_role')}
          </Button>
          <hr />
          <Button
            role="menuitem"
            tone="danger"
            aria-disabled={
              memberMenu.role === 'owner' && list?.activeOwnerCount === 1
            }
            aria-describedby={
              memberMenu.role === 'owner' && list?.activeOwnerCount === 1
                ? 'last-owner-note'
                : undefined
            }
            onClick={() => {
              if (memberMenu.role === 'owner' && list?.activeOwnerCount === 1)
                return;
              setRemove(memberMenu);
              setMemberMenu(undefined);
            }}
          >
            {t('members.remove')}
          </Button>
          {memberMenu.role === 'owner' && list?.activeOwnerCount === 1 && (
            <p id="last-owner-note" className="fine">
              {t('members.error_last_owner')}
            </p>
          )}
        </Menu>
      )}
      {editRole && (
        <Dialog
          title={t('members.change_role')}
          onClose={() => {
            if (!busy) setEditRole(undefined);
          }}
        >
          <p className="member-email">{emailParts(editRole.email)}</p>
          <fieldset
            className="field invite-roles"
            aria-label={t('members.change_role')}
          >
            {(['staff', 'owner'] as const).map((role) => (
              <label className="invite-role" key={role}>
                <input
                  type="radio"
                  name="member-role"
                  checked={editRole.role === role}
                  disabled={busy}
                  onChange={() => {
                    void changeMember(editRole, role);
                  }}
                />
                <span>
                  <b>{t(`workspace.role.${role}`)}</b>
                  <small>
                    {t(
                      role === 'owner'
                        ? 'workspace.role.owner_desc'
                        : 'workspace.role.staff_desc',
                    )}
                  </small>
                </span>
              </label>
            ))}
          </fieldset>
          {operationError && (
            <p role="alert" className="error">
              {operationError}
            </p>
          )}
          <div className="actions">
            <Button
              disabled={busy}
              onClick={() => {
                setEditRole(undefined);
              }}
            >
              {t('common.later')}
            </Button>
          </div>
        </Dialog>
      )}
      {remove && (
        <Dialog
          title={t('members.remove_confirm_title', {
            name: remove.email.split('@')[0] ?? remove.email,
            workspace: workspaceName,
          })}
          onClose={() => {
            if (!busy) setRemove(undefined);
          }}
        >
          <p>
            {t('members.remove_confirm_body', {
              name: remove.email.split('@')[0] ?? remove.email,
            })}
          </p>
          {operationError && (
            <p role="alert" className="error">
              {operationError}
            </p>
          )}
          <div className="actions">
            <Button
              disabled={busy}
              onClick={() => {
                setRemove(undefined);
              }}
            >
              {t('common.later')}
            </Button>
            <Button
              tone="danger"
              disabled={busy}
              aria-busy={busy}
              onClick={() => {
                void changeMember(remove);
              }}
            >
              {t('members.remove')}
            </Button>
          </div>
        </Dialog>
      )}
      {revoke && (
        <Dialog
          title={t('members.revoke_confirm_title', { email: revoke.email })}
          onClose={() => {
            if (!busy) setRevoke(undefined);
          }}
        >
          <p>{t('members.revoke_confirm_body')}</p>
          {operationError && (
            <p role="alert" className="error">
              {operationError}
            </p>
          )}
          <div className="actions">
            <Button
              disabled={busy}
              onClick={() => {
                setRevoke(undefined);
              }}
            >
              {t('common.later')}
            </Button>
            <Button
              tone="danger"
              disabled={busy}
              aria-busy={busy}
              onClick={() => {
                void change(revoke, 'revoke');
              }}
            >
              {t('members.revoke')}
            </Button>
          </div>
        </Dialog>
      )}
    </div>
  );
}
