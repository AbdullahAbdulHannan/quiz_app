// Runs the real migrations on PGlite (Postgres compiled to WASM) with the bits of Supabase they rely on:
// the anon / authenticated / service_role roles, auth.users and auth.uid(). Used by the SQL tests and by
// fake-supabase.mjs (the local stand-in for the browser walkthrough).
import { PGlite } from '@electric-sql/pglite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const migrationsDir = path.join(here, '..', 'migrations');

const SUPABASE_STUB = `
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create schema auth;
create table auth.users (
  id uuid primary key default gen_random_uuid(),
  email text unique,
  raw_user_meta_data jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create function auth.uid() returns uuid language sql stable as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim.sub', true), ''),
    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')
  )::uuid
$$;
grant usage on schema public to anon, authenticated, service_role;
-- Supabase hands every new table and function in public to its API roles; the migrations must take that away.
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
`;

export async function makeDb({ seed = false } = {}) {
  const db = new PGlite();
  await db.exec(SUPABASE_STUB);
  for (const f of fs.readdirSync(migrationsDir).filter((x) => x.endsWith('.sql')).sort()) {
    await db.exec(fs.readFileSync(path.join(migrationsDir, f), 'utf8'));
  }
  if (seed) await db.exec(fs.readFileSync(path.join(here, '..', 'seed.sql'), 'utf8'));
  return db;
}

const fnInfo = new Map();
export async function describeFn(db, name) {
  if (fnInfo.has(name)) return fnInfo.get(name);
  const r = await db.query(
    `select p.proargnames as names, p.proargtypes::oid[]::regtype[]::text[] as types, p.pronargs as n,
            p.prorettype::regtype::text as ret
     from pg_proc p join pg_namespace s on s.oid = p.pronamespace
     where s.nspname = 'public' and p.proname = $1`,
    [name]
  );
  if (r.rows.length === 0) throw Object.assign(new Error(`function ${name} does not exist`), { code: '42883' });
  const info = { names: r.rows[0].names ?? [], types: r.rows[0].types ?? [], ret: r.rows[0].ret };
  fnInfo.set(name, info);
  return info;
}

// Calls public.<fn>(args) the way PostgREST does: as a given role, with a JWT subject.
// who: a user id (authenticated), 'anon', 'service', or null (superuser, for test setup only).
export async function rpc(db, who, fn, args = {}) {
  const info = await describeFn(db, fn);
  const keys = Object.keys(args).filter((k) => info.names.includes(k));
  const params = keys.map((k) => {
    const v = args[k];
    const type = info.types[info.names.indexOf(k)];
    return type === 'jsonb' || type === 'json' ? JSON.stringify(v) : v;
  });
  const call = keys.map((k, i) => `${k} => $${i + 1}::${info.types[info.names.indexOf(k)]}`).join(', ');
  const sql = `select public.${fn}(${call}) as r`;
  try {
    if (who === 'anon') await db.exec('set role anon');
    else if (who === 'service') await db.exec('set role service_role');
    else if (who) await db.exec('set role authenticated');
    if (who && who !== 'anon' && who !== 'service')
      await db.query(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify({ sub: who, role: 'authenticated' })]);
    else await db.query(`select set_config('request.jwt.claims', '', false)`);
    const r = await db.query(sql, params);
    return r.rows[0].r;
  } finally {
    await db.exec('reset role');
  }
}

export async function addUser(db, email, name) {
  const r = await db.query(
    `insert into auth.users (email, raw_user_meta_data) values ($1, $2::jsonb) returning id`,
    [email, JSON.stringify({ name })]
  );
  return r.rows[0].id;
}
