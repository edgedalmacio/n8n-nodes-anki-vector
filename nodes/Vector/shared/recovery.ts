// Replaces a rejected GUID with the current one from WirePod. The configured IP,
// robot name and trusted TLS certificate never change here.
// The nodes wrap errors from this module in NodeOperationError with the item index.
/* eslint-disable @n8n/community-nodes/require-node-api-error */
import { createHash } from 'node:crypto';
import { sameRobot, settings, type VectorCredentials, type WirePodBot } from './settings';

const TRANSIENT_MS = 60000;

export function authError(e: unknown): boolean {
	const error = e as { code?: number; message?: string } | undefined;
	return (
		error?.code === 16 || /\bUNAUTHENTICATED\b|HTTP status code 401/i.test(error?.message ?? '')
	);
}

/** Only these fixed messages reach the user. Other errors may contain private details. */
export class LookupError extends Error {}

export async function wireGuid(c: VectorCredentials): Promise<string> {
	const cfg = settings(c);
	if (!cfg.wirePodUrl) throw new LookupError('WirePod URL required');
	const signal = AbortSignal.timeout(cfg.wireTimeoutMs);
	async function read<T>(path: string): Promise<T> {
		const response = await fetch(`${cfg.wirePodUrl}/api-sdk/${path}`, {
			signal,
			redirect: 'error',
		});
		if (!response.ok) throw new LookupError('WirePod is unavailable');
		return (await response.json()) as T;
	}
	const bots = (await read<WirePodBot[]>('get_active_bots')).filter(
		(b) => sameRobot(b, c) && b.esn,
	);
	if (bots.length !== 1) {
		throw new LookupError('WirePod has no unique robot with this name and IP');
	}
	const esn = bots[0].esn!.toLowerCase();
	const { robots } = await read<{ robots: Array<{ esn?: string; guid?: unknown }> }>(
		'get_sdk_info',
	);
	const records = robots.filter((r) => r.esn?.toLowerCase() === esn);
	const guid = records.length === 1 && records[0].guid;
	if (typeof guid !== 'string' || !guid.trim()) {
		throw new LookupError('WirePod has no unique GUID for this robot');
	}
	return guid.trim();
}

interface State {
	guid: string;
	until: number;
	alertAt: number;
	reason: string;
	listeners: Set<() => void>;
	pending: Promise<void> | null;
}

export interface Session {
	readonly guid: string;
	subscribe(listener: () => void): () => void;
	refresh(rejected: string): Promise<void>;
	block(): void;
	run<T>(fn: () => Promise<T>): Promise<T>;
}

type Validate = (candidate: VectorCredentials) => Promise<unknown>;

export function recovery(load = wireGuid, now: () => number = Date.now) {
	const states = new Map<string, State>();
	return function session(c: VectorCredentials, validate: Validate): Session {
		const cfg = settings(c);
		const key = createHash('sha256')
			.update(JSON.stringify([c.address, c.name, c.certificate, c.guid, cfg]))
			.digest('hex');
		let state = states.get(key);
		if (!state) {
			state = {
				guid: c.guid.trim(),
				until: 0,
				alertAt: 0,
				reason: '',
				listeners: new Set(),
				pending: null,
			};
			states.set(key, state);
		}
		const s = state;

		const failure = () => {
			const seconds = Math.max(1, Math.ceil((s.until - now()) / 1000));
			return new Error(
				`Vector SDK authentication failed. ${s.reason}. Next recovery attempt in ${seconds} s.`,
			);
		};

		// Retry lookup problems sooner than a confirmed rejection, but alert at most
		// once per full cooldown.
		function block(
			reason = 'The robot rejected the GUID from WirePod. Check pairing',
			ms = cfg.recoveryCooldownMs,
		) {
			if (s.until > now()) return;
			s.until = now() + ms;
			s.reason = reason;
			if (s.alertAt > now()) return;
			s.alertAt = now() + cfg.recoveryCooldownMs;
			for (const listener of s.listeners) listener();
		}

		async function replace() {
			const short = Math.min(TRANSIENT_MS, cfg.recoveryCooldownMs);
			let guid: string;
			try {
				guid = await load(c);
			} catch (e) {
				block(e instanceof LookupError ? e.message : 'WirePod lookup failed', short);
				throw failure();
			}
			try {
				await validate({ ...c, guid });
			} catch (e) {
				if (authError(e)) block();
				else block('Could not reach the robot to verify the GUID from WirePod', short);
				throw failure();
			}
			s.guid = guid;
		}

		async function refresh(rejected: string) {
			if (s.until > now()) throw failure();
			if (rejected !== s.guid) return;
			s.pending ??= replace().finally(() => {
				s.pending = null;
			});
			await s.pending;
		}

		return {
			get guid() {
				return s.guid;
			},
			subscribe(listener) {
				s.listeners.add(listener);
				return () => s.listeners.delete(listener);
			},
			refresh,
			block: () => block(),
			async run(fn) {
				const before = s.guid;
				try {
					return await fn();
				} catch (e) {
					if (!authError(e)) throw e;
				}
				await refresh(before);
				try {
					return await fn();
				} catch (e) {
					if (!authError(e)) throw e;
					block();
					throw failure();
				}
			},
		};
	};
}
