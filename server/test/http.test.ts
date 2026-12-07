import test from 'node:test';
import assert from 'node:assert/strict';
import { buildApp } from '../src/app';
import { createAdminSession } from '../src/admin';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { hashSecret, shanghaiDate } from '../src/domain';
import { pool } from '../src/db';

test('health reports the running deployment revision after checking the database', async () => {
  const originalQuery = pool.query.bind(pool), originalRevision = process.env.CLICKPULSE_REVISION;
  try {
    (pool as any).query = async (sql: string) => {
      assert.equal(sql, 'SELECT 1');
      return { rows: [{ '?column?': 1 }] };
    };
    process.env.CLICKPULSE_REVISION = '0123456789abcdef0123456789abcdef01234567';
    const app = buildApp();
    const response = await app.inject({ method: 'GET', url: '/api/v1/health' });
    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.json(), { ok: true, service: 'clickpulse-leaderboard', revision: process.env.CLICKPULSE_REVISION });
    await app.close();
  } finally {
    (pool as any).query = originalQuery;
    if (originalRevision === undefined) delete process.env.CLICKPULSE_REVISION;
    else process.env.CLICKPULSE_REVISION = originalRevision;
  }
});

test('authentication reads valid devices, refreshes legacy names, and throttles last-seen writes in one query', async () => {
  const originalQuery = pool.query.bind(pool);
  try {
    let authenticationSql = '', authenticationValues: unknown[] = [];
    (pool as any).query = async (sql: string, values: unknown[]) => {
      authenticationSql = sql; authenticationValues = values;
      return { rows: [{ id: 'member-1', nickname: 'Luo', avatar_file: null, role: 'developer', activity_visible: false, device_id: 'device-1', device_name: 'windows-x64' }] };
    };
    const app = buildApp();
    const response = await app.inject({ method: 'GET', url: '/api/v1/me', headers: { authorization: 'Bearer membership-token', 'user-agent': 'ClickPulse/1.2.3 (windows-x64)' } });
    assert.equal(response.statusCode, 200);
    assert.match(authenticationSql, /active AS \(SELECT id,member_id,name FROM leaderboard_devices WHERE token_hash=\$1\)/);
    assert.match(authenticationSql, /last_seen_at<=NOW\(\)-INTERVAL '10 minutes'/);
    assert.match(authenticationSql, /name='Legacy device'/);
    assert.deepEqual(authenticationValues, [hashSecret('membership-token'), 'windows-x64']);
    await app.close();
  } finally {
    (pool as any).query = originalQuery;
  }
});

test('strict request schemas reject unexpected activity fields before database access', async () => {
  const app = buildApp();
  const join = await app.inject({ method: 'POST', url: '/api/v1/join', payload: { invite_code: 'ABCDEF', nickname: 'Luo', typed_text: 'never' } });
  assert.equal(join.statusCode, 400);
  assert.equal(join.json().error.code, 'invalid_request');
  const stats = await app.inject({ method: 'PUT', url: '/api/v1/stats', payload: { days: [], app_name: 'never' } });
  assert.equal(stats.statusCode, 400);
  assert.equal(stats.json().error.code, 'invalid_request');
  const lifetime = await app.inject({ method: 'PUT', url: '/api/v1/stats', payload: { days: [], lifetime: { keyboard: 900, mouse: 100 } } });
  assert.equal(lifetime.statusCode, 400);
  assert.equal(lifetime.json().error.code, 'invalid_request');
  await app.close();
});

