import { defineKit } from '../../sdk/src/kit.js';
import { contactsPermissions } from '../../modules/contacts/src/contract.js';
import { tasksPermissions } from '../../modules/tasks/src/contract.js';

// C06-S07: a neutral starting point, with no sample data or presets.
export const starterKit = defineKit({
  id: 'starter',
  version: '1.0.0',
  modules: { contacts: '^1.0.0', tasks: '^4.0.0' },
  roles: {
    staff: [
      contactsPermissions.view,
      contactsPermissions.edit,
      tasksPermissions.view,
      tasksPermissions.edit,
    ],
  },
});
