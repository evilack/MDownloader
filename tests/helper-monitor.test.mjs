import assert from 'node:assert/strict';
import {test} from 'node:test';
import {RefreshHelperForDownload} from '../extension/lib/helper-monitor.js';

function UseSettings(t, Saved)
{
	const Sent = [];
	globalThis.chrome = {
		storage: {local: {get: async () => Saved, remove: async () => {}}},
		permissions: {contains: async () => true},
		runtime: {connectNative()
		{
			let Reply;
			return {onMessage: {addListener: Callback => { Reply = Callback; }}, onDisconnect: {addListener() {}},
				postMessage(Message) { Sent.push(Message); queueMicrotask(() => Reply({ok: false})); }, disconnect() {}};
		}},
	};
	t.after(() => delete globalThis.chrome);
	return Sent;
}

test('a configured but disabled caption engine does not gate normal downloads on a native ping', async t =>
{
	const Sent = UseSettings(t, {localCaptions: {enabled: false, engine: 'whisper.cpp'}});
	await RefreshHelperForDownload();
	assert.deepEqual(Sent, []);
});

test('a per-download caption override determines whether the download needs the helper', async t =>
{
	const Sent = UseSettings(t, {localCaptions: {enabled: true, engine: 'whisper.cpp'}});
	await RefreshHelperForDownload('off');
	assert.deepEqual(Sent, []);
	await RefreshHelperForDownload('on');
	assert.deepEqual(Sent, [{action: 'ping'}]);
});

test('a chosen folder keeps the helper removal check even when captions are off', async t =>
{
	const Sent = UseSettings(t, {pickedDownloadFolder: '12345678-1234-1234-1234-123456789abc'});
	await RefreshHelperForDownload('off');
	assert.deepEqual(Sent, [{action: 'ping'}]);
});
