'use client';
import { useSlot } from '../../elements';
import * as React from 'react';
import type { OrganizationDetails, OrganizationMemberWithUser } from '@authowl/core';
import { useAuthClient } from '../../hooks';
import { Bidi } from '../../i18n';
import { useOrganizationT } from './use-organization-t';
import { useSubmitAction } from '../use-submit-action';
import { organizationRoles } from './model';
import { organizationRoleLabel } from './role-label';
import { useOrganizationRoles } from './use-organization-roles';
import { FormError } from '../FormError';

export function MembersSection({
  organization,
  userId,
  canManage,
  onChanged,
}: {
  organization: OrganizationDetails;
  userId: string;
  canManage: boolean;
  onChanged: () => void | Promise<void>;
}) {
  const slot = useSlot();
  const fieldId = React.useId();
  const t = useOrganizationT();
  const api = useAuthClient().organization;
  const { pending, error, run } = useSubmitAction();
  const { roles } = useOrganizationRoles(organization.id);

  const updateRole = (member: OrganizationMemberWithUser, role: string) => {
    const current = organizationRoles(member.role)[0] ?? member.role;
    if (current === role) return;
    if (!window.confirm(t('organization.profile.members.roleConfirm', { name: member.user.name, role: organizationRoleLabel(role, t) }))) return;
    void run(
      () => api.updateMemberRole({ organizationId: organization.id, memberId: member.id, role }),
      { failure: t('organization.profile.members.roleError'), onSuccess: onChanged },
    );
  };

  const remove = (member: OrganizationMemberWithUser) => {
    if (!window.confirm(t('organization.profile.members.removeConfirm', { name: member.user.name }))) return;
    void run(
      () => api.removeMember({ organizationId: organization.id, memberIdOrEmail: member.id }),
      { failure: t('organization.profile.members.removeError'), onSuccess: onChanged },
    );
  };

  return (
    <section className={slot('ba-organization-section')}>
      <header className={slot('ba-organization-section-header')}>
        <h3 className={slot('ba-title')}>{t('organization.profile.members.title')}</h3>
        <p className={slot('ba-muted')}>{t('organization.profile.members.description')}</p>
      </header>
      <FormError>{error}</FormError>
      <ul className={slot('ba-organization-list')}>
        {organization.members.map((member) => {
          const primaryRole = organizationRoles(member.role)[0] ?? member.role;
          const isCurrent = member.userId === userId;
          return (
            <li key={member.id} className={slot('ba-organization-member')}>
              <span className={slot('ba-organization-avatar')} aria-hidden="true">{member.user.name.trim().charAt(0).toUpperCase() || '?'}</span>
              <span className={slot('ba-organization-member-copy')}>
                <strong>{member.user.name}{isCurrent ? ` ${t('organization.profile.members.you')}` : ''}</strong>
                <small><Bidi>{member.user.email}</Bidi></small>
              </span>
              {canManage && !isCurrent ? (
                <span className={slot('ba-organization-member-actions')}>
                  <label className={slot('ba-sr-only')} htmlFor={`${fieldId}-${member.id}-role`}>{t('organization.profile.members.role')}</label>
                  <select
                    id={`${fieldId}-${member.id}-role`}
                    className={slot('ba-input ba-organization-role')}
                    value={primaryRole}
                    disabled={pending}
                    onChange={(event) => updateRole(member, event.target.value)}
                  >
                    {(roles.includes(primaryRole) ? roles : [primaryRole, ...roles]).map((role) => (
                      <option key={role} value={role}>{organizationRoleLabel(role, t)}</option>
                    ))}
                  </select>
                  <button className={slot('ba-link-button ba-danger')} type="button" disabled={pending} onClick={() => remove(member)}>
                    {t('organization.profile.members.remove')}
                  </button>
                </span>
              ) : (
                <span className={slot('ba-organization-role-label')}><Bidi>{organizationRoleLabel(member.role, t)}</Bidi></span>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
