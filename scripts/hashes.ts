/** A full lowercase Git object name in SHA-1 form: a commit or a blob, 40 hexadecimal digits. */
export const isGitSha = (value: string): boolean => /^[0-9a-f]{40}$/u.test(value);

/** A lowercase SHA-256 digest, 64 hexadecimal digits. */
export const isSha256 = (value: string): boolean => /^[0-9a-f]{64}$/u.test(value);
