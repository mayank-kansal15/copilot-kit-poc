import type pg from "pg";
import { newDb } from "pg-mem";

// A fresh in-memory Postgres (pg-mem) for tests: no server needed.
export const memoryPool = (): pg.Pool => new (newDb().adapters.createPg().Pool)() as pg.Pool;
