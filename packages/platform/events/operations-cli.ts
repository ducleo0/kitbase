import pino from 'pino';
import { z } from 'zod';
import { createSystemTenancy, createTenancy } from '../tenancy/index.js';
import {
  listJobFailures,
  resolveJobFailure,
  resolutionInput,
} from './operations.js';

async function main() {
  const [operation, failureId, flag, reason, ...extra] = process.argv.slice(2);
  const logger = pino();
  const sysUrl = z.url().parse(process.env.DATABASE_SYS_URL);
  if (operation === 'list') {
    if (
      flag ||
      extra.length ||
      (failureId !== undefined && failureId !== '--unresolved')
    )
      throw new Error('ops.invalid_arguments');
    const tenancy = await createSystemTenancy(sysUrl);
    try {
      console.log(
        JSON.stringify(
          await listJobFailures(tenancy, failureId === '--unresolved'),
        ),
      );
    } finally {
      await tenancy.close();
    }
    return;
  }
  if (extra.length || flag !== '--reason')
    throw new Error('ops.invalid_arguments');
  const input = resolutionInput.parse({
    operation,
    failureId,
    reason,
    actor: process.env.OPS_ACTOR,
  });
  const tenancy = await createTenancy({
    appUrl: z.url().parse(process.env.DATABASE_APP_URL),
    sysUrl,
  });
  try {
    await resolveJobFailure(tenancy, input);
    logger.info(
      {
        alert: 'ops.job_resolved',
        failureId: input.failureId,
        resolution: input.operation,
        actor: input.actor,
        reason: input.reason,
      },
      'Job resolved',
    );
  } finally {
    await tenancy.close();
  }
}
void main().catch(() => {
  console.error(
    'ops.jobs_failed: use list [--unresolved], retry|skip <failureId> --reason transient_failure|dependency_restored|approved_skip; set OPS_ACTOR and database URLs.',
  );
  process.exitCode = 1;
});
