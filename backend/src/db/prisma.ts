import { PrismaClient } from '@prisma/client';
import { getEnv } from '../config/env';

// Save the Prisma client globally in development so it can be reused when the server reloads.
const globalForPrisma = globalThis as unknown as {
  prisma?: PrismaClient;
};

let prismaInstance: PrismaClient | undefined = globalForPrisma.prisma;

// Hide the database connection URL from error messages.
function redactConnectionStrings(message: string): string {
  return message.replace(/postgres(?:ql)?:\/\/[^\s]+/gi, '[REDACTED_DATABASE_URL]');
}

// Create a Prisma client if one does not exist and return it.
export function getPrismaClient(): PrismaClient {
  if (prismaInstance) {
    return prismaInstance;
  }

  const env = getEnv();

  const client = new PrismaClient({
    log: env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
  });

  prismaInstance = client;
  if (env.NODE_ENV !== 'production') {
    globalForPrisma.prisma = client;
  }

  return client;
}

// Check if the application can connect to the PostgreSQL database.
export async function checkDatabaseHealth(): Promise<boolean> {
  try {
    const client = getPrismaClient();
    await client.$queryRaw`SELECT 1`;
    return true;
  } catch (err: unknown) {
    const rawMessage = err instanceof Error ? err.message : 'Unknown database error';
    console.warn(
      JSON.stringify({
        level: 'warn',
        message: 'Database health check failed',
        error: redactConnectionStrings(rawMessage),
        timestamp: new Date().toISOString(),
      })
    );
    return false;
  }
}


// Close the Prisma database connection when the server or tests stop.
export async function disconnectPrisma(): Promise<void> {
  if (!prismaInstance) {
    return;
  }

  await prismaInstance.$disconnect();
  prismaInstance = undefined;
  globalForPrisma.prisma = undefined;
}
