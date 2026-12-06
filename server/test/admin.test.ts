import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createAdminSession, createPasswordHash, generateInviteCode, verifyAdminSession, verifyPassword } from '../src/admin';
import { buildApp } from '../src/app';
import { pool } from '../src/db';
import { shanghaiDate } from '../src/domain';

test('admin passwords use bounded scrypt hashes and constant-shape verification', () => {
  const encoded = createPasswordHash('correct horse battery staple');
  assert.match(encoded, /^scrypt\$16384\$8\$1\$[A-Za-z0-9_-]+\$[A-Za-z0-9_-]+$/);
  assert.equal(verifyPassword('correct horse battery staple', encoded), true);
  assert.equal(verifyPassword('wrong password', encoded), false);
  assert.equal(verifyPassword('anything', 'broken'), false);
});

test('admin sessions expire and cannot be verified with a different secret', () => {
  const now = Date.UTC(2026, 10, 16);
  const session = createAdminSession('secret-a', now);
  assert.equal(verifyAdminSession(session, 'secret-a', now + 1000), true);
  assert.equal(verifyAdminSession(session, 'secret-b', now + 1000), false);
  assert.equal(verifyAdminSession(session, 'secret-a', now + 9 * 60 * 60 * 1000), false);
});

test('generated invitation codes match the client format and do not repeat', () => {
  const codes = new Set(Array.from({ length: 100 }, generateInviteCode));
  assert.equal(codes.size, 100);
  for (const code of codes) assert.match(code, /^CP-[2-9A-HJ-NP-Z]{4}(?:-[2-9A-HJ-NP-Z]{4}){3}$/);
});

test('admin UI is unavailable until a password hash is configured', async () => {
  const previous = process.env.ADMIN_PASSWORD_HASH;
  delete process.env.ADMIN_PASSWORD_HASH;
  const app = buildApp();
  const response = await app.inject({ method: 'GET', url: '/admin' });
  assert.equal(response.statusCode, 404);
  await app.close();
  if (previous === undefined) delete process.env.ADMIN_PASSWORD_HASH; else process.env.ADMIN_PASSWORD_HASH = previous;
});

