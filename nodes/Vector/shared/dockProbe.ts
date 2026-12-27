// Reads dock contact and, optionally, ambient light. Never returns a camera frame
// or controls the robot.
import { decode } from './jpeg';
import { call, type VectorClient } from './robot';

function brightness(bytes: Buffer): number {
	const start = bytes.indexOf(Buffer.from([255, 216, 255]));
	const end = bytes.lastIndexOf(Buffer.from([255, 217]));
	if (start < 0 || end <= start) throw new Error('Camera returned no JPEG');
	const { data, width, height } = decode(bytes.subarray(start, end + 2), {
		useTArray: true,
		formatAsRGBA: false,
		maxResolutionInMP: 2,
		maxMemoryUsageInMB: 48,
	});
	if (width * height < 10000) throw new Error('Incomplete camera frame');
	let total = 0;
	for (let i = 0; i < data.length; i += 3) {
		total += data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114;
	}
	return Math.round(total / (width * height));
}

/** The median brightness of three frames. */
async function sample(client: VectorClient): Promise<number> {
	return await new Promise((resolve, reject) => {
		const frames: number[] = [];
		const stream = client.makeServerStreamRequest(
			'/Anki.Vector.external_interface.ExternalInterface/CameraFeed',
			() => Buffer.alloc(0),
			(bytes) => bytes,
			{},
			{ deadline: Date.now() + client.vectorSettings.cameraTimeoutMs },
		);
		let done = false;
		const stop = (error?: Error) => {
			if (done) return;
			done = true;
			stream.cancel();
			if (error || frames.length < 3) reject(error ?? new Error('Incomplete sample'));
			else resolve(frames.sort((a, b) => a - b)[1]);
		};
		stream
			.on('error', stop)
			.on('end', () => stop())
			.on('data', (bytes) => {
				if (done) return;
				try {
					frames.push(brightness(bytes));
					if (frames.length === 3) stop();
				} catch (error) {
					stop(error);
				}
			});
	});
}

export interface DockReading {
	docked: boolean;
	charging: boolean;
	brightness: number | null;
	cameraError?: string | null;
}

export async function dockProbe(client: VectorClient, camera: boolean): Promise<DockReading> {
	const run = async <T>(fn: () => Promise<T>) =>
		client.vectorSession ? await client.vectorSession.run(fn) : await fn();
	const battery = await run(
		async () => await call(client, 'BatteryState', {}, client.vectorSettings.dockTimeoutMs),
	);
	if (!battery.level || typeof battery.docked !== 'boolean') {
		throw new Error('Dock status unavailable');
	}
	const reading: DockReading = {
		docked: battery.docked,
		charging: battery.charging,
		brightness: null,
	};
	if (!camera) return reading;
	try {
		return {
			...reading,
			brightness: await run(async () => await sample(client)),
			cameraError: null,
		};
	} catch (error) {
		return { ...reading, cameraError: error?.message ?? 'Camera unavailable' };
	}
}
