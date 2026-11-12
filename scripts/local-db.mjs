// Runs a real PostgreSQL server for local development, without Docker.
// Data lives in ./.pgdata (git-ignored). Leave this running in its own
// terminal while you use `pnpm dev`; Ctrl+C stops it cleanly.
//
//   pnpm db:local
//
// Connection string (already in .env.example):
//   postgresql://postgres:postgres@127.0.0.1:5433/lookaround

import EmbeddedPostgres from "embedded-postgres";
import { existsSync } from "node:fs";
import { join } from "node:path";

const DB_NAME = "lookaround";
const databaseDir = join(process.cwd(), ".pgdata");
const port = Number(process.env.LOCAL_DB_PORT ?? 5433);

const pg = new EmbeddedPostgres({
  databaseDir,
  user: "postgres",
  password: "postgres",
  port,
  persistent: true,
  // Windows would otherwise default to the WIN1252 code page, which can't store emoji.
  initdbFlags: ["--encoding=UTF8", "--locale=C"],
  onLog: () => {},
});

if (!existsSync(join(databaseDir, "PG_VERSION"))) {
  console.log("Initialising a new local database in .pgdata …");
  await pg.initialise();
}

await pg.start();

const client = pg.getPgClient("postgres", "127.0.0.1");
await client.connect();
const { rowCount } = await client.query("SELECT 1 FROM pg_database WHERE datname = $1", [DB_NAME]);
if (!rowCount) {
  // template0 + explicit UTF8 so this works even on a cluster created with another encoding.
  await client.query(`CREATE DATABASE ${DB_NAME} ENCODING 'UTF8' LC_COLLATE 'C' LC_CTYPE 'C' TEMPLATE template0`);
  console.log(`Created database ${DB_NAME} (UTF8).`);
}
await client.end();

console.log(`Postgres is running on 127.0.0.1:${port}. Press Ctrl+C to stop.`);

const stop = async () => {
  await pg.stop();
  process.exit(0);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
