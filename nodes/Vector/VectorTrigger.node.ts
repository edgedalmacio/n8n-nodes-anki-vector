import {
	NodeConnectionTypes,
	type INodeType,
	type INodeTypeDescription,
	type ITriggerFunctions,
	type ITriggerResponse,
} from 'n8n-workflow';
import { credentialTest } from './shared/credentialTest';
import { connect, watch } from './shared/robot';
import type { VectorCredentials } from './shared/settings';

export class VectorTrigger implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Vector Trigger',
		name: 'vectorTrigger',
		icon: { light: 'file:../../icons/vector.svg', dark: 'file:../../icons/vector.dark.svg' },
		group: ['trigger'],
		version: 1,
		subtitle: '={{$parameter["events"].join(", ")}}',
		description: 'Starts the workflow when an Anki Vector robot reports an event',
		defaults: { name: 'Vector Trigger' },
		inputs: [],
		outputs: [NodeConnectionTypes.Main],
		credentials: [{ name: 'vectorApi', required: true, testedBy: 'vectorApiTest' }],
		properties: [
			{
				displayName: 'Events',
				name: 'events',
				type: 'multiOptions',
				required: true,
				default: ['touch'],
				options: [
					{ name: 'Battery Becomes Low', value: 'lowBattery' },
					{ name: 'Charger Change', value: 'dock' },
					{ name: 'Connected', value: 'online' },
					{ name: 'Cube Tap', value: 'tap' },
					{ name: 'Disconnected', value: 'offline' },
					{ name: 'Face Observed', value: 'face' },
					{ name: 'Pickup or Set Down', value: 'pickup' },
					{ name: 'SDK Authentication Failed', value: 'authFailure' },
					{ name: 'Touch or Release', value: 'touch' },
				],
			},
		],
	};

	methods = { credentialTest };

	async trigger(this: ITriggerFunctions): Promise<ITriggerResponse> {
		const events = this.getNodeParameter('events') as string[];
		const client = connect(await this.getCredentials<VectorCredentials>('vectorApi'));
		const close = watch(client, (event, data) => {
			if (!events.includes(event)) return;
			this.emit([[{ json: { event, ...data, time: new Date().toISOString() } }]]);
		});
		return { closeFunction: async () => close() };
	}
}
