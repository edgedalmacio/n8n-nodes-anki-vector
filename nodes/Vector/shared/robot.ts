import { randomUUID } from 'node:crypto';
import { isIP } from 'node:net';
import { fromJSON, grpc, parse } from './grpc';
import { protocol } from './protocol';
import { authError, recovery, type Session } from './recovery';
import { defaults, settings, type VectorCredentials, type VectorSettings } from './settings';

type Callback<T> = (error: Error | null, result: T) => void;
type Unary<T> = (
	body: object,
	options: { deadline: number },
	callback: Callback<T>,
) => { cancel(): void } | undefined;

/** The parts of a gRPC stream used here. */
export interface Stream<T> {
	on(event: 'data', listener: (message: T) => void): this;
	on(event: 'error', listener: (error: Error) => void): this;
	on(event: 'end', listener: () => void): this;
	cancel(): void;
}
interface ControlStream extends Stream<{ granted?: object | null; lost?: object | null }> {
	destroyed?: boolean;
	writableEnded?: boolean;
	write(message: object): void;
	end(): void;
}

export interface Battery {
	level: number;
	volts: number;
	charging: boolean;
	docked: boolean;
}
interface Spoken {
	state: number;
}
interface Played {
	result: number;
	animation?: { name: string } | null;
}
export interface RobotEvent {
	face?: object | null;
	object?: { tap?: object | null } | null;
	robot?: { status: number; touch?: { down: boolean } | null } | null;
}

interface UnaryMethods {
	VersionState: Unary<object>;
	BatteryState: Unary<Battery>;
	ListAnimationTriggers: Unary<{ triggers: Array<{ name: string }> }>;
	SayText: Unary<Spoken>;
	PlayAnimation: Unary<Played>;
	PlayAnimationTrigger: Unary<Played>;
	SetEyeColor: Unary<object>;
}

export interface VectorClient extends UnaryMethods {
	EventStream(filter: object): Stream<{ event?: RobotEvent | null }>;
	BehaviorControl(options: { deadline: number }): ControlStream;
	makeServerStreamRequest(
		path: string,
		serialize: () => Buffer,
		deserialize: (bytes: Buffer) => Buffer,
		body: object,
		options: { deadline: number },
	): Stream<Buffer>;
	close(): void;
	vectorSettings: VectorSettings;
	vectorSession: Session | null;
	/** Opens a new client on a new TCP connection. */
	reopen?: () => VectorClient;
}
type UnaryMethod = keyof UnaryMethods;
type Reply<M extends UnaryMethod> = UnaryMethods[M] extends Unary<infer T> ? T : never;

const definition = grpc.loadPackageDefinition(
	fromJSON(parse(protocol).root.toJSON(), { defaults: true }),
) as unknown as {
	Anki: {
		Vector: {
			external_interface: {
				ExternalInterface: new (
					address: string,
					credentials: object,
					options: object,
				) => VectorClient;
			};
		};
	};
};
const Robot = definition.Anki.Vector.external_interface.ExternalInterface;

const session = recovery();

/** With `direct`, only the given GUID is used and WirePod is never contacted. */
export function connect(c: VectorCredentials, direct = false): VectorClient {
	const { address, name, certificate, guid } = c;
	const cfg = settings(c);
	if (
		isIP(address) !== 4 ||
		!/^Vector-[a-z0-9]+$/i.test(name) ||
		!guid?.trim() ||
		!certificate?.trim()
	) {
		throw new Error('Check Vector IP, name, certificate and GUID');
	}
	const auth =
		direct || !cfg.wirePodUrl || c.autoRecover === false
			? null
			: session(c, async (candidate) => await verify(candidate));
	const tls = grpc.credentials.createSsl(
		Buffer.from(`${certificate.trim().replace(/\\n/g, '\n')}\n`),
	);
	const credentials = grpc.credentials.createFromMetadataGenerator((_, done) => {
		const metadata = new grpc.Metadata();
		metadata.set('authorization', `Bearer ${auth?.guid ?? guid.trim()}`);
		done(null, metadata);
	});
	const client = new Robot(
		`${address}:${cfg.port}`,
		grpc.credentials.combineChannelCredentials(tls, credentials),
		{
			'grpc.ssl_target_name_override': name,
			'grpc.default_authority': name,
			'grpc.enable_retries': 0,
			// A private pool ensures reopen() gets a new TCP connection, never a cached dead one.
			'grpc.use_local_subchannel_pool': 1,
			'grpc.initial_reconnect_backoff_ms': cfg.reconnectMinMs,
			'grpc.max_reconnect_backoff_ms': cfg.reconnectMaxMs,
		},
	);
	client.vectorSettings = cfg;
	client.vectorSession = auth;
	client.reopen = () => connect(c, direct);
	return client;
}

