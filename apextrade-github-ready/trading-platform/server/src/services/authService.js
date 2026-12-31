import {
  createHash,
  randomBytes,
  randomUUID,
  scrypt as scryptCallback,
  scryptSync,
  timingSafeEqual
} from 'node:crypto';
import { promisify } from 'node:util';
import { accountRegistry as defaultAccountRegistry } from './accountRegistry.js';
import { database as defaultDatabase } from '../database/database.js';

const scrypt = promisify(scryptCallback);
const KEY_LENGTH = 64;
const SCRYPT_OPTIONS = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const TOKEN_TTL_MS = 24 * 60 * 60 * 1000;
const DUMMY_SALT = 'apextrade-auth-dummy-salt';
const DUMMY_HASH = scryptSync('not-a-real-user-password', DUMMY_SALT, KEY_LENGTH, SCRYPT_OPTIONS);

export class AuthError extends Error {
  constructor(message, statusCode = 400, code = 'AUTH_ERROR') {
    super(message);
    this.name = 'AuthError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

function normalizeEmail(email) {
  if (typeof email !== 'string') return null;
  const normalized = email.trim().toLowerCase();
  if (
    normalized.length > 254 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)
  ) return null;
  return normalized;
}

function validatePassword(password) {
  if (typeof password !== 'string' || password.length < 12 || password.length > 128) {
    throw new AuthError('Password must be between 12 and 128 characters.', 400, 'INVALID_PASSWORD');
  }
}

function hashToken(token) {
  return createHash('sha256').update(token).digest('hex');
}

function toPublicUser(user) {
  return {
    id: user.id,
    email: user.email,
    accountId: user.accountId,
    createdAt: user.createdAt
  };
}

export class AuthService {
  constructor({
    accountRegistry = defaultAccountRegistry,
    database = null,
    tokenTtlMs = TOKEN_TTL_MS,
    now = () => Date.now()
  } = {}) {
    if (!Number.isFinite(tokenTtlMs) || tokenTtlMs <= 0) {
      throw new RangeError('Session lifetime must be a positive number of milliseconds');
    }
    this.accountRegistry = accountRegistry;
    this.database = database;
    this.tokenTtlMs = tokenTtlMs;
    this.now = now;
    this.usersByEmail = new Map();
    this.usersById = new Map();
    this.pendingRegistrations = new Set();
    this.sessionsByTokenHash = new Map();
    this.loadPersistedRecords();
  }

  loadPersistedRecords() {
    if (!this.database) return;

    const users = this.database.prepare(
      'SELECT id, email, password_salt, password_hash, account_id, created_at FROM users'
    ).all();

    for (const row of users) {
      const user = {
        id: row.id,
        email: row.email,
        salt: row.password_salt,
        passwordHash: Buffer.from(row.password_hash),
        accountId: row.account_id,
        createdAt: row.created_at
      };
      this.usersByEmail.set(user.email, user);
      this.usersById.set(user.id, user);

      if (!this.accountRegistry.hasAccount(user.accountId)) {
        this.accountRegistry.createAccount({ id: user.accountId });
      }
    }

    const now = this.now();
    this.database.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(now);
    const sessions = this.database.prepare(
      'SELECT token_hash, user_id, expires_at FROM sessions'
    ).all();

    for (const row of sessions) {
      this.sessionsByTokenHash.set(row.token_hash, {
        userId: row.user_id,
        expiresAt: row.expires_at
      });
    }
  }