test('admin login rejects cross-origin requests and issues a hardened cookie on success', async () => {
  const previous = process.env.ADMIN_PASSWORD_HASH;
  process.env.ADMIN_PASSWORD_HASH = createPasswordHash('correct horse battery staple');
  const app = buildApp();
  const page = await app.inject({ method: 'GET', url: '/admin' });
  assert.equal(page.statusCode, 200);
  assert.match(page.body, /当前加入人数/);
  assert.match(page.body, /邀请码台账/);
  const script = await app.inject({ method: 'GET', url: '/admin/app.js' });
  assert.equal(script.statusCode, 200);
  assert.doesNotMatch(script.body, /\bconfirm\s*\(/);
  const rejected = await app.inject({ method: 'POST', url: '/admin/api/session', headers: { origin: 'https://evil.example' }, payload: { password: 'correct horse battery staple' } });
  assert.equal(rejected.statusCode, 403);
  assert.equal(rejected.json().error.code, 'invalid_origin');
  const accepted = await app.inject({ method: 'POST', url: '/admin/api/session', headers: { origin: 'https://clickpulse.fangdutex.cn' }, payload: { password: 'correct horse battery staple' } });
  assert.equal(accepted.statusCode, 200);
  assert.match(String(accepted.headers['set-cookie']), /clickpulse_admin=.+; Path=\/admin; HttpOnly; Secure; SameSite=Strict; Max-Age=28800/);
  await app.close();
  if (previous === undefined) delete process.env.ADMIN_PASSWORD_HASH; else process.env.ADMIN_PASSWORD_HASH = previous;
});

test('update mirror serves only allowlisted versioned release assets from the private root', async () => {
  const root = await mkdtemp(join(tmpdir(), 'clickpulse-updates-'));
  const previous = process.env.UPDATE_ROOT;
  process.env.UPDATE_ROOT = root;
  await writeFile(join(root, 'latest.json'), JSON.stringify({ tag_name: 'v1.2.3' }));
  await mkdir(join(root, 'v1.2.3'));
  await writeFile(join(root, 'v1.2.3', 'ClickPulse-1.2.3-windows-x64.zip'), 'verified fixture');
  await writeFile(join(root, 'v1.2.3', 'ClickPulse-1.2.3-macos-arm64.dmg'), 'verified dmg');
  const app = buildApp();
  const metadata = await app.inject({ method: 'GET', url: '/api/v1/updates/latest' });
  assert.equal(metadata.statusCode, 200);
  assert.equal(metadata.json().tag_name, 'v1.2.3');
  assert.equal(metadata.headers['cache-control'], 'no-store');
  const asset = await app.inject({ method: 'GET', url: '/api/v1/updates/download/1.2.3/ClickPulse-1.2.3-windows-x64.zip' });
  assert.equal(asset.statusCode, 200);
  assert.equal(asset.body, 'verified fixture');
  assert.equal(asset.headers['cache-control'], 'public, max-age=31536000, immutable');
  const installer = await app.inject({ method: 'GET', url: '/api/v1/updates/download/1.2.3/ClickPulse-1.2.3-macos-arm64.dmg' });
  assert.equal(installer.statusCode, 200);
  assert.equal(installer.body, 'verified dmg');
  const rejected = await app.inject({ method: 'GET', url: '/api/v1/updates/download/1.2.3/package.zip' });
  assert.equal(rejected.statusCode, 404);
  await app.close();
  await rm(root, { recursive: true, force: true });
  if (previous === undefined) delete process.env.UPDATE_ROOT; else process.env.UPDATE_ROOT = previous;
});

function withAdminEnv() {
  const previous = process.env.ADMIN_PASSWORD_HASH;
  process.env.ADMIN_PASSWORD_HASH = createPasswordHash('correct horse battery staple');
  const session = createAdminSession(process.env.ADMIN_PASSWORD_HASH);
  return {
    headers: { cookie: `clickpulse_admin=${session}`, origin: 'https://clickpulse.fangdutex.cn' },
    restore: () => { if (previous === undefined) delete process.env.ADMIN_PASSWORD_HASH; else process.env.ADMIN_PASSWORD_HASH = previous; }
  };
}

test('admin member list coerces totals and escapes search wildcards', async () => {
  const env = withAdminEnv();
  const originalQuery = pool.query.bind(pool);
  let capturedValues: unknown[] = [];
  let countedValues: unknown[] = [];
  try {
    (pool as any).query = async (sql: string, values: unknown[]) => {
      if (sql.includes('COUNT(*)::int total')) { countedValues = values; return { rows: [{ total: 7 }] }; }
      assert.match(sql, /FROM leaderboard_members m LEFT JOIN leaderboard_daily_stats/);
      capturedValues = values;
      return { rows: [{ id: 'member-1', nickname: 'Luo', role: 'other', activity_visible: false, created_at: '2026-01-01T00:00:00Z', devices: 2, last_seen_at: '2026-01-02T00:00:00Z', today_keyboard: '120', today_mouse: '80', week_keyboard: '300', week_mouse: '200', total_keyboard: '900', total_mouse: '600', first_day: '2025-12-01', last_day: '2026-01-02', stats_days: 3 }] };
    };
    const app = buildApp();
    const response = await app.inject({ method: 'GET', url: '/admin/api/members?query=a%25b&limit=5&page=2', headers: env.headers });
    assert.equal(response.statusCode, 200);
    const body = response.json();
    assert.equal(body.members[0].today_keyboard, 120);
    assert.equal(body.members[0].today_mouse, 80);
    assert.equal(body.members[0].total_keyboard, 900);
    assert.equal(body.members[0].total_mouse, 600);
    assert.equal(body.members[0].devices, 2);
    assert.equal(body.members[0].stats_days, 3);
    assert.equal(body.total, 7);
    assert.equal(body.page, 2);
    assert.equal(body.page_size, 5);
    assert.equal(body.pages, 2);
    assert.equal(capturedValues[3], 'a\\%b');
    assert.equal(capturedValues[4], 5);
    assert.equal(capturedValues[5], 5);
    assert.deepEqual(countedValues, ['a\\%b']);
    const clamped = await app.inject({ method: 'GET', url: '/admin/api/members?limit=5&page=9', headers: env.headers });
    assert.equal(clamped.statusCode, 200);
    assert.equal(clamped.json().page, 2);
    assert.equal(clamped.json().pages, 2);
    assert.equal(capturedValues[5], 5);
    await app.close();
  } finally {
    (pool as any).query = originalQuery;
    env.restore();
  }
});

test('admin overview sums daily totals and fills missing days', async () => {
  const env = withAdminEnv();
  const originalQuery = pool.query.bind(pool);
  const today = shanghaiDate(0);
  const yesterday = shanghaiDate(-1);
  try {
    (pool as any).query = async (sql: string) => {
      if (sql.includes('::int recorded')) return { rows: [{ day: today, recorded: 3, keyboard: '120', mouse: '80' }, { day: yesterday, recorded: 2, keyboard: '240', mouse: '160' }] };
      if (sql.includes('COUNT(DISTINCT s.member_id)')) return { rows: [{ members: 4, active_today: 3 }] };
      if (sql.includes('all_keyboard')) return { rows: [{ all_keyboard: '5000', all_mouse: '4000', today_keyboard: '120', today_mouse: '80', week_keyboard: '900', week_mouse: '600' }] };
      if (sql.includes('generate_series')) return { rows: [{ day: yesterday, members: 4 }, { day: today, members: 4 }] };
      if (sql.includes('GROUP BY day')) return { rows: [{ day: today, keyboard: '120', mouse: '80' }, { day: yesterday, keyboard: '240', mouse: '160' }] };
      if (sql.includes('FROM leaderboard_invitations')) return { rows: [{ active: 2, remaining_slots: '7' }] };
      throw new Error('unexpected query ' + sql);
    };
    const app = buildApp();
    const response = await app.inject({ method: 'GET', url: '/admin/api/overview', headers: env.headers });
    assert.equal(response.statusCode, 200);
    const body = response.json();
    assert.equal(body.members, 4);
    assert.equal(body.active_today, 3);
    assert.equal(body.all_keyboard, 5000);
    assert.equal(body.week_mouse, 600);
    assert.equal(body.invitations.active, 2);
    assert.equal(body.invitations.remaining_slots, 7);
    assert.equal(body.days.length, 7);
    assert.equal(body.days[6].day, today);
    assert.equal(body.days[6].keyboard, 120);
    assert.equal(body.days[5].day, yesterday);
    assert.equal(body.days[0].keyboard, 0);
    assert.equal(body.sync_days.length, 7);
    assert.equal(body.sync_days[6].day, today);
    assert.equal(body.sync_days[6].recorded, 3);
    assert.equal(body.sync_days[6].members, 4);
    assert.equal(body.sync_days[5].recorded, 2);
    // Days the coverage query did not return fall back to zero rather than NaN.
    assert.equal(body.sync_days[0].members, 0);
    assert.equal(body.sync_days[0].recorded, 0);
    await app.close();
  } finally {
    (pool as any).query = originalQuery;
    env.restore();
  }
});

test('admin overview accepts a date range and keeps the upload strip at 7 days', async () => {
  const env = withAdminEnv();
  const originalQuery = pool.query.bind(pool);
  const today = shanghaiDate(0);
  const dayRanges: unknown[][] = [];
  const syncValues: unknown[][] = [];
  const syncSql: string[] = [];
  const coverageSql: string[] = [];
  const coverageValues: unknown[][] = [];
  try {
    (pool as any).query = async (sql: string, values: unknown[] = []) => {
      if (sql.includes('::int recorded')) { syncValues.push(values); syncSql.push(sql); return { rows: [{ day: today, recorded: 2, keyboard: '10', mouse: '5' }] }; }
      if (sql.includes('COUNT(DISTINCT s.member_id)')) return { rows: [{ members: 4, active_today: 3 }] };
      if (sql.includes('all_keyboard')) return { rows: [{ all_keyboard: '0', all_mouse: '0', today_keyboard: '0', today_mouse: '0', week_keyboard: '0', week_mouse: '0' }] };
      if (sql.includes('generate_series')) { coverageSql.push(sql); coverageValues.push(values); return { rows: [{ day: today, members: 3 }] }; }
      if (sql.includes('GROUP BY day')) { dayRanges.push(values); return { rows: [] }; }
      if (sql.includes('FROM leaderboard_invitations')) return { rows: [{ active: 0, remaining_slots: '0' }] };
      throw new Error('unexpected query ' + sql);
    };
    const app = buildApp();
    const fourteen = await app.inject({ method: 'GET', url: '/admin/api/overview?days=14', headers: env.headers });
    assert.equal(fourteen.statusCode, 200);
    assert.equal(fourteen.json().days.length, 14);
    assert.equal(fourteen.json().sync_days.length, 7);
    assert.equal(fourteen.json().sync_days[6].day, today);
    assert.equal(fourteen.json().sync_days[6].recorded, 2);
    assert.equal(fourteen.json().sync_days[6].members, 3);
    assert.deepEqual(syncValues[0], [shanghaiDate(-6), today]);
    // Both strip queries must ignore late joiners who backfilled older days.
    assert.match(syncSql[0], /JOIN leaderboard_members m ON m\.id=s\.member_id/);
    assert.match(syncSql[0], /created_at AT TIME ZONE 'Asia\/Shanghai'\)::date <= s\.day/);
    assert.match(coverageSql[0], /LEFT JOIN leaderboard_members m ON \(m\.created_at AT TIME ZONE 'Asia\/Shanghai'\)::date <= d\.day::date/);
    assert.deepEqual(coverageValues[0], [shanghaiDate(-6), today]);

    const customStart = shanghaiDate(-20), customEnd = shanghaiDate(-3);
    const custom = await app.inject({ method: 'GET', url: `/admin/api/overview?start=${customStart}&end=${customEnd}`, headers: env.headers });
    assert.equal(custom.statusCode, 200);
    assert.equal(custom.json().days.length, 18);
    assert.deepEqual(dayRanges[1], [customStart, customEnd]);

    const invalid = await app.inject({ method: 'GET', url: `/admin/api/overview?start=${today}&end=${shanghaiDate(-1)}`, headers: env.headers });
    assert.equal(invalid.statusCode, 400);
    assert.equal(invalid.json().error.code, 'invalid_range');
    await app.close();
  } finally {
    (pool as any).query = originalQuery;
    env.restore();
  }
});

