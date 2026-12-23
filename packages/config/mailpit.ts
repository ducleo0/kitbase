import { GenericContainer, type StartedTestContainer } from 'testcontainers';

/** Disposable Mailpit for SMTP tests; same image as the e2e server. */
export interface StartedMailpit {
  host: string;
  smtpPort: number;
  /** Mailpit HTTP API base, e.g. `http://localhost:49153/api/v1`. */
  api: string;
  stop(): Promise<void>;
}

export async function startMailpit(options: {
  environment?: Record<string, string>;
  files?: { content: string; target: string }[];
}): Promise<StartedMailpit> {
  const container: StartedTestContainer = await new GenericContainer(
    'axllent/mailpit:v1.29',
  )
    .withExposedPorts(1025, 8025)
    .withEnvironment(options.environment ?? {})
    .withCopyContentToContainer(options.files ?? [])
    .start();
  const host = container.getHost();
  return {
    host,
    smtpPort: container.getMappedPort(1025),
    api: `http://${host}:${String(container.getMappedPort(8025))}/api/v1`,
    stop: async () => {
      await container.stop();
    },
  };
}
