import { organizationCatalogs } from '@authowl/core/i18n/organization';
import { useTWith } from '../../i18n';

/** `useT` with the texts of the organization screens, which load with them. */
export const useOrganizationT = () => useTWith(organizationCatalogs);
