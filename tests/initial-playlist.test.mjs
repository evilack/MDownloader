import {test} from 'node:test';
import assert from 'node:assert/strict';
import {runInNewContext} from 'node:vm';
import {FindMedia} from '../extension/detection.js';

test('a scan waits for a loading Blob playlist while badge discovery stays immediate', async T =>
{
	const Page = 'https://example.test/video';
	const Url = 'https://cdn.test/video/index.m3u8';
	const Entries = [];
	const Player = {currentSrc: 'blob:' + Page, readyState: 0, closest: () => null,
		hasAttribute: () => false, querySelectorAll: () => []};
	const Document = {querySelector: () => Player, querySelectorAll: Selector => Selector.includes('iframe') ? [] : [Player]};
	const Window = {document: Document, length: 0, performance: {timeOrigin: 1, getEntriesByType: () => Entries}};
	let Disconnected = 0;
	class Observer
	{
		constructor(Callback) { this.notify = Callback; }
		observe()
		{
			for (const Status of [404, 200])
			{
				const Entry = {name: Url, responseStatus: Status, initiatorType: 'xmlhttprequest'};
				Entries.push(Entry);
				this.notify({getEntries: () => [Entry]});
			}
		}
		disconnect() { Disconnected++; }
	}
	globalThis.chrome = {storage: {session: {get: async () => ({})}}, scripting: {
		executeScript: async ({func: Func, args: Args}) => [{documentId: 'doc', result: Func?.name === 'CollectVideos'
			? await runInNewContext('(' + Func.toString() + ')(...args)', {...Window, window: Window, location: {href: Page},
				args: Args, PerformanceObserver: Observer, setTimeout, clearTimeout}) : null}],
	}};
	T.after(() => { delete globalThis.chrome; });
	assert.equal((await FindMedia(42)).items.length, 0);
	assert.equal(Disconnected, 0);
	assert.deepEqual((await FindMedia(42, 3000)).items.map(Item => Item.url), [Url]);
	assert.equal(Disconnected, 1);
});
