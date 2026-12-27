// Extracts a fixed set of topic labels from the WirePod log. Conversation text is
// read in memory only and never returned.
import {
	defaults,
	sameRobot,
	settings,
	type VectorCredentials,
	type VectorSettings,
	type WirePodBot,
} from './settings';

const DAY_MS = 86400000;
const MAX_BYTES = 524288;
const STAMP = /^\d{4}\.\d\d\.\d\d \d\d:\d\d:\d\d$/;
const rules: Array<[string, RegExp]> = [
	['weather', /\b(weather|rain|raining|sunny|forecast|thunderstorm|umbrella)\b/i],
	['music', /\b(music|album|playlist|song|spotify)\b/i],
	['movies', /\b(movie|movies|film|cinema)\b/i],
	['cleaning', /\b(mova|vacuum|mop|vacuuming)\b/i],
	['play', /\b(fist bump|cube|dance|trick|blackjack|game)\b/i],
	['greeting', /^(hello|good morning|hi|good evening|good night)( vector)?[.!? ]*$/i],
	['time', /\b(clock|timer|time is it)\b/i],
];
const topics = rules.map(([topic]) => topic);
const sensitive =
	/\b(health|medical|doctor|password|bank|account|financial|address|private|medication|diagnosis|therapy|payment|salary|secret|pin|credit|debit)\b/i;

interface Entry {
	topic: string;
	source: 'command' | 'reply';
	at: number;
}
interface LogLine {
	stamp: string;
	source: Entry['source'];
	text: string;
}
/** The previous output of this node, plus the user's controls. */
export interface MemoryInput {
	enabled?: unknown;
	clearHistory?: unknown;
	retentionDays?: unknown;
	summaries?: unknown;
	cursor?: unknown;
	cursorCount?: unknown;
	wasEnabled?: unknown;
	checkedAt?: unknown;
}

function parseHistory(value: unknown): Entry[] {
	try {
		const parsed: unknown = JSON.parse(String(value || '[]'));
		return Array.isArray(parsed) ? parsed : [];
	} catch {
		// Treat unreadable stored history as empty and start again.
		return [];
	}
}

function parseLog(raw: string, serial: string): LogLine[] {
	const lines: LogLine[] = [];
	for (const line of raw.split(/\r?\n/)) {
		const parts = /^(\d{4}\.\d\d\.\d\d \d\d:\d\d:\d\d): (.*)$/.exec(line);
		if (!parts) continue;
		const [, stamp, message] = parts;
		const intent =
			/^Intent matched: ([a-zA-Z0-9_.-]+), transcribed text: '(.*)', device: ([a-zA-Z0-9_-]+)$/.exec(
				message,
			);
		const reply = /^LLM response for ([a-zA-Z0-9_-]+): (.*)$/.exec(message);
		const device = intent?.[3] ?? reply?.[1];
		if (device?.toLowerCase() !== serial.toLowerCase()) continue;
		lines.push({
			stamp,
			source: intent ? 'command' : 'reply',
			text: intent?.[2] ?? reply?.[2] ?? '',
		});
	}
	return lines;
}

export function summarize(
	raw: string,
	serial: string,
	input: MemoryInput,
	now: number,
	gap: number = defaults.memoryGapMs,
) {
	const enabled = input.enabled === true;
	const retentionDays = Math.min(30, Math.max(1, Math.floor(Number(input.retentionDays) || 7)));
	const purge = input.clearHistory === true || !enabled;
	const history = (purge ? [] : parseHistory(input.summaries))
		.filter(
			(h) =>
				h &&
				topics.includes(h.topic) &&
				['command', 'reply'].includes(h.source) &&
				Number.isFinite(h.at) &&
				h.at <= now &&
				now - h.at < retentionDays * DAY_MS,
		)
		.map(({ topic, source, at }) => ({ topic, source, at }));

	const lines = parseLog(raw, serial);
	const stamp = lines.reduce((latest, line) => (line.stamp > latest ? line.stamp : latest), '');
	const count = lines.filter((line) => line.stamp === stamp).length;
	const previous = String(input.cursor ?? '');
	// Without a recent, continuous position in the log, only record where it ends now.
	const baseline =
		purge ||
		!STAMP.test(previous) ||
		input.wasEnabled !== true ||
		stamp < previous ||
		now - Number(input.checkedAt) > gap;
	let seen = 0;
	for (const line of lines) {
		if (baseline || line.stamp < previous) continue;
		if (line.stamp === previous && ++seen <= Number(input.cursorCount)) continue;
		if (sensitive.test(line.text)) continue;
		const topic = rules.find(([, pattern]) => pattern.test(line.text))?.[0];
		if (topic) history.push({ topic, source: line.source, at: now });
	}
	const latest = history.at(-1);
	return {
		retentionDays,
		clearHistory: false,
		baselineReset: !purge && baseline,
		wasEnabled: enabled,
		cursor: stamp || previous,
		cursorCount: stamp ? count : Number(input.cursorCount || 0),
		checkedAt: now,
		summaries: JSON.stringify(history.slice(-32)),
		latestTopic: latest?.topic ?? '',
		lastTopicAt: latest?.at ?? 0,
	};
}

async function read(cfg: VectorSettings, path: string): Promise<string> {
	const response = await fetch(cfg.wirePodUrl + path, {
		signal: AbortSignal.timeout(cfg.memoryTimeoutMs),
		redirect: 'error',
	});
	if (!response.ok || !response.body) {
		await response.body?.cancel();
		throw new Error('WirePod unavailable');
	}
	let size = 0;
	const chunks: Uint8Array[] = [];
	for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
		size += chunk.length;
		if (size > MAX_BYTES) throw new Error('WirePod response too large');
		chunks.push(chunk);
	}
	return Buffer.concat(chunks).toString('utf8');
}

export interface LogRead {
	status: 'ok' | 'paused' | 'unavailable';
	raw: string;
	serial: string;
	gap: number;
}
export const paused: LogRead = { status: 'paused', raw: '', serial: '', gap: defaults.memoryGapMs };

export async function loadLog(c: VectorCredentials): Promise<LogRead> {
	const cfg = settings(c);
	if (!cfg.wirePodUrl) {
		throw new Error('Set WirePod Base URL in the Vector SDK credential to enable Topic Memory');
	}
	const gap = cfg.memoryGapMs;
	try {
		const bots = JSON.parse(await read(cfg, '/api-sdk/get_active_bots')) as WirePodBot[];
		const matches = bots.filter((bot) => sameRobot(bot, c));
		const serial = matches.length === 1 ? matches[0].esn : undefined;
		if (!serial) throw new Error('No unique robot');
		return { status: 'ok', raw: await read(cfg, '/api/get_logs'), serial, gap };
	} catch {
		// Reported as a status so scheduled workflows keep their history and carry on.
		return { status: 'unavailable', raw: '', serial: '', gap };
	}
}

export function remember(input: MemoryInput, log: LogRead) {
	const out = summarize(log.raw, log.serial, input, Date.now(), log.gap);
	if (log.status === 'ok') return { ...out, status: log.status };
	return {
		...out,
		wasEnabled: false,
		cursor: '',
		cursorCount: 0,
		baselineReset: false,
		status: log.status,
	};
}
