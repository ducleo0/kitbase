import { fileURLToPath } from 'node:url';
import { migrate } from '@kitbase/platform';
import { retailKit } from '@kitbase/kit-retail';

const owner = process.env.DATABASE_URL_OWNER;
if (!owner) throw new Error('Thiếu DATABASE_URL_OWNER');
const platformDir = fileURLToPath(new URL('../../../../packages/platform/migrations', import.meta.url));
await migrate(owner, [{ id: 'platform', dir: platformDir }, ...retailKit.modules.map((m) => ({ id: m.id, dir: m.migrationsDir }))]);
console.log('Migration xong');
