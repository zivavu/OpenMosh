import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import {
	collection,
	collectionGroup,
	deleteDoc,
	doc,
	getDoc,
	getDocs,
	limit,
	orderBy,
	query,
	serverTimestamp,
	setDoc,
	updateDoc,
	where,
	writeBatch,
	type Firestore,
} from 'firebase/firestore';
import { afterAll, beforeAll, beforeEach, describe, test } from 'bun:test';
import { readFileSync } from 'node:fs';

let env: RulesTestEnvironment;
let ann: Firestore;
let bob: Firestore;
let guest: Firestore;

beforeAll(async () => {
	env = await initializeTestEnvironment({
		projectId: 'demo-openmosh',
		firestore: { rules: readFileSync(`${import.meta.dir}/firestore.rules`, 'utf8') },
	});
	ann = env.authenticatedContext('ann').firestore() as unknown as Firestore;
	bob = env.authenticatedContext('bob').firestore() as unknown as Firestore;
	guest = env.unauthenticatedContext().firestore() as unknown as Firestore;
});
beforeEach(() => env.clearFirestore());
afterAll(() => env?.cleanup());

const asAdmin = (work: (db: Firestore) => Promise<unknown>) =>
	env.withSecurityRulesDisabled(async (context) => {
		await work(context.firestore() as unknown as Firestore);
	});

function claim(db: Firestore, uid: string, nickname: string, old?: string) {
	const batch = writeBatch(db);
	if (old) batch.delete(doc(db, 'nicknames', old.toLowerCase()));
	batch.set(doc(db, 'nicknames', nickname.toLowerCase()), { uid });
	batch.set(doc(db, 'users', uid), { nickname, agreedAt: serverTimestamp() });
	return batch.commit();
}

const preset = (over: object = {}) => ({
	name: 'Rust',
	effects: '[]',
	author: null as string | null,
	public: false,
	publishedAt: null as unknown,
	updatedAt: serverTimestamp(),
	...over,
});
const publicPreset = (author: string, over: object = {}) =>
	preset({ author, public: true, publishedAt: serverTimestamp(), ...over });
const presetDoc = (db: Firestore, uid: string, id = 'p1') => doc(db, 'users', uid, 'presets', id);
const feed = (db: Firestore, size: number) =>
	query(collectionGroup(db, 'presets'), where('public', '==', true), orderBy('publishedAt', 'desc'), limit(size));

describe('nicknames', () => {
	test('are claimed once, whatever their case', async () => {
		await assertSucceeds(claim(ann, 'ann', 'Glitchy'));
		await assertFails(claim(bob, 'bob', 'gLITCHY'));
	});
	test('need the claim and the user together', async () => {
		await assertFails(setDoc(doc(ann, 'nicknames', 'glitchy'), { uid: 'ann' }));
		await assertFails(setDoc(doc(ann, 'users', 'ann'), { nickname: 'Glitchy', agreedAt: serverTimestamp() }));
	});
	test("can't be claimed for someone else", async () => {
		await assertFails(claim(bob, 'ann', 'Glitchy'));
	});
	test.each(['ab', 'has space', 'Łukasz', 'a'.repeat(21), 'OpenMosh'])('refuse %p', async (name) => {
		await assertFails(claim(ann, 'ann', name));
	});
	test('change only when the old one is let go', async () => {
		await claim(ann, 'ann', 'Glitchy');
		await assertFails(claim(ann, 'ann', 'Moshy'));
		await assertSucceeds(claim(ann, 'ann', 'Moshy', 'Glitchy'));
		await assertSucceeds(claim(bob, 'bob', 'Glitchy'));
	});
	test('can change case without a new claim', async () => {
		await claim(ann, 'ann', 'Glitchy');
		await assertSucceeds(updateDoc(doc(ann, 'users', 'ann'), { nickname: 'GLITCHY' }));
	});
	test("can't be dropped while in use, or by others", async () => {
		await claim(ann, 'ann', 'Glitchy');
		await assertFails(deleteDoc(doc(ann, 'nicknames', 'glitchy')));
		await assertFails(deleteDoc(doc(bob, 'nicknames', 'glitchy')));
		await assertFails(getDocs(collection(bob, 'nicknames')));
	});
	test("a user's record is theirs alone", async () => {
		await claim(ann, 'ann', 'Glitchy');
		await assertSucceeds(getDoc(doc(ann, 'users', 'ann')));
		await assertFails(getDoc(doc(bob, 'users', 'ann')));
		await assertFails(updateDoc(doc(ann, 'users', 'ann'), { admin: true }));
	});
});

describe('private presets', () => {
	test('need no nickname', async () => {
		await assertSucceeds(setDoc(presetDoc(ann, 'ann'), preset()));
	});
	test('are read and written by their owner only', async () => {
		await setDoc(presetDoc(ann, 'ann'), preset());
		await assertSucceeds(getDocs(collection(ann, 'users', 'ann', 'presets')));
		await assertFails(getDoc(presetDoc(bob, 'ann')));
		await assertFails(getDoc(presetDoc(guest, 'ann')));
		await assertFails(getDocs(collection(bob, 'users', 'ann', 'presets')));
		await assertFails(setDoc(presetDoc(bob, 'ann'), preset()));
		await assertFails(deleteDoc(presetDoc(bob, 'ann')));
		await assertFails(setDoc(presetDoc(guest, 'guest'), preset()));
	});
	test.each([
		{ name: '' },
		{ name: 'x'.repeat(41) },
		{ effects: 'x'.repeat(60001) },
		{ effects: [] },
		{ extra: 1 },
		{ updatedAt: new Date(0) },
		{ takenDown: false },
		{ publishedAt: serverTimestamp() },
	])('refuse %p', async (over) => {
		await assertFails(setDoc(presetDoc(ann, 'ann'), preset(over)));
	});
});