test('admin sync detail lists only members that existed on that day without a record', async () => {
  const env = withAdminEnv();
  const originalQuery = pool.query.bind(pool);
  const day = shanghaiDate(-2);
  const recordedSql: string[] = [];
  const missingSql: string[] = [];
  try {
    (pool as any).query = async (sql: string) => {
      if (sql.includes('COUNT(*)::int members FROM leaderboard_members')) return { rows: [{ members: 3 }] };
      if (sql.includes('SELECT m.id,m.nickname,m.role,m.created_at')) { missingSql.push(sql); return { rows: [{ id: 'member-1', nickname: 'Luo', role: 'other', created_at: '2026-01-01T00:00:00Z', last_seen_at: '2026-01-01T00:00:00Z', last_day: '2025-12-31', stats_days: 4 }] }; }
      if (sql.includes('::int recorded')) { recordedSql.push(sql); return { rows: [{ recorded: 2 }] }; }
      throw new Error('unexpected query ' + sql);
    };
    const app = buildApp();
    const response = await app.inject({ method: 'GET', url: `/admin/api/overview/sync/${day}`, headers: env.headers });
    assert.equal(response.statusCode, 200);
    const body = response.json();
    assert.equal(body.day, day);
    assert.equal(body.members, 3);
    assert.equal(body.recorded, 2);
    // Late joiners that backfilled older days must not lift a day's `recorded` above its `members`.
    assert.match(recordedSql[0], /JOIN leaderboard_members m ON m\.id=s\.member_id/);
    assert.match(recordedSql[0], /created_at AT TIME ZONE 'Asia\/Shanghai'\)::date <= \$1::date/);
    assert.equal(body.missing_total, 1);
    assert.equal(body.missing.length, 1);
    assert.equal(body.missing[0].stats_days, 4);
    assert.equal(body.missing[0].last_day, '2025-12-31');
    // Members that join later must never appear as missing on an earlier day.
    assert.match(missingSql[0], /created_at AT TIME ZONE 'Asia\/Shanghai'\)::date <= \$1::date/);
    assert.match(missingSql[0], /NOT EXISTS \(SELECT 1 FROM leaderboard_daily_stats s WHERE s\.member_id=m\.id AND s\.day=\$1::date\)/);
    assert.match(missingSql[0], /ORDER BY last_seen_at DESC NULLS LAST,m\.nickname/);
    assert.match(missingSql[0], /LIMIT 200/);

    const invalid = await app.inject({ method: 'GET', url: '/admin/api/overview/sync/2026-02-31', headers: env.headers });
    assert.equal(invalid.statusCode, 400);
    assert.equal(invalid.json().error.code, 'invalid_date');
    const anonymous = await app.inject({ method: 'GET', url: `/admin/api/overview/sync/${day}` });
    assert.equal(anonymous.statusCode, 401);
    await app.close();
  } finally {
    (pool as any).query = originalQuery;
    env.restore();
  }
});