/** Any successful authenticated reply confirms the credentials, whatever the battery level. */
export async function verify(c: VectorCredentials): Promise<Battery> {
	const client = connect(c, true);
	try {
		return await call(client, 'BatteryState', {}, client.vectorSettings.validationTimeoutMs);
	} finally {
		client.close();
	}
}

export async function call<M extends UnaryMethod>(
	client: VectorClient,
	method: M,
	body: object = {},
	timeout = (client.vectorSettings ?? defaults).rpcTimeoutMs,
	started?: (active: { cancel(): void } | undefined) => void,
): Promise<Reply<M>> {
	return await new Promise((resolve, reject) => {
		const request = client[method].bind(client) as unknown as Unary<Reply<M>>;
		const active = request(body, { deadline: Date.now() + timeout }, (error, result) =>
			error ? reject(error) : resolve(result),
		);
		started?.(active);
	});
}

const pause = async (ms: number) => await new Promise<void>((resolve) => setTimeout(resolve, ms));

type Send = <M extends UnaryMethod>(method: M, body: object, timeout?: number) => Promise<Reply<M>>;

async function control<T>(
	client: VectorClient,
	op: string,
	work: (send: Send, check: () => void) => Promise<T>,
): Promise<T> {
	const cfg = client.vectorSettings ?? defaults;
	// Keep the stream alive through grant, settling and all RPCs in this action.
	const rpc = ['both', 'say', 'eyes'].includes(op) ? cfg.rpcTimeoutMs : 0;
	const animation = ['both', 'clip', 'trigger', 'fist'].includes(op) ? cfg.animationTimeoutMs : 0;
	const settle = ['trigger', 'clip'].includes(op) ? cfg.settleMs : 0;
	const limit = cfg.grantTimeoutMs + settle + rpc + animation + cfg.releaseMs;
	const stream = client.BehaviorControl({ deadline: Date.now() + limit });
	let lost = false;
	let abort: (() => void) | undefined;
	const check = () => {
		if (lost) throw new Error('Control lost');
	};
	// Cancel the active RPC as soon as control is lost. Never surface the stream error
	// here: an auth error would make the session repeat an action that already started.
	const send: Send = async (method, body, timeout) => {
		check();
		try {
			return await new Promise((resolve, reject) => {
				let active: { cancel(): void } | undefined;
				abort = () => {
					abort = undefined;
					reject(new Error('Control lost'));
					active?.cancel();
				};
				call(client, method, body, timeout, (request) => {
					active = request;
				}).then(resolve, reject);
			});
		} finally {
			abort = undefined;
		}
	};
	try {
		await new Promise<void>((resolve, reject) => {
			const timer = setTimeout(() => reject(new Error('Control not granted')), cfg.grantTimeoutMs);
			const fail = (error: Error) => {
				lost = true;
				clearTimeout(timer);
				reject(error);
				abort?.();
			};
			stream.on('error', fail);
			stream.on('end', () => fail(new Error('Control ended')));
			stream.on('data', (message) => {
				if (message.lost) fail(new Error('Control lost'));
				if (message.granted) {
					clearTimeout(timer);
					resolve();
				}
			});
			stream.write({ request: { priority: 20 } });
		});
		return await work(send, check);
	} finally {
		if (!stream.destroyed && !stream.writableEnded) {
			stream.write({ release: {} });
			stream.end();
			await pause(cfg.releaseMs);
		}
		stream.cancel();
	}
}

