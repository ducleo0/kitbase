import { describe, expect, it } from 'vitest';
import {
  defineModule,
  moduleIconNames,
  validateModuleManifest,
  type ModuleIconName,
} from '../../packages/sdk/src/index.js';
import { snapshotModule } from '../../packages/platform/registry/snapshot.js';

const base = defineModule({
  id: 'sample',
  version: '1.0.0',
  labelKey: 'sample.label',
  dependsOn: {},
  permissions: [],
  tables: {},
  commands: [],
  queries: [],
  events: [],
  migrations: './migrations',
});

describe('C05-S12 module icons', () => {
  it('exports exactly the KI8 frame and application names', () => {
    expect(moduleIconNames).toEqual([
      'house',
      'layout-grid',
      'package',
      'users',
      'contact-round',
      'list-checks',
      'history',
      'settings',
      'monitor-smartphone',
      'file-pen-line',
      'shopping-bag',
      'receipt',
      'warehouse',
    ]);
  });

  it.each(moduleIconNames)(
    'accepts the typed icon %s',
    (icon: ModuleIconName) => {
      const manifest = defineModule({ ...base, admin: { views: [], icon } });
      expect(validateModuleManifest(manifest).admin?.icon).toBe(icon);
    },
  );

  it.each(['arrow-left', 'House', '', ' house ', '<svg/>', null, 1])(
    'rejects icons outside KI8 with an admin.icon diagnostic: %s',
    (icon) => {
      expect(() =>
        validateModuleManifest({ ...base, admin: { views: [], icon } }),
      ).toThrow(/admin\.icon/);
    },
  );

  it('keeps manifests without an icon valid and preserves strict admin validation', () => {
    expect(validateModuleManifest(base).admin).toBeUndefined();
    expect(
      validateModuleManifest({ ...base, admin: { views: [] } }).admin,
    ).toEqual({
      views: [],
    });
    expect(() =>
      validateModuleManifest({ ...base, admin: { views: [], extra: true } }),
    ).toThrow();
  });

  it('preserves icons in snapshots and hashes with stable key order and optional normalization', () => {
    const without = snapshotModule({ ...base, admin: { views: [] } });
    const absent = snapshotModule({
      ...base,
      admin: { views: [], icon: undefined },
    });
    expect(absent).toEqual(without);

    const first = snapshotModule({
      ...base,
      admin: { views: [], icon: 'house' },
    });
    const reordered = snapshotModule({
      ...base,
      admin: { icon: 'house', views: [] },
    });
    expect(first.manifest.admin).toEqual({ views: [], icon: 'house' });
    expect(reordered.manifestHash).toBe(first.manifestHash);
    expect(reordered.contractHash).toBe(first.contractHash);
    expect(first.contractHash).not.toBe(without.contractHash);
    const changed = snapshotModule({
      ...base,
      admin: { views: [], icon: 'settings' },
    });
    expect(changed.manifestHash).not.toBe(first.manifestHash);
    expect(changed.contractHash).not.toBe(first.contractHash);
  });
});
