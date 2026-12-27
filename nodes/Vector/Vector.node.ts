import {
	NodeConnectionTypes,
	NodeOperationError,
	type IDataObject,
	type IExecuteFunctions,
	type INodeExecutionData,
	type INodeType,
	type INodeTypeDescription,
} from 'n8n-workflow';
import { credentialTest } from './shared/credentialTest';
import { dockProbe } from './shared/dockProbe';
import { action, connect, type ActionInput, type VectorClient } from './shared/robot';
import type { VectorCredentials } from './shared/settings';

async function runOperation(
	context: IExecuteFunctions,
	client: VectorClient,
	i: number,
): Promise<object> {
	const operation = context.getNodeParameter('operation', i) as string;
	const input: ActionInput = {};
	switch (operation) {
		case 'dockLight':
		case 'dockStatus':
			return await dockProbe(client, operation === 'dockLight');
		case 'say':
			input.text = context.getNodeParameter('text', i) as string;
			break;
		case 'both':
			input.text = context.getNodeParameter('text', i) as string;
			input.name = context.getNodeParameter('trigger', i) as string;
			break;
		case 'trigger':
			input.name = context.getNodeParameter('trigger', i) as string;
			break;
		case 'clip':
			input.name = context.getNodeParameter('clip', i) as string;
			break;
		case 'eyes':
			input.hue = context.getNodeParameter('hue', i) as number;
			input.saturation = context.getNodeParameter('saturation', i) as number;
			break;
	}
	return await action(client, operation, input);
}

// Not usable as an AI tool: an agent should not move a physical robot by default.
// eslint-disable-next-line @n8n/community-nodes/node-usable-as-tool
export class Vector implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Vector',
		name: 'vector',
		icon: { light: 'file:../../icons/vector.svg', dark: 'file:../../icons/vector.dark.svg' },
		group: ['transform'],
		version: 1,
		subtitle: '={{$parameter["resource"] + ": " + $parameter["operation"]}}',
		description: 'Read or control an Anki Vector robot',
		defaults: { name: 'Vector' },
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		credentials: [{ name: 'vectorApi', required: true, testedBy: 'vectorApiTest' }],
		properties: [
			{
				displayName: 'Resource',
				name: 'resource',
				type: 'options',
				noDataExpression: true,
				options: [
					{ name: 'Animation', value: 'animation' },
					{ name: 'Dock', value: 'dock' },
					{ name: 'Robot', value: 'robot' },
					{ name: 'Speech', value: 'speech' },
				],
				default: 'robot',
			},
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: { show: { resource: ['animation'] } },
				options: [
					{
						name: 'List Triggers',
						value: 'inventory',
						action: 'List animation triggers',
						description: 'List the animation triggers this robot supports',
					},
					{
						name: 'Play Clip',
						value: 'clip',
						action: 'Play an animation clip',
						description: 'Play one specific animation clip',
					},
					{
						name: 'Play Trigger',
						value: 'trigger',
						action: 'Play an animation trigger',
						description: 'Play an animation from a trigger group',
					},
					{
						name: 'Request Fist Bump',
						value: 'fist',
						action: 'Request a fist bump',
						description: 'Ask for a fist bump. This moves the lift.',
					},
				],
				default: 'trigger',
			},
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: { show: { resource: ['dock'] } },
				options: [
					{
						name: 'Get Contact',
						value: 'dockStatus',
						action: 'Get dock contact',
						description: 'Check whether the robot is docked and charging',
					},
					{
						name: 'Measure Light',
						value: 'dockLight',
						action: 'Measure light at the dock',
						description: 'Read dock contact and camera brightness. No image is returned.',
					},
				],
				default: 'dockStatus',
			},
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: { show: { resource: ['robot'] } },
				options: [
					{
						name: 'Get Status',
						value: 'status',
						action: 'Get robot status',
						description: 'Read firmware version and battery status',
					},
					{
						name: 'Set Eye Color',
						value: 'eyes',
						action: 'Set the eye color',
						description: 'Change the eye hue and saturation',
					},
				],
				default: 'status',
			},
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: { show: { resource: ['speech'] } },
				options: [
					{
						name: 'Speak',
						value: 'say',
						action: 'Speak text',
						description: 'Say up to 500 characters',
					},
					{
						name: 'Speak Then Play Trigger',
						value: 'both',
						action: 'Speak then play an animation trigger',
						description: 'Say text, then play an animation',
					},
				],
				default: 'say',
			},
			{
				displayName: 'Text',
				name: 'text',
				type: 'string',
				default: '',
				required: true,
				placeholder: 'e.g. Hello there',
				displayOptions: { show: { operation: ['say', 'both'] } },
			},
			{
				displayName: 'Animation Trigger',
				name: 'trigger',
				type: 'string',
				default: 'ReactToGreeting',
				required: true,
				description: 'Use the List Triggers operation to see the names this robot supports',
				displayOptions: { show: { operation: ['trigger', 'both'] } },
			},
			{
				displayName: 'Clip Name',
				name: 'clip',
				type: 'string',
				default: 'anim_greeting_hello_01',
				required: true,
				displayOptions: { show: { operation: ['clip'] } },
			},
			{
				displayName: 'Hue',
				name: 'hue',
				type: 'number',
				default: 0.5,
				required: true,
				typeOptions: { minValue: 0, maxValue: 1, numberPrecision: 3 },
				displayOptions: { show: { operation: ['eyes'] } },
			},
			{
				displayName: 'Saturation',
				name: 'saturation',
				type: 'number',
				default: 0.5,
				required: true,
				typeOptions: { minValue: 0, maxValue: 1, numberPrecision: 3 },
				displayOptions: { show: { operation: ['eyes'] } },
			},
		],
	};

	methods = { credentialTest };

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const client = connect(await this.getCredentials<VectorCredentials>('vectorApi'));
		const returnData: INodeExecutionData[] = [];
		try {
			for (let i = 0; i < this.getInputData().length; i++) {
				try {
					const json = (await runOperation(this, client, i)) as IDataObject;
					returnData.push({ json, pairedItem: { item: i } });
				} catch (error) {
					if (!this.continueOnFail()) {
						throw new NodeOperationError(this.getNode(), error, { itemIndex: i });
					}
					returnData.push({ json: { error: error.message }, pairedItem: { item: i } });
				}
			}
			return [returnData];
		} finally {
			client.close();
		}
	}
}
