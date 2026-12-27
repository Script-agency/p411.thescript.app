#!/usr/bin/env node
/**
 * QA-01 local E2E fixtures helper.
 *
 * Usage (inside apps/api, with DATABASE_URL in environment):
 *   node scripts/e2e-seed.mjs make-admin <email>
 *   node scripts/e2e-seed.mjs expire-reset <email>
 *   node scripts/e2e-seed.mjs cleanup <email-prefix>
 *
 * Works only against a directly reachable PostgreSQL database (local dev/CI).
 * On a remote stage use E2E_ADMIN_EMAIL/E2E_ADMIN_PASSWORD and the invalid
 * reset token fallback instead.
 */
import pg from 'pg';

const { Client } = pg;

const [action, email] = process.argv.slice(2);

async function main() {
  if (!action || !email) {
    console.error('Usage: e2e-seed.mjs <make-admin|expire-reset|cleanup> <email-or-prefix>');
    process.exit(2);
  }

  if (!process.env.DATABASE_URL) {
    console.error('DATABASE_URL is required for e2e-seed');
    process.exit(2);
  }

  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();

  try {
    if (action === 'make-admin') {
      const result = await client.query(
        `UPDATE users
            SET global_role = 'admin',
                status = 'active',
                email_verified_at = COALESCE(email_verified_at, now()),
                updated_at = now()
          WHERE lower(email) = lower($1)
      RETURNING id, email, global_role, status`,
        [email],
      );

      if (result.rowCount === 0) {
        throw new Error(`User not found: ${email}`);
      }

      console.log(JSON.stringify(result.rows[0]));
      return;
    }

    if (action === 'expire-reset') {
      const result = await client.query(
        `UPDATE password_reset_tokens
            SET expires_at = now() - interval '1 minute'
          WHERE used_at IS NULL
            AND user_id = (SELECT id FROM users WHERE lower(email) = lower($1))
      RETURNING id`,
        [email],
      );

      console.log(JSON.stringify({ email, expired: result.rowCount ?? 0 }));
      return;
    }

    if (action === 'cleanup') {
      const pattern = `${email}%`;
      const users = await client.query('SELECT id FROM users WHERE lower(email) LIKE lower($1)', [
        pattern,
      ]);
      const ids = users.rows.map((row) => row.id);

      if (ids.length === 0) {
        console.log(JSON.stringify({ deletedUsers: 0 }));
        return;
      }

      await client.query('DELETE FROM entries WHERE author_id = ANY($1::uuid[])', [ids]);
      const deleted = await client.query(
        'DELETE FROM users WHERE id = ANY($1::uuid[]) RETURNING id',
        [ids],
      );
      console.log(JSON.stringify({ deletedUsers: deleted.rowCount ?? 0 }));
      return;
    }

    throw new Error(`Unknown action: ${action}`);
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