test('leaderboard paginates 20 per page and pins the self entry when ranked beyond the first page', async () => {
  const originalQuery = pool.query.bind(pool);
  const rows = Array.from({ length: 24 }, (_, index) => ({ id: `member-${index + 1}`, nickname: `Member ${index + 1}`, avatar_file: null, role: 'other', keyboard: String(1000 - index), mouse: '0' }))
    .concat([{ id: 'self-id', nickname: 'Self', avatar_file: null, role: 'developer', keyboard: '1', mouse: '0' }]);
  try {
    (pool as any).query = async (sql: string) => {
      if (sql.includes('UPDATE leaderboard_devices SET last_seen_at')) return { rows: [{ id: 'self-id', nickname: 'Self', avatar_file: null, role: 'developer', activity_visible: false, device_id: 'dev-self', device_name: 'windows' }] };
      if (sql.includes('FROM leaderboard_members m JOIN leaderboard_daily_stats')) return { rows };
      throw new Error(`unexpected query ${sql}`);
    };
    const app = buildApp();
    const headers = { authorization: 'Bearer membership-token' };
    const page1 = await app.inject({ method: 'GET', url: '/api/v1/leaderboard?period=week', headers });
    assert.equal(page1.statusCode, 200);
    const first = page1.json();
    assert.equal(first.page, 1);
    assert.equal(first.page_size, 20);
    assert.equal(first.total_entries, 25);
    assert.equal(first.total_pages, 2);
    assert.equal(first.entries.length, 20);
    assert.equal(first.self_rank, 25);
    assert.equal(first.self_entry.member_id, 'self-id');
    assert.equal(first.self_entry.rank, 25);
    assert.equal(first.self_entry.is_self, true);
    assert.equal(first.entries.some((entry: any) => entry.member_id === 'self-id'), false);
    const page2 = await app.inject({ method: 'GET', url: '/api/v1/leaderboard?period=week&page=2', headers });
    const second = page2.json();
    assert.equal(second.page, 2);
    assert.equal(second.entries.length, 5);
    assert.equal(second.entries[4].member_id, 'self-id');
    assert.equal(second.entries[4].is_self, true);
    const clamped = await app.inject({ method: 'GET', url: '/api/v1/leaderboard?period=week&page=99', headers });
    assert.equal(clamped.json().page, 2);
    await app.close();
  } finally {
    (pool as any).query = originalQuery;
  }
});

test('all-time leaderboard sums every stored day without a date filter or honor rules', async () => {
  const originalQuery = pool.query.bind(pool);
  const seen: Array<{ sql: string; params?: unknown[] }> = [];
  const rows = [
    { id: 'veteran', nickname: 'Veteran', avatar_file: null, role: 'other', keyboard: '900', mouse: '100' },
    { id: 'newcomer', nickname: 'Newcomer', avatar_file: null, role: 'other', keyboard: '400', mouse: '50' }
  ];
  try {
    (pool as any).query = async (sql: string, params?: unknown[]) => {
      if (sql.includes('UPDATE leaderboard_devices SET last_seen_at')) return { rows: [{ id: 'veteran', nickname: 'Veteran', avatar_file: null, role: 'other', activity_visible: false, device_id: 'dev', device_name: 'windows' }] };
      if (sql.includes('FROM leaderboard_members m JOIN leaderboard_daily_stats')) { seen.push({ sql, params }); return { rows }; }
      throw new Error(`unexpected query ${sql}`);
    };
    const app = buildApp();
    const all = await app.inject({ method: 'GET', url: '/api/v1/leaderboard?period=all' });
    assert.equal(all.statusCode, 200);
    const body = all.json();
    assert.equal(body.period, 'all');
    assert.equal(body.starts_on, null);
    assert.equal(body.ends_on, null);
    assert.equal(body.honor_rules, null);
    assert.deepEqual(body.entries.map((entry: any) => entry.member_id), ['veteran', 'newcomer']);
    assert.equal(seen.length, 1);
    assert.doesNotMatch(seen[0].sql, /BETWEEN/);
    assert.deepEqual(seen[0].params, []);
    const week = await app.inject({ method: 'GET', url: '/api/v1/leaderboard?period=week' });
    assert.match(week.json().starts_on, /^\d{4}-\d{2}-\d{2}$/);
    assert.equal(seen.at(-1)!.params!.length, 2);
    await app.close();
  } finally {
    (pool as any).query = originalQuery;
  }
});

