import { createApp } from './app';
import { env } from './config/env';

const app = createApp();

const server = app.listen(env.PORT, () => {
  console.info(
    JSON.stringify({
      level: 'info',
      message: 'QYBERON backend server started',
      port: env.PORT,
      environment: env.NODE_ENV,
      timestamp: new Date().toISOString(),
    })
  );
});

function shutdown(signal: string): void {
  console.info(
    JSON.stringify({
      level: 'info',
      message: `Received ${signal}, shutting down gracefully`,
      timestamp: new Date().toISOString(),
    })
  );

  server.close((err?: Error) => {
    if (err) {
      console.error(
        JSON.stringify({
          level: 'error',
          message: 'Error during server shutdown',
          error: err.message,
          timestamp: new Date().toISOString(),
        })
      );
      process.exit(1);
    }
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
