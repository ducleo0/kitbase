module.exports = {
  hooks: {
    updateConfig(config) {
      // pnpm prints script arguments before starting the CLI. Suppress that
      // parent-process echo only for the admin command that accepts an email.
      // Child stdout/stderr and pnpm warnings/errors remain visible.
      if (process.argv.slice(2).includes('admin:allowlist')) {
        return { ...config, loglevel: 'warn' };
      }
      return config;
    },
  },
};