test('admin honor rules validate, persist by period and refresh independently of cached rank data', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'clickpulse-honors-'));
  const originalQuery = pool.query, originalHash = process.env.ADMIN_PASSWORD_HASH;
  const secret = 'temporary-test-secret';
  process.env.ADMIN_PASSWORD_HASH = secret;
  const headers = { cookie: `clickpulse_admin=${createAdminSession(secret)}`, origin: (process.env.PUBLIC_BASE || 'https://clickpulse.fangdutex.cn').replace(/\/$/, '') };
  let queries = 0;
  (pool as any).query = async () => {
    queries++;
    return { rows: [{ id: 'one', nickname: 'Member', avatar_file: null, role: 'other', keyboard: '7', mouse: '3' }] };
  };
  const app = buildApp({ honorDirectory: directory });
  const nextApp = buildApp({ honorDirectory: directory });
  const path = '/admin/api/honors/today';
  try {
    assert.equal((await app.inject({ url: path })).statusCode, 401);
    const initial = (await app.inject({ url: path, headers })).json();
    const weekly = (await app.inject({ url: '/admin/api/honors/week', headers })).json();
    const originalBoard = (await app.inject({ url: '/api/v1/leaderboard?period=today' })).json();
    const tiers = [{ min: 0, title: '起步' }, { min: 10, title: '轻快' }];
    const update = { method: 'PUT' as const, url: path, headers, payload: { revision: initial.revision, tiers } };
    assert.equal((await app.inject({ ...update, headers: { origin: headers.origin } })).statusCode, 401);
    assert.equal((await app.inject({ ...update, headers: { ...headers, origin: 'https://other.example' } })).statusCode, 403);
    for (const invalid of [[], [{ min: 1, title: '起步' }], [...tiers, { min: 10, title: '重复' }], [{ min: '0', title: '起步' }], [{ min: 0, title: ' ' }], Array.from({ length: 33 }, (_, index) => ({ min: index, title: '档' + index })), [{ min: 0, title: '长'.repeat(41) }], [{ min: 0, title: '左右\u202e倒序' }], [{ min: 0, title: 'x', extra: true }]]) {
      assert.equal((await app.inject({ ...update, payload: { ...update.payload, tiers: invalid } })).statusCode, 400);
    }
    assert.equal((await app.inject(update)).statusCode, 200);
    assert.equal((await app.inject(update)).statusCode, 409);
    const board = await app.inject({ url: '/api/v1/leaderboard?period=today' });
    assert.equal(board.headers['cache-control'], 'no-store');
    assert.deepEqual(board.json().entries, originalBoard.entries);
    assert.deepEqual(board.json().honor_rules, tiers);
    assert.equal(queries, 1);
    assert.deepEqual((await nextApp.inject({ url: path, headers })).json().tiers, tiers);
    assert.deepEqual((await nextApp.inject({ url: '/admin/api/honors/week', headers })).json(), weekly);
    await writeFile(join(directory, 'today.json'), '[]');
    const corrupt = (await nextApp.inject({ url: '/api/v1/leaderboard?period=today' })).json();
    assert.equal(corrupt.honor_rules.length, 6);
    assert.deepEqual(corrupt.honor_rules[0], { min: 0, title: '今天不上班？', key: 'focused' });
    const repair = (await nextApp.inject({ url: path, headers })).json();
    assert.deepEqual(repair.tiers.slice(0, 2), [{ min: 0, title: '今天不上班？' }, { min: 1000, title: '直接耍起！' }]);
    const repaired = await nextApp.inject({ method: 'PUT', url: path, headers, payload: { revision: repair.revision, tiers: repair.tiers } });
    assert.equal(repaired.statusCode, 200);
  } finally {
    await app.close();
    await nextApp.close();
    (pool as any).query = originalQuery;
    if (originalHash === undefined) delete process.env.ADMIN_PASSWORD_HASH;
    else process.env.ADMIN_PASSWORD_HASH = originalHash;
    await rm(directory, { recursive: true, force: true });
  }
});

