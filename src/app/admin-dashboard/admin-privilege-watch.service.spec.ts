import { adminPrivilegeSnapshotAllows } from './admin-privilege-watch.service';

describe('AdminPrivilegeWatchService / estado canônico', () => {
  const admin = { accountStatus: 'active', role: 'admin' };

  it('permite somente privilégio confirmado pelo servidor', () => {
    expect(adminPrivilegeSnapshotAllows(admin, false)).toBe(true);
    expect(adminPrivilegeSnapshotAllows(admin, true)).toBe(false);
  });

  it('nega projeção local pendente mesmo com snapshot não proveniente de cache', () => {
    expect(adminPrivilegeSnapshotAllows(admin, false, true)).toBe(false);
  });

  it('reconhece os mesmos papéis administrativos das Rules', () => {
    for (const field of ['roles', 'staffRoles']) {
      for (const role of ['admin', 'superadmin']) {
        expect(adminPrivilegeSnapshotAllows({ accountStatus: 'active', [field]: [role] }, false)).toBe(true);
      }
      expect(adminPrivilegeSnapshotAllows({ accountStatus: 'active', [field]: ['moderator'] }, false)).toBe(false);
    }
  });

  it('nega restrições independentes mesmo com privilégio administrativo', () => {
    for (const restriction of [{ deletionRequestedAt: 123 }, { ageReverificationRestrictedAt: 123 }]) {
      expect(adminPrivilegeSnapshotAllows({ ...admin, ...restriction }, false)).toBe(false);
    }
  });

  it('nega revogação, exclusão e suspensão', () => {
    expect(adminPrivilegeSnapshotAllows({ role: 'free', accountStatus: 'active' }, false)).toBe(false);
    expect(adminPrivilegeSnapshotAllows(null, false)).toBe(false);
    expect(adminPrivilegeSnapshotAllows({ ...admin, suspended: true }, false)).toBe(false);
    expect(adminPrivilegeSnapshotAllows({ ...admin, accountLocked: true }, false)).toBe(false);
    expect(adminPrivilegeSnapshotAllows({ ...admin, loginAllowed: false }, false)).toBe(false);
  });
});
