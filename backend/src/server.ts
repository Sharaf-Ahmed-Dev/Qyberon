import { createApp } from './app';
import { getEnv } from './config/env';
import { disconnectPrisma } from './db/prisma';

// Check the required server and database settings before starting the server.
const env = getEnv();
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

// Stop the server safely, close the database connection, and then exit.
function shutdown(signal: string): void {
  console.info(
    JSON.stringify({
      level: 'info',
      message: `Received ${signal}, shutting down gracefully`,
      timestamp: new Date().toISOString(),
    })
  );

  server.close((serverErr?: Error) => {
    void disconnectPrisma()
      .catch((dbErr: unknown) => {
        const message = dbErr instanceof Error ? dbErr.message : 'Unknown database disconnect error';
        console.error(
          JSON.stringify({
            level: 'error',
            message: 'Error disconnecting Prisma during shutdown',
            error: message,
            timestamp: new Date().toISOString(),
          })
        );
        return false;
      })
      .then((dbClean) => {
        if (serverErr) {
          console.error(
            JSON.stringify({
              level: 'error',
              message: 'Error during server shutdown',
              error: serverErr.message,
              timestamp: new Date().toISOString(),
            })
          );
          process.exit(1);
        }

        process.exit(dbClean === false ? 1 : 0);
      });
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