  async register({ email, password } = {}) {
    const normalizedEmail = normalizeEmail(email);
    if (!normalizedEmail) {
      throw new AuthError('Enter a valid email address.', 400, 'INVALID_EMAIL');
    }
    validatePassword(password);
    if (this.usersByEmail.has(normalizedEmail) || this.pendingRegistrations.has(normalizedEmail)) {
      throw new AuthError('An account with this email already exists.', 409, 'EMAIL_ALREADY_REGISTERED');
    }

    this.pendingRegistrations.add(normalizedEmail);
    try {
      const salt = randomBytes(16).toString('hex');
      const passwordHash = await scrypt(password, salt, KEY_LENGTH, SCRYPT_OPTIONS);
      const now = this.now();
      const user = {
        id: randomUUID(),
        email: normalizedEmail,
        salt,
        passwordHash,
        accountId: randomUUID(),
        createdAt: new Date(now).toISOString()
      };
      const token = randomBytes(32).toString('base64url');
      const tokenHash = hashToken(token);
      const expiresAt = now + this.tokenTtlMs;

      if (this.database) {
        // Persist the user and first session together. A registration must
        // never leave behind a user that the caller was told had failed.
        this.database.exec('BEGIN IMMEDIATE');
        try {
          this.database.prepare(`
            INSERT INTO users (id, email, password_salt, password_hash, account_id, created_at)
            VALUES (?, ?, ?, ?, ?, ?)
          `).run(user.id, user.email, user.salt, user.passwordHash, user.accountId, user.createdAt);
          this.database.prepare(
            'INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)'
          ).run(tokenHash, user.id, expiresAt, now);
          this.database.exec('COMMIT');
        } catch (error) {
          this.database.exec('ROLLBACK');
          if (String(error.code || '').startsWith('SQLITE_CONSTRAINT')) {
            throw new AuthError('An account with this email already exists.', 409, 'EMAIL_ALREADY_REGISTERED');
          }
          throw error;
        }
      }

      // Publish in-memory state only after persistence succeeds.
      this.accountRegistry.createAccount({ id: user.accountId });
      this.usersByEmail.set(normalizedEmail, user);
      this.usersById.set(user.id, user);
      this.sessionsByTokenHash.set(tokenHash, { userId: user.id, expiresAt });
      return {
        user: toPublicUser(user),
        token,
        expiresAt: new Date(expiresAt).toISOString()
      };
    } finally {
      this.pendingRegistrations.delete(normalizedEmail);
    }
  }

  async login({ email, password } = {}) {
    const normalizedEmail = normalizeEmail(email);
    const user = normalizedEmail ? this.usersByEmail.get(normalizedEmail) : null;
    const candidatePassword = typeof password === 'string' ? password : '';
    const salt = user?.salt ?? DUMMY_SALT;
    const expectedHash = user?.passwordHash ?? DUMMY_HASH;
    const candidateHash = await scrypt(candidatePassword, salt, KEY_LENGTH, SCRYPT_OPTIONS);
    const valid = timingSafeEqual(candidateHash, expectedHash);

    if (!user || !valid) {
      throw new AuthError('Invalid email or password.', 401, 'INVALID_CREDENTIALS');
    }
    return this.createSession(user);
  }

  authenticate(token) {
    if (typeof token !== 'string' || token.length < 40 || token.length > 128) return null;

    const tokenHash = hashToken(token);
    const session = this.sessionsByTokenHash.get(tokenHash);
    if (!session) return null;

    if (session.expiresAt <= this.now()) {
      this.sessionsByTokenHash.delete(tokenHash);
      this.database?.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
      return null;
    }

    const user = this.usersById.get(session.userId);
    if (!user) {
      this.sessionsByTokenHash.delete(tokenHash);
      this.database?.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
      return null;
    }
    return toPublicUser(user);
  }

  revokeToken(token) {
    if (typeof token !== 'string') return false;
    const tokenHash = hashToken(token);
    const existed = this.sessionsByTokenHash.delete(tokenHash);
    if (this.database) {
      this.database.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
    }
    return existed;
  }

  createSession(user) {
    const now = this.now();
    for (const [tokenHash, session] of this.sessionsByTokenHash) {
      if (session.expiresAt <= now) {
        this.sessionsByTokenHash.delete(tokenHash);
        this.database?.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
      }
    }

    const token = randomBytes(32).toString('base64url');
    const tokenHash = hashToken(token);
    const expiresAt = now + this.tokenTtlMs;

    if (this.database) {
      this.database.prepare(
        'INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)'
      ).run(tokenHash, user.id, expiresAt, now);
    }

    this.sessionsByTokenHash.set(tokenHash, { userId: user.id, expiresAt });
    return {
      user: toPublicUser(user),
      token,
      expiresAt: new Date(expiresAt).toISOString()
    };
  }
}

export const authService = new AuthService({ database: defaultDatabase });
