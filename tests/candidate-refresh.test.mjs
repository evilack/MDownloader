import {test as Test} from 'node:test';
import Assert from 'node:assert/strict';
import {setTimeout as Delay, setImmediate as Settle} from 'node:timers/promises';
import {CreateCandidateList} from '../extension/candidate-list.js';
import {RuntimePolicy} from '../extension/lib/runtime-policy.js';
function Fixture(T, Initial = [])
{
	const Event = () => ({listeners: [], addListener(Fn)
		{
			this.listeners.push(Fn);
		}, fire(...Args)
		{
			for (const Fn of this.listeners)
			{
				Fn(...Args);
			}
		}});
	class Node
	{
		constructor()
		{
			this.children = [];
			this.events = {};
			this.values = [];
			this.disabled = false;
			this.dataset = {};
			this.classList = {toggle() {}, add: () =>
				{
				}};
		}
		set textContent(Value)
		{
			this.text = Value;
			this.values.push(Value);
		}
		get textContent()
		{
			return this.text ?? '';
		}
		append(...Nodes)
		{
			for (const node of Nodes)
			{
				if (typeof node === 'object')
				{
					node.parentElement = this;
				}
			}this.children.push(...Nodes);
		}
		before(...Nodes)
		{
			const Siblings = this.parentElement.children;
			for (const node of Nodes)
			{
				node.parentElement = this.parentElement;
			}
			Siblings.splice(Siblings.indexOf(this), 0, ...Nodes);
		}
		replaceChildren(...Nodes)
		{
			this.children = Nodes;
		}
		setAttribute()
		{
		}
		addEventListener(Type, Fn)
		{
			this.events[Type] = Fn;
		}
		querySelectorAll()
		{
			return [];
		}
	}
	const List = new Node(), Status = new Node(), Button = new Node(), Body = new Node();
	Body.append(Status, List, Button);
	globalThis.document = {hidden: false, body: Body, createElement: () => new Node(), createDocumentFragment: () => new Node(), addEventListener()
		{
		}, removeEventListener()
		{
		}};
	const Changed = Event();
	globalThis.Image = Node;
	globalThis.IntersectionObserver = class { observe() {} disconnect() {} };
	let Next = Promise.resolve({scanId: 'first', candidates: Initial});
	let DownloadResult = {ok: true, data: {state: 'started'}};
	let Scans = 0;
	const Downloads = [];
	globalThis.chrome = {tabs: {query: async() => [{id: 8, windowId: 1}], onUpdated: Event(), onActivated: Event()},
		storage: {onChanged: Changed}, downloads: {onChanged: Event(), onErased: Event()}, runtime: {sendMessage: async Message =>
			{
				if (Message.type === 'scan')
				{
					Scans++;
					return {ok: true, data: await Next};
				}
				if (Message.type === 'enqueue')
				{
					Downloads.push(Message);
					return DownloadResult;
				}
				return {ok: true, data: []};
			}}};
	const Root = {querySelector: Selector => Selector === '#candidates' ? List: Selector === '#scan' ? Button: Status};
	const View = CreateCandidateList({root: Root, mediaPreview: {isHoveringWithin: () => false, attach() {}, close()
			{
			}}});
	T.after(async() =>
	{
		View.setEnabled(false);
		await Settle();
		delete globalThis.chrome;
		delete globalThis.document;
		delete globalThis.Image;
		delete globalThis.IntersectionObserver;
	});
	View.setEnabled(true);
	return {Status, Button, List, Downloads, Changed, set next(Result) { Next = Result; },
		set downloadResult(Result) { DownloadResult = Result; }, get scans() { return Scans; }};
}

