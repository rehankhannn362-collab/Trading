import test from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDatabase } from '../src/database/database.js';
import assert from 'node:assert/strict';
import { AccountRegistry } from '../src/services/accountRegistry.js';
import { AuthError, AuthService } from '../src/services/authService.js';
import { createRequireAuth } from '../src/middleware/requireAuth.js';

function createAuthService(options = {}) {
  return new AuthService({
    accountRegistry: new AccountRegistry(),
    ...options
  });
}

test('registration normalizes email, creates a private account, and returns a usable session', async () => {
  const service = createAuthService();
  const result = await service.register({
    email: '  Rehan.Example@Email.com ',
    password: 'correct-horse-battery'
  });

  assert.equal(result.user.email, 'rehan.example@email.com');
  assert.ok(result.user.id);
  assert.ok(result.user.accountId);
  assert.ok(result.token);
  assert.ok(result.expiresAt);
  assert.deepEqual(service.authenticate(result.token), result.user);
});

test('registration rejects invalid email and weak passwords', async () => {
  const service = createAuthService();

  await assert.rejects(
    service.register({ email: 'not-an-email', password: 'correct-horse-battery' }),
    error => error instanceof AuthError && error.code === 'INVALID_EMAIL'
  );
  await assert.rejects(
    service.register({ email: 'valid@example.com', password: 'short' }),
    error => error instanceof AuthError && error.code === 'INVALID_PASSWORD'
  );
});

test('email addresses are unique without regard to case or surrounding whitespace', async () => {
  const service = createAuthService();
  await service.register({ email: 'person@example.com', password: 'correct-horse-battery' });

  await assert.rejects(
    service.register({ email: ' Person@Example.com ', password: 'another-secure-password' }),
    error => error instanceof AuthError && error.statusCode === 409
  );
});

test('concurrent registrations cannot create duplicate users for the same email', async () => {
  const service = createAuthService();
  const results = await Promise.allSettled([
    service.register({ email: 'race@example.com', password: 'correct-horse-battery' }),
    service.register({ email: ' RACE@example.com ', password: 'another-secure-password' })
  ]);

  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
  assert.equal(results.filter(result => result.status === 'rejected').length, 1);
  assert.equal(service.usersByEmail.size, 1);
  assert.equal(service.accountRegistry.listAccountIds().length, 2);
});

test('passwords are not stored in plaintext and login verifies the password', async () => {
  const service = createAuthService();
  await service.register({ email: 'person@example.com', password: 'correct-horse-battery' });
  const stored = service.usersByEmail.get('person@example.com');

  assert.notEqual(stored.passwordHash.toString(), 'correct-horse-battery');
  assert.notEqual(stored.passwordHash.toString(), '');
  assert.equal(stored.passwordHash.length, 64);

  const loggedIn = await service.login({
    email: 'PERSON@example.com',
    password: 'correct-horse-battery'
  });
  assert.equal(loggedIn.user.email, 'person@example.com');
  assert.ok(service.authenticate(loggedIn.token));
});

test('login returns the same credential error for unknown users and incorrect passwords', async () => {
  const service = createAuthService();
  await service.register({ email: 'person@example.com', password: 'correct-horse-battery' });

  await assert.rejects(
    service.login({ email: 'missing@example.com', password: 'correct-horse-battery' }),
    error => error.code === 'INVALID_CREDENTIALS' && error.statusCode === 401
  );
  await assert.rejects(
    service.login({ email: 'person@example.com', password: 'wrong-password-value' }),
    error => error.code === 'INVALID_CREDENTIALS' && error.statusCode === 401
  );
});

test('sessions expire and revoked tokens cannot be reused', async () => {
  let now = 1_800_000_000_000;
  const service = createAuthService({ now: () => now, tokenTtlMs: 1000 });
  const session = await service.register({
    email: 'person@example.com',
    password: 'correct-horse-battery'
  });

  assert.ok(service.authenticate(session.token));
  now += 1001;
  assert.equal(service.authenticate(session.token), null);

  const nextSession = await service.login({
    email: 'person@example.com',
    password: 'correct-horse-battery'
  });
  assert.equal(service.revokeToken(nextSession.token), true);
  assert.equal(service.authenticate(nextSession.token), null);
  assert.equal(service.revokeToken(nextSession.token), false);
});

