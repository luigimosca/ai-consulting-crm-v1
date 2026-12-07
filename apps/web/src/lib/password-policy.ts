// Shared password rules, safe to import from both client components and server code.

export const MIN_PASSWORD_LENGTH = 12;

export const PASSWORD_TOO_SHORT_MESSAGE = `La password deve contenere almeno ${MIN_PASSWORD_LENGTH} caratteri`;

export function isPasswordLongEnough(password: string | null | undefined): boolean {
  return typeof password === 'string' && password.trim().length >= MIN_PASSWORD_LENGTH;
}
