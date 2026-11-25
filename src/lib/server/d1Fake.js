/**
 * A stand-in for a D1 database, for tests and for scripts that want D1's SQL without Cloudflare. It is NOT used by the
 * app. It runs the real thing underneath: SQLite (node:sqlite, built into Node 24), with the schema from
 * migrations/0001_stats.sql, so a query means what it means on D1: the same ON CONFLICT handling, the same
 * binary string order for ranges, the same `meta.changes` after a write that changed nothing.
 *
 * It copies the D1 behaviours a Worker can trip over:
 *  - the same calls (prepare().bind() with first / run / all, and batch, which is one transaction);
 *  - rows are plain objects, and an `undefined` bound value is an error (D1 refuses it);
 *  - at most 100 bound values in one statement (D1's limit);
 *  - a budget of queries per invocation: every first / run / all and every batch counts as ONE, and when the budget
 *    is used up the next one fails (D1: "Too many API requests by single worker invocation", 50 on the Free plan);
 *  - every call takes a turn of the event loop, so concurrent writers really interleave between a read and a write
 *    (SQLite itself runs one statement at a time, like D1's single database).
 */
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';

const SCHEMA = readFileSync(new URL('../../../migrations/0001_stats.sql', import.meta.url), 'utf8');

/** D1's cap on bound values in one statement. */
export const D1_MAX_PARAMS = 100;

/**
 * @param {{ budget?: number, delay?: () => number, onQuery?: (sql: string, args: unknown[]) => Promise<void> | void }} [options]
 *   budget: queries one "invocation" may run (see reset); delay: ms to wait inside each call (a number per call);
 *   onQuery: runs just before each statement (a test uses it to let another writer in between a read and a write)
 */
export function createD1Fake({ budget = Infinity, delay = () => 0, onQuery } = {}) {
	const sqlite = new DatabaseSync(':memory:');
	sqlite.exec(SCHEMA);
	let used = 0;
	/** @type {{ sql: string, args: unknown[] }[]} every statement that ran, in order */
	const log = [];
	let batches = 0;

	const turn = async () => {
		const ms = delay();
		await new Promise((r) => setTimeout(r, ms));
	};
	/** One query against the invocation's budget. */
	const spend = () => {
		if (++used > budget)
			throw new Error('D1_ERROR: Too many API requests by single worker invocation.');
	};
	/** @param {unknown[]} args */
	const check = (args) => {
		if (args.length > D1_MAX_PARAMS) throw new Error('D1_ERROR: too many SQL variables');
		if (args.some((a) => a === undefined))
			throw new Error("D1_TYPE_ERROR: Type 'undefined' not supported");
	};
	/** @param {string} sql @param {unknown[]} args */
	const rows = (sql, args) =>
		sqlite
			.prepare(sql)
			.all(.../** @type {any[]} */ (args))
			.map((r) => ({ ...r }));
	/** @param {string} sql @param {unknown[]} args */
	const exec = (sql, args) => {
		log.push({ sql: sql.replace(/\s+/g, ' ').trim(), args });
		const lead = sql.trimStart().slice(0, 6).toUpperCase();
		if (lead === 'SELECT') return { results: rows(sql, args), success: true, meta: { changes: 0 } };
		const r = sqlite.prepare(sql).run(.../** @type {any[]} */ (args));
		return { results: [], success: true, meta: { changes: Number(r.changes) } };
	};

	/** @param {string} sql @param {unknown[]} [args] */
	const statement = (sql, args = []) => ({
		sql,
		args,
		/** @param {...unknown} values */
		bind: (...values) => statement(sql, values),
		async first() {
			spend();
			check(args);
			await turn();
			await onQuery?.(sql, args);
			return exec(sql, args).results[0] ?? null;
		},
		async all() {
			spend();
			check(args);
			await turn();
			await onQuery?.(sql, args);
			return exec(sql, args);
		},
		async run() {
			spend();
			check(args);
			await turn();
			await onQuery?.(sql, args);
			return exec(sql, args);
		}
	});

	const db = {
		/** @param {string} sql */
		prepare: (sql) => statement(sql),
		/** @param {{ sql: string, args: unknown[] }[]} statements */
		async batch(statements) {
			spend(); // a whole batch is one query
			batches++;
			for (const s of statements) check(s.args);
			await turn();
			sqlite.exec('BEGIN');
			try {
				const out = statements.map((s) => exec(s.sql, s.args));
				sqlite.exec('COMMIT');
				return out;
			} catch (e) {
				sqlite.exec('ROLLBACK');
				throw e;
			}
		}
	};

	return {
		db,
		sqlite,
		log,
		/** Queries used since the last reset. */
		get queries() {
			return used;
		},
		/** How many db.batch() calls ran. */
		get batches() {
			return batches;
		},
		/** A new "invocation": the budget and the counters start again, the data stays. */
		reset() {
			used = 0;
			batches = 0;
			log.length = 0;
		},
		/** Every row, for a test to look at directly. */
		dump: () =>
			/** @type {{ key: string, value: string, version: number }[]} */ (
				rows('SELECT key, value, version FROM stats_kv ORDER BY key', [])
			),
		/** Run SQL straight on the data (a test writing "another ping's" change). @param {string} sql @param {unknown[]} [args] */
		raw: (sql, args = []) => sqlite.prepare(sql).run(.../** @type {any[]} */ (args))
	};
}