test('member activity requires auth and respects the public visibility toggle', async () => {
  const originalQuery = pool.query.bind(pool);
  const viewerId = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  const missingId = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
  const privateId = 'cccccccc-cccc-cccc-cccc-cccccccccccc';
  const publicId = 'dddddddd-dddd-dddd-dddd-dddddddddddd';
  try {
    (pool as any).query = async (sql: string, values?: unknown[]) => {
      if (sql.includes('UPDATE leaderboard_devices SET last_seen_at')) return { rows: [{ id: viewerId, nickname: 'Viewer', avatar_file: null, role: 'other', activity_visible: false, device_id: 'dev-viewer', device_name: 'windows' }] };
      if (sql.includes('FROM leaderboard_members WHERE id=$1')) {
        const id = values?.[0];
        if (id === missingId) return { rows: [] };
        if (id === privateId) return { rows: [{ id: privateId, nickname: 'Private', avatar_file: null, role: 'other', activity_visible: false }] };
        if (id === publicId) return { rows: [{ id: publicId, nickname: 'Public', avatar_file: null, role: 'other', activity_visible: true }] };
        return { rows: [{ id, nickname: 'Self', avatar_file: null, role: 'other', activity_visible: false }] };
      }
      if (sql.includes('FROM leaderboard_daily_stats WHERE member_id')) return { rows: [{ day: '2026-11-21', keyboard: '10', mouse: '5' }] };
      throw new Error(`unexpected query ${sql}`);
    };
    const app = buildApp();
    const headers = { authorization: 'Bearer membership-token' };
    const missing = await app.inject({ method: 'GET', url: `/api/v1/members/${missingId}/activity`, headers });
    assert.equal(missing.statusCode, 404);
    const hidden = await app.inject({ method: 'GET', url: `/api/v1/members/${privateId}/activity`, headers });
    assert.equal(hidden.statusCode, 403);
    assert.equal(hidden.json().error.code, 'activity_private');
    const visible = await app.inject({ method: 'GET', url: `/api/v1/members/${publicId}/activity?days=7`, headers });
    assert.equal(visible.statusCode, 200);
    const body = visible.json();
    assert.equal(body.member.id, publicId);
    assert.equal(body.days.length, 1);
    assert.equal(body.days[0].keyboard, 10);
    assert.equal(body.days[0].total, 15);
    const self = await app.inject({ method: 'GET', url: `/api/v1/members/${viewerId}/activity`, headers });
    assert.equal(self.statusCode, 200);
    const anonymous = await app.inject({ method: 'GET', url: `/api/v1/members/${publicId}/activity` });
    assert.equal(anonymous.statusCode, 401);
    await app.close();
  } finally {
    (pool as any).query = originalQuery;
  }
});

test('PATCH /me updates the activity visibility flag and returns it', async () => {
  const originalQuery = pool.query.bind(pool);
  try {
    (pool as any).query = async (sql: string, values?: unknown[]) => {
      if (sql.includes('UPDATE leaderboard_devices SET last_seen_at')) return { rows: [{ id: 'self-id', nickname: 'Self', avatar_file: null, role: 'other', activity_visible: false, device_id: 'dev-self', device_name: 'windows' }] };
      if (sql.startsWith('UPDATE leaderboard_members SET')) {
        assert.match(sql, /activity_visible/);
        assert.ok((values as unknown[]).includes(true));
        return { rows: [{ id: 'self-id', nickname: 'Self', avatar_file: null, role: 'other', activity_visible: true }] };
      }
      throw new Error(`unexpected query ${sql}`);
    };
    const app = buildApp();
    const updated = await app.inject({ method: 'PATCH', url: '/api/v1/me', headers: { authorization: 'Bearer membership-token' }, payload: { activity_visible: true } });
    assert.equal(updated.statusCode, 200);
    assert.equal(updated.json().activity_visible, true);
    const invalid = await app.inject({ method: 'PATCH', url: '/api/v1/me', headers: { authorization: 'Bearer membership-token' }, payload: { activity_visible: 'yes' } });
    assert.equal(invalid.statusCode, 400);
    await app.close();
  } finally {
    (pool as any).query = originalQuery;
  }
});
test('avatar deletion succeeds after the database commit even when file cleanup fails', async () => {
  const originalQuery = pool.query.bind(pool);
  const removed: string[] = [];
  try {
    (pool as any).query = async (sql: string) => {
      if (sql.includes('UPDATE leaderboard_devices SET last_seen_at')) return { rows: [{ id: 'self-id', nickname: 'Self', avatar_file: '12345678-1234-4234-9234-123456789abc.webp', role: 'other', activity_visible: false, device_id: 'dev-self', device_name: 'windows' }] };
      if (sql.startsWith('UPDATE leaderboard_members SET avatar_file=NULL')) return { rows: [], rowCount: 1 };
      throw new Error(`unexpected query ${sql}`);
    };
    const app = buildApp({ removeFile: async path => { removed.push(path); throw new Error('disk is read-only'); } });
    const response = await app.inject({ method: 'DELETE', url: '/api/v1/avatar', headers: { authorization: 'Bearer membership-token' } });
    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.json(), { ok: true });
    assert.equal(removed.length, 1);
    assert.match(removed[0], /12345678-1234-4234-9234-123456789abc\.webp$/);
    await app.close();
  } finally {
    (pool as any).query = originalQuery;
  }
});

