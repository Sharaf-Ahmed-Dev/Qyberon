import bcrypt from 'bcryptjs';

const SALT_ROUNDS = 12;

// Convert the password into secure hash before saving it.
export async function hashPassword(plainPassword: string): Promise<string> {
  return bcrypt.hash(plainPassword, SALT_ROUNDS);
}

// Check if the entered password matches the saved password hash.
export async function verifyPassword(
  plainPassword: string,
  passwordHash: string
): Promise<boolean> {
  return bcrypt.compare(plainPassword, passwordHash);
}
