import type { INodeProperties } from 'n8n-workflow';

/** Values stored in the Vector SDK credential. Older credentials may lack newer fields. */
export interface VectorCredentials {
	address: string;
	name: string;
	certificate: string;
	guid: string;
	port?: number | string;
	wirePodUrl?: string;
	autoRecover?: boolean;
	timeoutSeconds?: number | string;
	advanced?: boolean;
	[key: string]: unknown;
}

// Label, default, minimum and maximum in milliseconds.
const timings = {
	settleMs: ['Delay Before Standalone Animation', 1500, 0, 3600000],
	releaseMs: ['Delay After Releasing Control', 300, 0, 3600000],
	reconnectMinMs: ['Initial Reconnect Delay', 1000, 100, 3600000],
	reconnectMaxMs: ['Maximum Reconnect Delay', 60000, 100, 3600000],
	batteryPollMs: ['Battery Poll Interval', 60000, 1000, 3600000],
	strokeMs: ['Touch Release Debounce', 3000, 0, 3600000],
	faceMs: ['Face Event Cooldown', 60000, 0, 3600000],
	tapMs: ['Cube Tap Debounce', 150, 0, 3600000],
	recoveryCooldownMs: ['Failed Recovery Cooldown', 900000, 1000, 86400000],
	memoryGapMs: ['Reset Topic Baseline After Inactivity', 180000, 1000, 86400000],
} as const;
type Timing = keyof typeof timings;

export interface VectorSettings extends Record<Timing, number> {
	rpcTimeoutMs: number;
	animationTimeoutMs: number;
	grantTimeoutMs: number;
	wireTimeoutMs: number;
	validationTimeoutMs: number;
	cameraTimeoutMs: number;
	dockTimeoutMs: number;
	memoryTimeoutMs: number;
	watchdogMs: number;
	port: number;
	wirePodUrl: string;
}

export const defaultTimeoutSeconds = 30;

export const timingProperties: INodeProperties[] = Object.entries(timings).map(
	([name, [label, value, minValue, maxValue]]) => ({
		displayName: `${label} (Ms)`,
		name,
		type: 'number',
		default: value,
		typeOptions: { minValue, maxValue, numberPrecision: 0 },
		displayOptions: { show: { advanced: [true] } },
	}),
);

function integer(value: unknown, label: string, min: number, max: number): number {
	const n = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
	if (typeof n !== 'number' || !Number.isInteger(n) || n < min || n > max) {
		throw new Error(`${label} must be an integer from ${min} to ${max}`);
	}
	return n;
}

function baseUrl(value: unknown): string {
	const text = String(value ?? '').trim();
	if (!text) return '';
	if (!URL.canParse(text)) throw new Error('Invalid WirePod URL');
	const url = new URL(text);
	if (
		!['http:', 'https:'].includes(url.protocol) ||
		url.username ||
		url.password ||
		url.search ||
		url.hash
	) {
		throw new Error('Use an HTTP(S) WirePod base URL without credentials, query or fragment');
	}
	return url.href.replace(/\/+$/, '');
}

export function settings(c: Partial<VectorCredentials> = {}): VectorSettings {
	const ms =
		1000 * integer(c.timeoutSeconds ?? defaultTimeoutSeconds, 'Request timeout (seconds)', 1, 3600);
	const custom = {} as Record<Timing, number>;
	for (const key of Object.keys(timings) as Timing[]) {
		const [label, value, min, max] = timings[key];
		custom[key] = integer(c.advanced === false ? value : (c[key] ?? value), label, min, max);
	}
	if (custom.reconnectMaxMs < custom.reconnectMinMs) {
		throw new Error('Maximum reconnect delay must be at least the initial delay');
	}
	return {
		...custom,
		rpcTimeoutMs: ms,
		animationTimeoutMs: ms,
		grantTimeoutMs: Math.min(ms, 8000),
		wireTimeoutMs: Math.min(ms, 6000),
		validationTimeoutMs: Math.min(ms, 6000),
		cameraTimeoutMs: Math.min(ms, 5500),
		dockTimeoutMs: Math.min(ms, 4000),
		memoryTimeoutMs: Math.min(ms, 4500),
		watchdogMs: 30000,
		port: integer(c.port ?? 443, 'Robot port', 1, 65535),
		wirePodUrl: baseUrl(c.wirePodUrl),
	};
}

export const defaults: Readonly<VectorSettings> = Object.freeze(settings());

export interface WirePodBot {
	name?: string;
	ip_address?: string;
	esn?: string;
}

/** Robot names are case-insensitive for TLS, so match WirePod records the same way. */
export const sameRobot = (bot: WirePodBot, c: VectorCredentials) =>
	bot?.ip_address === c.address && String(bot.name).toLowerCase() === String(c.name).toLowerCase();