test('joining records the invitation slot and leaving releases it atomically', async () => {
  const originalQuery = pool.query.bind(pool), originalConnect = pool.connect.bind(pool);
  const clientQueries: Array<{ sql: string; values?: unknown[] }> = [];
  const fakeClient = {
    query: async (sql: string, values?: unknown[]) => {
      clientQueries.push({ sql, values });
      if (sql.startsWith('SELECT id FROM leaderboard_invitations')) return { rows: [{ id: 'invite-1' }] };
      if (sql.startsWith('DELETE FROM leaderboard_members')) return { rows: [{ invitation_id: 'invite-1' }] };
      return { rows: [], rowCount: 1 };
    },
    release: () => undefined,
  };
  try {
    (pool as any).connect = async () => fakeClient;
    const app = buildApp();
    const joined = await app.inject({ method: 'POST', url: '/api/v1/join', payload: { invite_code: 'CP_123456', nickname: 'Luo', role: 'designer' } });
    assert.equal(joined.statusCode, 201);
    assert.equal(joined.json().member.role, 'designer');
    assert.ok(Array.isArray(joined.json().recovery_codes));
    assert.equal(joined.json().recovery_codes.length, 8);
    for (const code of joined.json().recovery_codes) assert.match(code, /^RC_[A-Za-z0-9_-]{20,}$/);
    const insert = clientQueries.find(entry => entry.sql.startsWith('INSERT INTO leaderboard_members'));
    assert.equal(insert?.values?.[3], 'invite-1');
    assert.equal(insert?.values?.[4], 'designer');
    assert.ok(Array.isArray(insert?.values?.[5]));
    assert.equal((insert?.values?.[5] as string[]).length, 8);
    assert.ok(clientQueries.some(entry => entry.sql.startsWith('INSERT INTO leaderboard_devices')));
    clientQueries.length = 0;
    (pool as any).query = async (sql: string) => {
      assert.match(sql, /invitation_id/);
      return { rows: [{ id: 'member-1', nickname: 'Luo', avatar_file: null, invitation_id: 'invite-1' }] };
    };
    const left = await app.inject({ method: 'DELETE', url: '/api/v1/me', headers: { authorization: 'Bearer membership-token' } });
    assert.equal(left.statusCode, 200);
    assert.ok(clientQueries.some(entry => entry.sql.startsWith('DELETE FROM leaderboard_members')));
    assert.ok(clientQueries.some(entry => entry.sql.startsWith('UPDATE leaderboard_invitations SET uses=GREATEST(0,uses-1)') && entry.values?.[0] === 'invite-1'));
    assert.equal(clientQueries.filter(entry => entry.sql === 'COMMIT').length, 1);
    await app.close();
  } finally {
    (pool as any).query = originalQuery;
    (pool as any).connect = originalConnect;
  }
});

test('authenticated members can replace all recovery codes, including legacy members', async () => {
  const originalQuery = pool.query.bind(pool);
  const queries: Array<{ sql: string; values?: unknown[] }> = [];
  try {
    (pool as any).query = async (sql: string, values?: unknown[]) => {
      queries.push({ sql, values });
      if (sql.includes('UPDATE leaderboard_devices SET last_seen_at')) return { rows: [{ id: 'legacy-member', nickname: 'Legacy', avatar_file: null, role: 'other', activity_visible: false, device_id: 'dev-legacy', device_name: 'windows' }] };
      if (sql.startsWith('UPDATE leaderboard_members SET recovery_codes_hash')) return { rows: [], rowCount: 1 };
      throw new Error(`unexpected query ${sql}`);
    };
    const app = buildApp();
    const response = await app.inject({ method: 'POST', url: '/api/v1/recovery-codes', headers: { authorization: 'Bearer membership-token' }, payload: {} });
    assert.equal(response.statusCode, 200);
    const codes = response.json().recovery_codes;
    assert.equal(codes.length, 8);
    assert.equal(new Set(codes).size, 8);
    const update = queries.find(entry => entry.sql.startsWith('UPDATE leaderboard_members SET recovery_codes_hash'));
    assert.ok(update);
    assert.equal((update?.values?.[0] as string[]).length, 8);
    assert.equal((update?.values?.[0] as string[]).every(value => /^[a-f0-9]{64}$/.test(value)), true);
    await app.close();
  } finally {
    (pool as any).query = originalQuery;
  }
});

