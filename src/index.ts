import { loadConfig } from './config';
import { createApp } from './server';
import { logger } from './logger';

const config = loadConfig();
const app = createApp(config);

const server = app.listen(config.port, () => {
  logger.info('server_started', { port: config.port, env: config.nodeEnv });
});

const shutdown = (signal: string): void => {
  logger.info('shutdown_signal', { signal });
  server.close((err) => {
    if (err) {
      logger.error('shutdown_error', { err: err.message });
      process.exit(1);
    }
    logger.info('shutdown_complete');
    process.exit(0);
  });
};

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
