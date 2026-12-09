/** The IndexedDB plumbing every store module was spelling out by hand: a request
 * as a promise, a transaction that resolves once it commits, and simpleStore. */

export function request<T>(req: IDBRequest<T>): Promise<T> {
	return new Promise((resolve, reject) => {
		req.onsuccess = () => resolve(req.result);
		req.onerror = () => reject(req.error);
	});
}

/** Run `body` inside one transaction and resolve with what it returned once committed. */
export function transact<T>(
	db: IDBDatabase,
	stores: string | string[],
	mode: IDBTransactionMode,
	body: (tx: IDBTransaction) => T | Promise<T>,
): Promise<T> {
	return new Promise((resolve, reject) => {
		const tx = db.transaction(stores, mode);
		let result: T | Promise<T>;
		try {
			result = body(tx);
		} catch (err) {
			tx.abort();
			reject(err);
			return;
		}
		// A failed request aborts the transaction too; catching it here keeps
		// the request's own error and stops it surfacing as unhandled.
		Promise.resolve(result).catch(reject);
		tx.oncomplete = () => resolve(result);
		// While a failed request's error bubbles up, tx.error is still null; the
		// request carries the cause.
		tx.onerror = (e) =>
			reject(
				tx.error ??
					(e.target as IDBRequest | null)?.error ??
					new Error("IndexedDB request failed"),
			);
		tx.onabort = () =>
			reject(tx.error ?? new DOMException("Transaction aborted", "AbortError"));
	});
}

/** A database holding a single object store keyed by `id`, reusing one open handle. */
export function simpleStore(dbName: string, storeName: string, version = 1) {
	let dbPromise: Promise<IDBDatabase> | null = null;

	function open(): Promise<IDBDatabase> {
		if (dbPromise) return dbPromise;
		const req = indexedDB.open(dbName, version);
		req.onupgradeneeded = () => {
			if (!req.result.objectStoreNames.contains(storeName)) {
				req.result.createObjectStore(storeName, { keyPath: "id" });
			}
		};
		const pending = request(req).then(
			(db) => {
				db.onversionchange = () => {
					db.close();
					if (dbPromise === pending) dbPromise = null;
				};
				db.onclose = () => {
					if (dbPromise === pending) dbPromise = null;
				};
				return db;
			},
			(err) => {
				if (dbPromise === pending) dbPromise = null;
				throw err;
			},
		);
		dbPromise = pending;
		return pending;
	}

	async function run<T>(
		mode: IDBTransactionMode,
		body: (store: IDBObjectStore) => T | Promise<T>,
	): Promise<T> {
		const db = await open();
		try {
			return await transact(db, storeName, mode, (tx) =>
				body(tx.objectStore(storeName)),
			);
		} catch (err) {
			if (err instanceof DOMException && err.name === "InvalidStateError") {
				dbPromise = null;
				const retry = await open();
				return await transact(retry, storeName, mode, (tx) =>
					body(tx.objectStore(storeName)),
				);
			}
			throw err;
		}
	}

	return {
		getAll: <T>() =>
			run("readonly", (s) => request(s.getAll() as IDBRequest<T[]>)),
		get: <T>(id: string) =>
			run("readonly", (s) => request(s.get(id) as IDBRequest<T | undefined>)),
		put: (value: unknown) =>
			run("readwrite", (s) => {
				s.put(value);
			}),
		delete: (id: string) =>
			run("readwrite", (s) => {
				s.delete(id);
			}),
		clear: () =>
			run("readwrite", (s) => {
				s.clear();
			}),
		run,
	};
}