test('members list their devices and can revoke any device except the current one', async () => {
  const originalQuery = pool.query.bind(pool);
  const devices = [
    { id: 'dev-current', name: 'windows', created_at: '2026-11-20T00:00:00.000Z', last_seen_at: '2026-11-25T00:00:00.000Z', current: true },
    { id: 'dev-old', name: 'macos', created_at: '2026-11-01T00:00:00.000Z', last_seen_at: '2026-11-10T00:00:00.000Z', current: false },
  ];
  const queries: Array<{ sql: string; values?: unknown[] }> = [];
  try {
    (pool as any).query = async (sql: string, values?: unknown[]) => {
      queries.push({ sql, values });
      if (sql.includes('UPDATE leaderboard_devices SET last_seen_at')) return { rows: [{ id: 'member-1', nickname: 'Owner', avatar_file: null, role: 'developer', activity_visible: false, device_id: 'dev-current', device_name: 'windows' }] };
      if (sql.includes('FROM leaderboard_devices WHERE member_id')) return { rows: devices };
      if (sql.startsWith('DELETE FROM leaderboard_devices')) return { rows: [{ id: values?.[0] }] };
      throw new Error(`unexpected query ${sql}`);
    };
    const app = buildApp();
    const headers = { authorization: 'Bearer membership-token' };
    const list = await app.inject({ method: 'GET', url: '/api/v1/devices', headers });
    assert.equal(list.statusCode, 200);
    assert.deepEqual(list.json().devices, devices);
    const revoke = await app.inject({ method: 'DELETE', url: '/api/v1/devices/dev-old', headers });
    assert.equal(revoke.statusCode, 200);
    assert.deepEqual(revoke.json(), { ok: true });
    const del = queries.find(entry => entry.sql.startsWith('DELETE FROM leaderboard_devices'));
    assert.deepEqual(del?.values, ['dev-old', 'member-1']);
    const current = await app.inject({ method: 'DELETE', url: '/api/v1/devices/dev-current', headers });
    assert.equal(current.statusCode, 400);
    assert.equal(current.json().error.code, 'cannot_remove_current_device');
    await app.close();
  } finally {
    (pool as any).query = originalQuery;
  }
});