test('admin sync detail reports the full missing total when the list is capped', async () => {
  const env = withAdminEnv();
  const originalQuery = pool.query.bind(pool);
  const day = shanghaiDate(-1);
  const capped = Array.from({ length: 200 }, (_, index) => ({ id: 'member-' + index, nickname: 'Member ' + index, role: 'other', created_at: '2026-01-01T00:00:00Z', last_seen_at: null, last_day: null, stats_days: 0 }));
  try {
    (pool as any).query = async (sql: string) => {
      if (sql.includes('COUNT(*)::int members FROM leaderboard_members')) return { rows: [{ members: 260 }] };
      if (sql.includes('SELECT m.id,m.nickname,m.role,m.created_at')) return { rows: capped };
      if (sql.includes('::int recorded')) return { rows: [{ recorded: 40 }] };
      throw new Error('unexpected query ' + sql);
    };
    const app = buildApp();
    const response = await app.inject({ method: 'GET', url: `/admin/api/overview/sync/${day}`, headers: env.headers });
    assert.equal(response.statusCode, 200);
    const body = response.json();
    assert.equal(body.members, 260);
    assert.equal(body.recorded, 40);
    assert.equal(body.missing.length, 200);
    assert.equal(body.missing_total, 220);
    await app.close();
  } finally {
    (pool as any).query = originalQuery;
    env.restore();
  }
});