test('session lifetime must be positive and finite', () => {
  assert.throws(() => createAuthService({ tokenTtlMs: 0 }), RangeError);
  assert.throws(() => createAuthService({ tokenTtlMs: Infinity }), RangeError);
});

test('authentication middleware rejects missing and invalid bearer tokens', () => {
  const middleware = createRequireAuth({ authenticate: () => null });
  const responses = [];
  const res = {
    status(code) { responses.push(code); return this; },
    json(body) { responses.push(body); return this; }
  };

  middleware({ headers: {} }, res, () => assert.fail('next must not run'));
  middleware({ headers: { authorization: 'Bearer invalid' } }, res, () => assert.fail('next must not run'));

  assert.deepEqual(responses.filter(item => typeof item === 'number'), [401, 401]);
});

test('authentication middleware attaches the verified identity and token', () => {
  const user = { id: 'user-1', email: 'person@example.com', accountId: 'account-1' };
  const middleware = createRequireAuth({ authenticate: token => token === 'a'.repeat(43) ? user : null });
  const req = { headers: { authorization: `Bearer ${'a'.repeat(43)}` } };
  let continued = false;

  middleware(req, {
    status() { return this; },
    json() { assert.fail('valid token should not return an error'); }
  }, () => { continued = true; });

  assert.equal(continued, true);
  assert.deepEqual(req.auth, user);
  assert.equal(req.authToken, 'a'.repeat(43));
});


test('failed initial session insert rolls back registration completely', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'apextrade-auth-'));
  const database = createDatabase({ path: join(directory, 'auth.sqlite') });
  t.after(() => {
    database.close();
    rmSync(directory, { recursive: true, force: true });
  });

  database.exec(`
    CREATE TRIGGER reject_new_sessions
    BEFORE INSERT ON sessions
    BEGIN
      SELECT RAISE(ABORT, 'simulated session persistence failure');
    END;
  `);

  const service = createAuthService({ database });
  await assert.rejects(
    service.register({ email: 'atomic@example.com', password: 'correct-horse-battery' }),
    /simulated session persistence failure/
  );

  assert.equal(database.prepare('SELECT COUNT(*) AS count FROM users').get().count, 0);
  assert.equal(database.prepare('SELECT COUNT(*) AS count FROM sessions').get().count, 0);
  assert.equal(service.usersByEmail.size, 0);
  assert.equal(service.usersById.size, 0);
  assert.equal(service.sessionsByTokenHash.size, 0);
  assert.deepEqual(service.accountRegistry.listAccountIds(), ['demo']);
});


test('expired persisted sessions are removed when the auth service restarts', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'apextrade-auth-expiry-'));
  const path = join(directory, 'auth.sqlite');
  let now = 1_800_000_000_000;
  let database = createDatabase({ path });
  const registry = new AccountRegistry({ database });
  const service = createAuthService({ database, accountRegistry: registry, now: () => now, tokenTtlMs: 1000 });
  const session = await service.register({
    email: 'restart-expiry@example.com',
    password: 'correct-horse-battery'
  });
  assert.equal(database.prepare('SELECT COUNT(*) AS count FROM sessions').get().count, 1);
  database.close();

  now += 1001;
  database = createDatabase({ path });
  t.after(() => {
    database.close();
    rmSync(directory, { recursive: true, force: true });
  });
  const restartedRegistry = new AccountRegistry({ database });
  const restartedService = createAuthService({
    database,
    accountRegistry: restartedRegistry,
    now: () => now,
    tokenTtlMs: 1000
  });

  assert.equal(restartedService.authenticate(session.token), null);
  assert.equal(database.prepare('SELECT COUNT(*) AS count FROM sessions').get().count, 0);
});