test('POST /recover validates recovery codes, creates a new device token, and removes the used code', async () => {
  const originalConnect = pool.connect.bind(pool);
  const originalQuery = pool.query.bind(pool);
  const clientQueries: Array<{ sql: string; values?: unknown[] }> = [];
  const recoveryCode = 'RC_validcode1234567890123456';
  const recoveryHash = hashSecret(recoveryCode);
  const fakeClient = {
    query: async (sql: string, values?: unknown[]) => {
      clientQueries.push({ sql, values });
      if (sql.includes('WHERE $1=ANY(recovery_codes_hash)')) {
        if (values?.[0] === recoveryHash) return { rows: [{ id: 'member-recovered', nickname: 'Recovered', avatar_file: null, role: 'developer', activity_visible: false, recovery_codes_hash: [recoveryHash, 'other-hash'] }] };
        return { rows: [] };
      }
      if (sql.startsWith('UPDATE leaderboard_members SET recovery_codes_hash')) return { rows: [] };
      return { rows: [], rowCount: 1 };
    },
    release: () => undefined,
  };
  try {
    (pool as any).connect = async () => fakeClient;
    (pool as any).query = async (sql: string, values?: unknown[]) => {
      if (sql.includes('SELECT day::text AS day, keyboard, mouse FROM leaderboard_daily_stats')) {
        return { rows: [{ day: '2026-11-20', keyboard: '1500', mouse: '800' }, { day: '2026-11-21', keyboard: '2000', mouse: '1200' }] };
      }
      return { rows: [] };
    };
    const app = buildApp();
    const recovered = await app.inject({ method: 'POST', url: '/api/v1/recover', payload: { recovery_code: recoveryCode } });
    assert.equal(recovered.statusCode, 200);
    const body = recovered.json();
    assert.equal(body.member.id, 'member-recovered');
    assert.equal(body.member.nickname, 'Recovered');
    assert.ok(typeof body.token === 'string');
    assert.equal(body.token.length > 20, true);
    assert.deepEqual(body.recovery_stats.days, [
      { day: '2026-11-20', keyboard: 1500, mouse: 800 },
      { day: '2026-11-21', keyboard: 2000, mouse: 1200 },
    ]);
    const update = clientQueries.find(entry => entry.sql.startsWith('UPDATE leaderboard_members SET recovery_codes_hash'));
    assert.ok(update);
    assert.ok(Array.isArray(update?.values?.[0]));
    assert.equal((update?.values?.[0] as string[]).includes(recoveryHash), false);
    assert.equal((update?.values?.[0] as string[]).includes('other-hash'), true);
    assert.ok(clientQueries.some(entry => entry.sql.startsWith('INSERT INTO leaderboard_devices')));
    assert.equal(clientQueries.filter(entry => entry.sql === 'COMMIT').length, 1);
    clientQueries.length = 0;
    const invalid = await app.inject({ method: 'POST', url: '/api/v1/recover', payload: { recovery_code: 'RC_invalidcode12345678901234' } });
    assert.equal(invalid.statusCode, 400);
    assert.equal(invalid.json().error.code, 'invalid_recovery_code');
    const malformed = await app.inject({ method: 'POST', url: '/api/v1/recover', payload: { recovery_code: 'short' } });
    assert.equal(malformed.statusCode, 400);
    await app.close();
  } finally {
    (pool as any).connect = originalConnect;
    (pool as any).query = originalQuery;
  }
});

test('stats keep a stored higher day and still sync the rest of the batch', async () => {
  const originalQuery = pool.query.bind(pool);
  const originalConnect = (pool as any).connect;
  const executed: string[] = [];
  try {
    (pool as any).query = async (sql: string) => {
      if (sql.includes('UPDATE leaderboard_devices SET last_seen_at')) return { rows: [{ id: 'member-1', nickname: 'Luo', avatar_file: null, role: 'other', activity_visible: false, device_id: 'dev-1', device_name: 'windows' }] };
      throw new Error(`unexpected query ${sql}`);
    };
    (pool as any).connect = async () => ({
      query: async (sql: string, values: unknown[] = []) => {
        if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') { executed.push(sql); return { rows: [] }; }
        if (sql.startsWith('INSERT INTO leaderboard_daily_stats')) {
          executed.push(`day:${values[1]}`);
          const accepted = Number(values[2]) > 0;
          return { rows: accepted ? [{ member_id: 'member-1' }] : [], rowCount: accepted ? 1 : 0 };
        }
        throw new Error(`unexpected statement ${sql}`);
      },
      release: () => {}
    });
    const app = buildApp();
    const today = shanghaiDate(0), yesterday = shanghaiDate(-1);
    const response = await app.inject({
      method: 'PUT',
      url: '/api/v1/stats',
      headers: { authorization: 'Bearer membership-token' },
      payload: { days: [{ date: today, keyboard: 500, mouse: 200 }, { date: yesterday, keyboard: 0, mouse: 0 }] }
    });
    assert.equal(response.statusCode, 200);
    const body = response.json();
    assert.equal(body.ok, true);
    assert.equal(body.synced, 1);
    assert.deepEqual(body.rejected, [yesterday]);
    assert.deepEqual(executed, ['BEGIN', `day:${today}`, `day:${yesterday}`, 'COMMIT']);
    assert.equal(executed.includes('ROLLBACK'), false);
    await app.close();
  } finally {
    (pool as any).query = originalQuery;
    (pool as any).connect = originalConnect;
  }
});