test('admin invitations accept a permanent or finite validity and reject coerced values', async () => {
  const env = withAdminEnv();
  const originalConnect = pool.connect.bind(pool);
  const inserts: unknown[][] = [];
  try {
    (pool as any).connect = async () => ({
      query: async (sql: string, values: unknown[] = []) => {
        if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') return { rows: [] };
        if (sql.startsWith('INSERT INTO leaderboard_invitations')) { inserts.push(values); return { rows: [] }; }
        throw new Error(`unexpected statement ${sql}`);
      },
      release: () => {}
    });
    const app = buildApp();
    const permanent = await app.inject({ method: 'POST', url: '/admin/api/invitations', headers: env.headers, payload: { max_uses: 1, valid_days: 'permanent', count: 1 } });
    assert.equal(permanent.statusCode, 201);
    assert.equal(inserts[0][3], null);
    const finite = await app.inject({ method: 'POST', url: '/admin/api/invitations', headers: env.headers, payload: { max_uses: 1, valid_days: 30, count: 1 } });
    assert.equal(finite.statusCode, 201);
    assert.equal(inserts[1][3], 30);
    for (const valid_days of ['30', true, [30], 0, 1.5, 3651]) {
      const rejected = await app.inject({ method: 'POST', url: '/admin/api/invitations', headers: env.headers, payload: { max_uses: 1, valid_days, count: 1 } });
      assert.equal(rejected.statusCode, 400, String(valid_days));
      assert.equal((rejected.json() as { error?: { code?: string } }).error?.code, 'invalid_request', String(valid_days));
    }
    assert.equal(inserts.length, 2);
    await app.close();
  } finally {
    (pool as any).connect = originalConnect;
    env.restore();
  }
});