export interface ActionInput {
	text?: string;
	name?: string;
	hue?: number;
	saturation?: number;
}

export async function action(
	client: VectorClient,
	op: string,
	input: ActionInput = {},
): Promise<object> {
	// Kept across an authentication retry so completed speech is never repeated.
	const memo: { speech?: Spoken } = {};
	const execute = async () => await perform(client, op, input, memo);
	return client.vectorSession ? await client.vectorSession.run(execute) : await execute();
}

async function perform(
	client: VectorClient,
	op: string,
	{ text, name, hue, saturation }: ActionInput,
	memo: { speech?: Spoken },
): Promise<object> {
	if (op === 'status') {
		return {
			...(await call(client, 'VersionState')),
			battery: await call(client, 'BatteryState'),
		};
	}
	if (op === 'inventory') {
		const { triggers } = await call(client, 'ListAnimationTriggers');
		return { triggers: triggers.map((trigger) => trigger.name).sort() };
	}
	if (!['say', 'trigger', 'clip', 'both', 'eyes', 'fist'].includes(op)) {
		throw new Error('Unsupported action');
	}
	const speaks = op === 'say' || op === 'both';
	if (speaks && (!text?.trim() || text.length > 500)) throw new Error('Use 1–500 characters');
	if (['trigger', 'clip', 'both'].includes(op) && !name?.trim()) {
		throw new Error('Animation name required');
	}
	const cfg = client.vectorSettings ?? defaults;
	return await control<object>(client, op, async (send, check) => {
		if (op === 'eyes') return await send('SetEyeColor', { hue, saturation });
		const result: { speech?: Spoken; animation?: Played } = {};
		if (speaks) {
			result.speech = memo.speech ?? (await send('SayText', { text, voice: true, duration: 1 }));
			if (result.speech.state !== 4) throw new Error('Speech did not finish');
			memo.speech = result.speech;
		}
		if (op !== 'say') {
			// Let the previous idle animation finish handing off behavior control.
			if (op === 'clip' || op === 'trigger') {
				await pause(cfg.settleMs);
				check();
			}
			const body = { loops: 1, ignoreBody: true, ignoreLift: op !== 'fist' };
			result.animation =
				op === 'clip'
					? await send('PlayAnimation', { ...body, animation: { name } }, cfg.animationTimeoutMs)
					: await send(
							'PlayAnimationTrigger',
							{
								...body,
								liftSafe: true,
								trigger: { name: op === 'fist' ? 'FistBumpRequestOnce' : name },
							},
							cfg.animationTimeoutMs,
						);
			if (result.animation.result !== 1) throw new Error('Animation did not complete');
		}
		return result;
	});
}

export type Emit = (event: string, data?: { active: boolean }) => void;

/** Turns repeated sensor readings into events, reporting only changes. */
export function detector(emit: Emit, cfg: VectorSettings = defaults) {
	let last: Record<string, boolean | undefined> | undefined;
	let faceAt = -Infinity;
	let tapAt = -Infinity;
	return (event: RobotEvent, now = Date.now()) => {
		if (event.face && now - faceAt >= cfg.faceMs) {
			faceAt = now;
			emit('face');
		}
		if (event.object?.tap && now - tapAt >= cfg.tapMs) {
			tapAt = now;
			emit('tap');
		}
		const robot = event.robot;
		if (!robot) return;
		const next: Record<string, boolean | undefined> = {
			touch: robot.touch ? !!robot.touch.down : last?.touch,
			pickup: !!(robot.status & 8),
			dock: !!(robot.status & 4096),
		};
		for (const key of Object.keys(next)) {
			if (last && last[key] !== undefined && next[key] !== last[key]) {
				emit(key, { active: !!next[key] });
			}
		}
		last = next;
	};
}

