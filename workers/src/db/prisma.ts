import { PrismaClient } from '@prisma/client';
import { getWorkerEnv } from '../config/env';

let prismaInstance: PrismaClient | undefined;

// Return the shared PrismaClient instance for worker processors.
export function getPrismaClient(): PrismaClient {
  if (prismaInstance) {
    return prismaInstance;
  }

  const env = getWorkerEnv();
  prismaInstance = new PrismaClient({
    log: env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
  });

  return prismaInstance;
}

// Disconnect Prisma cleanly when the worker process shuts down.
export async function disconnectPrisma(): Promise<void> {
  if (!prismaInstance) {
    return;
  }

  await prismaInstance.$disconnect();
  prismaInstance = undefined;
}