Test('keeps the settled empty state visible during background scans and avoids repeat announcements', async T =>
{
	const F = Fixture(T);
	const {Status, Button, Changed} = F;
	await Settle();
	Assert.equal(Status.textContent, 'view_scan_empty');
	Status.values = [];
	const Pending = Promise.withResolvers();
	F.next = Pending.promise;
	Changed.fire({'network:8': {newValue: []}}, 'session');
	await Delay(RuntimePolicy.Detection.RefreshDelayMs + 20);
	Assert.equal(F.scans, 2);
	Assert.equal(Status.textContent, 'view_scan_empty', 'automatic scans must retain the stable status');
	Assert.equal(Button.disabled, false, 'a background scan must not dim the refresh button');
	Pending.resolve({scanId: 'second', candidates: []});
	await Settle();
	Assert.deepEqual(Status.values, [], 'unchanged results must not rewrite the live status region');
	const Again = Promise.withResolvers();
	F.next = Again.promise;
	Changed.fire({'network:8': {newValue: []}}, 'session');
	await Delay(RuntimePolicy.Detection.RefreshDelayMs + 20);
	const Manual = Promise.withResolvers();
	F.next = Manual.promise;
	Button.events.click();
	Again.resolve({scanId: 'third', candidates: []});
	await Settle();
	Assert.equal(F.scans, 4, 'a manual click during a background scan must be queued rather than lost');
	Assert.equal(Button.disabled, true, 'the user-requested scan still shows its busy state');
	Manual.resolve({scanId: 'fourth', candidates: []});
	await Settle();
	Assert.equal(Button.disabled, false);
});

const Nodes = Node => [Node, ...Node.children.filter(Child => typeof Child === 'object').flatMap(Nodes)];
const DownloadButtons = List => Nodes(List).filter(Node => Node.dataset.action === 'download');
const Video = {id: 0, name: 'sample-film.mp4', mediaKey: 'selected-video', format: 'MP4', supported: true};
const Additional = {...Video, name: 'trailer.mp4', mediaKey: 'another-video'};

Test('hides unidentified media without renumbering the downloadable video', async T =>
{
	const F = Fixture(T, [{id: 0, name: 'media', format: 'UNKNOWN', supported: false}, {...Video, id: 1}]);
	await Settle();
	Assert.equal(F.List.children[0].children.length, 1);
	const [Button] = DownloadButtons(F.List);
	await Button.events.click({});
	Assert.equal(F.Downloads[0].candidateId, 1);
});

Test('a click during a changing scan downloads the selected media with its refreshed candidate ID', async T =>
{
	const F = Fixture(T, [Video]);
	await Settle();
	const Pending = Promise.withResolvers();
	F.next = Pending.promise;
	F.Changed.fire({'network:8': {newValue: []}}, 'session');
	await Delay(RuntimePolicy.Detection.RefreshDelayMs + 20);
	Assert.equal(F.scans, 2);
	const [Before] = DownloadButtons(F.List);
	Assert.ok(Before, 'the original video must still be actionable during the scan');
	const Click = Before.events.click({});
	Pending.resolve({scanId: 'second', candidates: [Additional, {...Video, id: 1}]});
	await Click;
	Assert.deepEqual(F.Downloads.map(({tabId, scanId, candidateId}) => ({tabId, scanId, candidateId})),
		[{tabId: 8, scanId: 'second', candidateId: 1}]);
});

Test('a click during a scan does not download another medium that takes the same candidate ID', async T =>
{
	const F = Fixture(T, [Video]);
	await Settle();
	const Pending = Promise.withResolvers();
	F.next = Pending.promise;
	F.Changed.fire({'network:8': {newValue: []}}, 'session');
	await Delay(RuntimePolicy.Detection.RefreshDelayMs + 20);
	Assert.equal(F.scans, 2);
	const [Before] = DownloadButtons(F.List);
	const Click = Before.events.click({});
	Pending.resolve({scanId: 'second', candidates: [Additional]});
	await Click;
	Assert.deepEqual(F.Downloads, []);
	Assert.equal(F.Status.textContent, 'candidate_changed');
});

Test('an automatic scan does not overwrite a download error', async T =>
{
	const F = Fixture(T, [Video]);
	await Settle();
	F.downloadResult = {ok: false, error: {key: 'folder_handle_unavailable', args: []}};
	await DownloadButtons(F.List)[0].events.click({});
	Assert.equal(F.Status.textContent, 'folder_handle_unavailable');
	F.next = Promise.resolve({scanId: 'second', candidates: [Video, Additional]});
	F.Changed.fire({'network:8': {newValue: []}}, 'session');
	await Delay(RuntimePolicy.Detection.RefreshDelayMs + 20);
	Assert.equal(F.scans, 2);
	Assert.equal(DownloadButtons(F.List).length, 2);
	Assert.equal(F.Status.textContent, 'folder_handle_unavailable');
	F.Button.events.click();
	await Settle();
	Assert.equal(F.Status.textContent, 'view_scan_found');
});