test('admin member detail accepts a custom date range and rejects spans over 90 days', async () => {
  const env = withAdminEnv();
  const originalQuery = pool.query.bind(pool);
  const memberId = '11111111-1111-4111-8111-111111111111';
  let statsValues: unknown[] = [];
  try {
    (pool as any).query = async (sql: string, values: unknown[] = []) => {
      if (sql.includes('SELECT id,nickname,role,activity_visible')) return { rows: [{ id: memberId, nickname: 'Luo', role: 'other', activity_visible: false, created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z', invitation_id: null, has_avatar: false, recovery_codes: 0 }] };
      if (sql.includes('AND day BETWEEN')) { statsValues = values; return { rows: [] }; }
      if (sql.includes('FROM leaderboard_devices')) return { rows: [] };
      if (sql.includes('COALESCE(SUM(keyboard)')) return { rows: [{ keyboard: '0', mouse: '0', first_day: null, last_day: null, stats_days: 0 }] };
      throw new Error('unexpected query ' + sql);
    };
    const app = buildApp();
    const start = shanghaiDate(-40), end = shanghaiDate(-2);
    const response = await app.inject({ method: 'GET', url: `/admin/api/members/${memberId}?start=${start}&end=${end}`, headers: env.headers });
    assert.equal(response.statusCode, 200);
    assert.equal(response.json().start_day, start);
    assert.equal(response.json().end_day, end);
    assert.equal(statsValues[0], memberId);
    assert.equal(statsValues[1], start);
    assert.equal(statsValues[2], end);
    const tooWide = await app.inject({ method: 'GET', url: `/admin/api/members/${memberId}?start=${shanghaiDate(-200)}&end=${shanghaiDate(0)}`, headers: env.headers });
    assert.equal(tooWide.statusCode, 400);
    assert.equal(tooWide.json().error.code, 'invalid_range');
    await app.close();
  } finally {
    (pool as any).query = originalQuery;
    env.restore();
  }
});

test('admin daily rewrite stores exact values and rejects impossible dates', async () => {
  const env = withAdminEnv();
  const originalQuery = pool.query.bind(pool);
  const statements: { sql: string; values: unknown[] }[] = [];
  try {
    (pool as any).query = async (sql: string, values: unknown[] = []) => {
      statements.push({ sql, values });
      if (sql.includes('SELECT id FROM leaderboard_members WHERE id=$1')) return { rows: [{ id: values[0] }] };
      if (sql.includes('INSERT INTO leaderboard_daily_stats')) return { rows: [] };
      throw new Error(`unexpected query ${sql}`);
    };
    const app = buildApp();
    const memberId = '11111111-1111-4111-8111-111111111111';
    const written = await app.inject({ method: 'PUT', url: `/admin/api/members/${memberId}/days/2026-01-05`, headers: env.headers, payload: { keyboard: 4321, mouse: 99 } });
    assert.equal(written.statusCode, 200);
    const insert = statements.find(item => item.sql.includes('INSERT INTO leaderboard_daily_stats'));
    assert.deepEqual(insert?.values, [memberId, '2026-01-05', 4321, 99]);
    const badDate = await app.inject({ method: 'PUT', url: `/admin/api/members/${memberId}/days/2026-02-31`, headers: env.headers, payload: { keyboard: 1, mouse: 1 } });
    assert.equal(badDate.statusCode, 400);
    assert.equal(badDate.json().error.code, 'invalid_date');
    const tooLarge = await app.inject({ method: 'PUT', url: `/admin/api/members/${memberId}/days/2026-01-05`, headers: env.headers, payload: { keyboard: 5_000_001, mouse: 1 } });
    assert.equal(tooLarge.statusCode, 400);
    await app.close();
  } finally {
    (pool as any).query = originalQuery;
    env.restore();
  }
});

test('admin merge takes the larger day, deletes the duplicate, and refuses a nickname mismatch', async () => {
  const env = withAdminEnv();
  const originalQuery = pool.query.bind(pool);
  const originalConnect = (pool as any).connect;
  const today = shanghaiDate(0), stale = shanghaiDate(-90);
  const target = { id: '11111111-1111-4111-8111-111111111111', nickname: 'Luo', avatar_file: null, invitation_id: 'inv-target' };
  const source = { id: '22222222-2222-4222-8222-222222222222', nickname: 'Luo-old', avatar_file: null, invitation_id: 'inv-source' };
  try {
    (pool as any).query = async (sql: string, values: unknown[] = []) => {
      if (sql.includes('SELECT day::text AS day,keyboard,mouse FROM leaderboard_daily_stats WHERE member_id=$1 AND day BETWEEN')) return { rows: [{ day: today, keyboard: '10', mouse: '5' }] };
      if (sql.includes('SELECT day::text AS day,keyboard,mouse FROM leaderboard_daily_stats WHERE member_id=$1')) return { rows: [{ day: today, keyboard: '40', mouse: '1' }, { day: stale, keyboard: '7', mouse: '2' }] };
      if (sql.includes('COUNT(*)::int AS days')) return { rows: [{ days: 2, keyboard: '47', mouse: '3' }] };
      if (sql.includes('SELECT id,nickname FROM leaderboard_members WHERE id=ANY($1)')) return { rows: [target, source] };
      throw new Error(`unexpected query ${sql}`);
    };
    const app = buildApp({ removeFile: async () => {} });
    const preview = await app.inject({ method: 'GET', url: `/admin/api/members/${target.id}/merge-preview?source_id=${source.id}`, headers: env.headers });
    assert.equal(preview.statusCode, 200);
    const plan = preview.json();
    assert.equal(plan.source_older_days, 1);
    assert.equal(plan.days.length, 1);
    const overlapping = plan.days[0];
    assert.equal(overlapping.result_keyboard, 40);
    assert.equal(overlapping.result_mouse, 5);
    assert.equal(overlapping.overlap, true);

    const executed: string[] = [];
    let mergedRowCount = 2;
    (pool as any).connect = async () => ({
      query: async (sql: string, values: unknown[] = []) => {
        executed.push(sql.startsWith('INSERT INTO leaderboard_daily_stats') ? 'MOVE' : sql);
        if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') return { rows: [] };
        if (sql.includes('FOR UPDATE')) return { rows: [target, source] };
        if (sql.startsWith('INSERT INTO leaderboard_daily_stats')) return { rows: [], rowCount: mergedRowCount };
        if (sql.startsWith('DELETE FROM leaderboard_members')) return { rows: [], rowCount: 1 };
        if (sql.startsWith('UPDATE leaderboard_invitations')) { assert.deepEqual(values, ['inv-source']); return { rows: [] }; }
        throw new Error(`unexpected statement ${sql}`);
      },
      release: () => {}
    });
    const mismatched = await app.inject({ method: 'POST', url: `/admin/api/members/${target.id}/merge`, headers: env.headers, payload: { source_id: source.id, confirm: 'someone else' } });
    assert.equal(mismatched.statusCode, 400);
    assert.equal(mismatched.json().error.code, 'confirm_mismatch');
    assert.equal(executed.includes('ROLLBACK'), true);
    executed.length = 0;
    const merged = await app.inject({ method: 'POST', url: `/admin/api/members/${target.id}/merge`, headers: env.headers, payload: { source_id: source.id, confirm: 'Luo-old' } });
    assert.equal(merged.statusCode, 200);
    assert.equal(merged.json().merged_days, 2);
    assert.deepEqual(executed.filter(step => step !== 'BEGIN' && step !== 'COMMIT'), ['SELECT id,nickname,avatar_file,invitation_id FROM leaderboard_members WHERE id=ANY($1) ORDER BY id FOR UPDATE', 'MOVE', 'DELETE FROM leaderboard_members WHERE id=$1', 'UPDATE leaderboard_invitations SET uses=GREATEST(0,uses-1) WHERE id=$1']);
    const crossOrigin = await app.inject({ method: 'POST', url: `/admin/api/members/${target.id}/merge`, headers: { cookie: env.headers.cookie, origin: 'https://evil.example' }, payload: { source_id: source.id, confirm: 'Luo-old' } });
    assert.equal(crossOrigin.statusCode, 403);
    await app.close();

    const shared = { ...source, invitation_id: 'inv-target' };
    const released: unknown[] = [];
    (pool as any).connect = async () => ({
      query: async (sql: string, values: unknown[] = []) => {
        if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') return { rows: [] };
        if (sql.includes('FOR UPDATE')) return { rows: [target, shared] };
        if (sql.startsWith('INSERT INTO leaderboard_daily_stats')) return { rows: [], rowCount: 1 };
        if (sql.startsWith('DELETE FROM leaderboard_members')) return { rows: [], rowCount: 1 };
        if (sql.startsWith('UPDATE leaderboard_invitations')) { released.push(...values); return { rows: [] }; }
        throw new Error(`unexpected statement ${sql}`);
      },
      release: () => {}
    });
    const sharedApp = buildApp({ removeFile: async () => {} });
    const sharedMerge = await sharedApp.inject({ method: 'POST', url: `/admin/api/members/${target.id}/merge`, headers: env.headers, payload: { source_id: source.id, confirm: 'Luo-old' } });
    assert.equal(sharedMerge.statusCode, 200);
    assert.deepEqual(released, ['inv-target']);
    await sharedApp.close();
  } finally {
    (pool as any).query = originalQuery;
    (pool as any).connect = originalConnect;
    env.restore();
  }
});
