import type { AutocompleteItem, AutocompleteProvider } from "@oh-my-pi/pi-tui";
import { refreshing, type Peer } from "./mail.ts";
import { remoteAliases, remoteHosts, type RemoteBlock } from "./net.ts";

const cacheLifetime = 15_000;
const menuWait = 4_000;

function tokenAt(lines: string[], row: number, col: number) {
	if (row !== 0) return;
	const line = lines[row] ?? "";
	const before = line.slice(0, col);
	const talk = /^\s*talk\s+with\s+(@\S*)$/i.exec(before);
	if (talk) return { prefix: talk[1], bare: false };
	// Only a leading @ token can start a conversation. Leave @file in prose alone.
	if (lines.length !== 1 || !/^\s*@(?:[A-Za-z0-9_-][A-Za-z0-9_.-]*(?:\/[A-Za-z0-9_.-]*)?)?$/.test(line)) return;
	const bare = /^\s*(@\S*)$/.exec(before);
	if (bare) return { prefix: bare[1], bare: true };
}

async function waitForMenu<T>(result: Promise<T[]>, signal?: AbortSignal): Promise<T[]> {
	const timeout = AbortSignal.timeout(menuWait);
	const done = signal ? AbortSignal.any([timeout, signal]) : timeout;
	if (done.aborted) return [];
	const { promise, resolve } = Promise.withResolvers<T[]>();
	const abort = () => resolve([]);
	done.addEventListener("abort", abort, { once: true });
	try { return await Promise.race([result, promise]); }
	finally { done.removeEventListener("abort", abort); }
}

export function addressCompletion(currentPeer: () => Peer | undefined) {
	const remote = new Map<string, () => Promise<RemoteBlock[]>>();
	const ternItems = new WeakMap<AutocompleteItem, string>();

	function blocksOf(host: string): Promise<RemoteBlock[]> {
		let lookup = remote.get(host);
		if (!lookup) {
			lookup = refreshing(cacheLifetime, () => remoteAliases(host));
			remote.set(host, lookup);
		}
		return lookup().catch(() => []);
	}

	// Warm the remote directory without starting local pane discovery.
	function warm() {
		remoteHosts().then(hosts => { for (const host of hosts) void blocksOf(host); }, () => {});
	}

	async function suggestions(prefix: string, signal?: AbortSignal) {
		const slash = prefix.indexOf("/");
		const hosts = remoteHosts().catch(() => [] as string[]);
		const query = prefix.toLowerCase();
		const items: AutocompleteItem[] = [];
		function add(address: string, label: string, description: string, insert = address) {
			if (!address.toLowerCase().startsWith(query)) return;
			const item = { value: insert, label, description };
			ternItems.set(item, insert);
			items.push(item);
		}
		if (slash < 0) {
			const knownHosts = await hosts;
			for (const host of knownHosts.sort()) {
				void blocksOf(host);
				add(`@${host}/`, `@${host}/`, "Remote Tern host · browse blocks");
			}
		} else {
			const host = prefix.slice(1, slash).toLowerCase();
			if (!(await hosts).includes(host) || !currentPeer()) return null;
			for (const block of await waitForMenu(blocksOf(host), signal)) {
				const address = `@${host}/${block.address}`;
				const reference = block.pid === undefined ? address : `agent://${host}/${block.pid}`;
				add(address, block.label, block.pid === undefined ? address : `${host} · pid ${block.pid}`, reference);
			}
		}
		return items;
	}

	async function getSuggestions(
		token: { prefix: string; bare: boolean },
		getNative: () => Promise<{ items: AutocompleteItem[]; prefix: string } | null>,
		signal?: AbortSignal,
	) {
		const peer = currentPeer();
		// A known remote host prefix never names a file; skip the file search it would trigger.
		const slash = token.prefix.indexOf("/");
		const remoteHost = peer && slash > 0 && (await remoteHosts().catch(() => [])).includes(token.prefix.slice(1, slash).toLowerCase());
		const [matches, native] = await Promise.all([peer ? suggestions(token.prefix, signal) : undefined, remoteHost ? undefined : getNative()]);
		const items = matches ?? [];
		if (signal?.aborted) return null;
		if (native?.items.length) {
			if (!items.length) return native;
			return { items: [...native.items, ...items], prefix: native.prefix };
		}
		return items.length ? { items, prefix: token.prefix } : null;
	}

	function wrap(base: AutocompleteProvider): AutocompleteProvider {
		return {
			getSuggestions(lines, row, col, signal, onPartial) {
				const token = tokenAt(lines, row, col);
				const getFiles = () => base.getSuggestions(lines, row, col, signal, onPartial);
				return token ? getSuggestions(token, getFiles, signal) : getFiles();
			},
			getForceFileSuggestions: base.getForceFileSuggestions && ((lines, row, col, signal) => {
				const token = tokenAt(lines, row, col);
				const getFiles = () => base.getForceFileSuggestions!(lines, row, col, signal);
				return token ? getSuggestions(token, getFiles, signal) : getFiles();
			}),
			shouldTriggerFileCompletion(lines, row, col) {
				return !!tokenAt(lines, row, col) || (base.shouldTriggerFileCompletion?.(lines, row, col) ?? true);
			},
			applyCompletion(lines, cursorLine, cursorCol, item, prefix) {
				const pick = ternItems.get(item);
				const token = tokenAt(lines, cursorLine, cursorCol);
				if (!pick) return base.applyCompletion(lines, cursorLine, cursorCol, item, prefix);
				if (!token) return { lines, cursorLine, cursorCol };
				const line = lines[cursorLine];
				const start = cursorCol - token.prefix.length;
				const tail = line.slice(cursorCol).replace(/^\S*/, "");
				const suffix = pick.endsWith("/") || tail || lines.length > 1 ? "" : token.bare ? " " : " about ";
				const insert = pick + suffix;
				const next = lines.slice();
				next[cursorLine] = line.slice(0, start) + insert + tail;
				return { lines: next, cursorLine, cursorCol: start + insert.length };
			},
			getInlineHint: base.getInlineHint?.bind(base),
			trySyncSlashCompletion: base.trySyncSlashCompletion?.bind(base),
			trySyncModelMentionCompletion: base.trySyncModelMentionCompletion?.bind(base),
			trySyncInlineReplace: base.trySyncInlineReplace?.bind(base),
		};
	}

	return { wrap, warm, clear() {
		remote.clear();
	} };
}