/** Keeps a run of strokes together until the sensor stays clear for a while. */
export function strokes(emit: Emit, ms: number = defaults.strokeMs) {
	let held = false;
	let timer: NodeJS.Timeout | undefined;
	const send: Emit = (event, data) => {
		if (event !== 'touch') return emit(event, data);
		clearTimeout(timer);
		if (data?.active) {
			if (!held) emit(event, data);
			held = true;
		} else if (held) {
			timer = setTimeout(() => {
				held = false;
				emit(event, data);
			}, ms);
		}
	};
	return {
		send,
		reset() {
			clearTimeout(timer);
			held = false;
		},
	};
}

/** Streams robot events until the returned function is called. */
export function watch(client: VectorClient, emit: Emit): () => void {
	const cfg = client.vectorSettings ?? defaults;
	const auth = client.vectorSession;
	const filter = strokes(emit, cfg.strokeMs);
	// Keep state across reconnects so the first new reading reports anything missed.
	const detect = detector(filter.send, cfg);
	let active = client;
	let stream: Stream<{ event?: RobotEvent | null }> | undefined;
	let closed = false;
	let online = false;
	let alerted = false;
	let retried = false;
	let low: boolean | undefined;
	let delay = cfg.reconnectMinMs;
	let retry: NodeJS.Timeout | undefined;
	let watchdog: NodeJS.Timeout | undefined;
	let poll: NodeJS.Timeout | undefined;
	const unsubscribe = auth?.subscribe(() => {
		if (!closed) emit('authFailure');
	});

	async function recover(rejected: string) {
		if (!auth) {
			if (!alerted) emit('authFailure');
			alerted = true;
		} else if (retried) {
			auth.block();
			retried = false;
		} else {
			// A failed refresh has already alerted subscribers. The reconnect below tries again.
			retried = await auth.refresh(rejected).then(
				() => true,
				() => false,
			);
		}
	}

	function start() {
		if (closed) return;
		const guid = auth?.guid ?? '';
		const current = active.EventStream({
			connectionId: randomUUID(),
			whiteList: { list: ['robot_state', 'object_event', 'robot_observed_face'] },
		});
		stream = current;
		let ended = false;
		async function stop(error?: Error) {
			if (ended || closed) return;
			ended = true;
			clearTimeout(watchdog);
			current.cancel();
			if (online) emit('offline');
			online = false;
			if (authError(error)) await recover(guid);
			if (closed) return;
			retry = setTimeout(start, delay);
			delay = Math.min(cfg.reconnectMaxMs, delay * 2);
		}
		watchdog = setTimeout(() => {
			// Silence can mean a dead TCP connection, which a new stream would reuse.
			void stop();
			if (active.reopen && !closed) {
				active.close();
				active = active.reopen();
			}
		}, cfg.watchdogMs);
		current
			.on('error', (error) => void stop(error))
			.on('end', () => void stop())
			.on('data', ({ event }) => {
				if (closed || ended || !event) return;
				retried = false;
				watchdog?.refresh();
				if (!online) {
					online = true;
					alerted = false;
					delay = cfg.reconnectMinMs;
					emit('online');
				}
				detect(event);
			});
	}

	async function battery() {
		const read = async () => await call(active, 'BatteryState');
		// The stream watchdog handles connection failures, so a missed reading is skipped.
		const reading = await (auth ? auth.run(read) : read()).then(
			(value) => value,
			() => undefined,
		);
		if (closed) return;
		if (reading?.level) {
			if (reading.level === 1 && low === false) emit('lowBattery');
			low = reading.level === 1;
		}
		poll = setTimeout(() => void battery(), cfg.batteryPollMs);
	}

	start();
	void battery();
	return () => {
		closed = true;
		unsubscribe?.();
		filter.reset();
		clearTimeout(poll);
		clearTimeout(retry);
		clearTimeout(watchdog);
		stream?.cancel();
		active.close();
	};
}