describe('public presets', () => {
	test('need a nickname, and carry it', async () => {
		await assertFails(setDoc(presetDoc(ann, 'ann'), publicPreset('Glitchy')));
		await claim(ann, 'ann', 'Glitchy');
		await assertFails(setDoc(presetDoc(ann, 'ann'), publicPreset('Bob')));
		await assertSucceeds(setDoc(presetDoc(ann, 'ann'), publicPreset('Glitchy')));
	});
	test('are read by anyone until made private', async () => {
		await claim(ann, 'ann', 'Glitchy');
		await setDoc(presetDoc(ann, 'ann'), publicPreset('Glitchy'));
		await assertSucceeds(getDoc(presetDoc(guest, 'ann')));
		await assertSucceeds(getDocs(feed(guest, 30)));
		await assertFails(setDoc(presetDoc(bob, 'ann'), publicPreset('Glitchy')));
		await assertSucceeds(setDoc(presetDoc(ann, 'ann'), preset(), { merge: true }));
		await assertFails(getDoc(presetDoc(guest, 'ann')));
	});
	test('are listed in small pages, and only as public', async () => {
		await assertFails(getDocs(feed(guest, 31)));
		await assertFails(getDocs(query(collectionGroup(guest, 'presets'), limit(10))));
	});
	test('keep their place when edited', async () => {
		await claim(ann, 'ann', 'Glitchy');
		await setDoc(presetDoc(ann, 'ann'), publicPreset('Glitchy'));
		await assertSucceeds(updateDoc(presetDoc(ann, 'ann'), { name: 'Dust', updatedAt: serverTimestamp() }));
		await assertFails(updateDoc(presetDoc(ann, 'ann'), { publishedAt: serverTimestamp(), updatedAt: serverTimestamp() }));
	});
	test('follow a rename in the same write', async () => {
		await claim(ann, 'ann', 'Glitchy');
		await setDoc(presetDoc(ann, 'ann'), publicPreset('Glitchy'));
		const batch = writeBatch(ann);
		batch.delete(doc(ann, 'nicknames', 'glitchy'));
		batch.set(doc(ann, 'nicknames', 'moshy'), { uid: 'ann' });
		batch.update(doc(ann, 'users', 'ann'), { nickname: 'Moshy' });
		batch.update(presetDoc(ann, 'ann'), { author: 'Moshy', updatedAt: serverTimestamp() });
		await assertSucceeds(batch.commit());
	});
	test("stay down once they're taken down", async () => {
		await claim(ann, 'ann', 'Glitchy');
		await setDoc(presetDoc(ann, 'ann'), publicPreset('Glitchy'));
		await asAdmin((db) => updateDoc(presetDoc(db, 'ann'), { public: false, publishedAt: null, takenDown: true }));
		await assertFails(getDoc(presetDoc(guest, 'ann')));
		await assertFails(setDoc(presetDoc(ann, 'ann'), publicPreset('Glitchy'), { merge: true }));
		await assertFails(setDoc(presetDoc(ann, 'ann'), publicPreset('Glitchy', { takenDown: false })));
		await assertSucceeds(updateDoc(presetDoc(ann, 'ann'), { name: 'Dust', updatedAt: serverTimestamp() }));
	});
});

describe('reports', () => {
	const report = (over: object = {}) => ({
		reporter: 'bob',
		owner: 'ann',
		presetId: 'p1',
		nickname: 'Glitchy',
		name: 'Rust',
		reason: 'spam',
		createdAt: serverTimestamp(),
		...over,
	});
	test('are filed once each, under your own name', async () => {
		const at = doc(bob, 'reports', 'bob_ann_p1');
		await assertSucceeds(setDoc(at, report()));
		await assertFails(setDoc(at, report({ reason: 'other' })));
		await assertFails(setDoc(doc(bob, 'reports', 'again'), report()));
		await assertFails(setDoc(doc(ann, 'reports', 'bob_ann_p2'), report({ presetId: 'p2' })));
		await assertFails(setDoc(doc(bob, 'reports', 'bob_ann_p3'), report({ presetId: 'p3', reason: 'because' })));
	});
	test('are hidden from everyone but the reporter', async () => {
		await assertSucceeds(getDoc(doc(bob, 'reports', 'bob_ann_p1')));
		await setDoc(doc(bob, 'reports', 'bob_ann_p1'), report());
		await assertFails(getDoc(doc(ann, 'reports', 'bob_ann_p1')));
		await assertSucceeds(getDocs(query(collection(bob, 'reports'), where('reporter', '==', 'bob'))));
		await assertSucceeds(deleteDoc(doc(bob, 'reports', 'bob_ann_p1')));
	});
});

test('an account can be cleared in one go', async () => {
	await claim(ann, 'ann', 'Glitchy');
	await setDoc(presetDoc(ann, 'ann'), publicPreset('Glitchy'));
	const batch = writeBatch(ann);
	batch.delete(presetDoc(ann, 'ann'));
	batch.delete(doc(ann, 'nicknames', 'glitchy'));
	batch.delete(doc(ann, 'users', 'ann'));
	await assertSucceeds(batch.commit());
	await assertSucceeds(claim(bob, 'bob', 'Glitchy'));
});
