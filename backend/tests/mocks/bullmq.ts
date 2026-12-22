import { vi } from 'vitest';

// Mock BullMQ Queue and Worker constructors so Vitest runs cleanly across both
// backend/ and workers/ imports without requiring Redis or BullMQ runtime internals.
export const Queue = vi.fn().mockImplementation(() => ({
  add: vi.fn().mockResolvedValue({ id: 'mock-job-id' }),
  close: vi.fn().mockResolvedValue(undefined),
}));

export const Worker = vi.fn().mockImplementation(() => ({
  on: vi.fn(),
  close: vi.fn().mockResolvedValue(undefined),
}));
