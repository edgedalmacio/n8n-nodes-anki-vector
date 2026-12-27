import {
	NodeConnectionTypes,
	NodeOperationError,
	type IExecuteFunctions,
	type INodeExecutionData,
	type INodeType,
	type INodeTypeDescription,
} from 'n8n-workflow';
import { credentialTest } from './shared/credentialTest';
import type { VectorCredentials } from './shared/settings';
import { loadLog, paused, remember, type LogRead } from './shared/topicMemory';

// Not usable as an AI tool: its output is state to store for the next run.
// eslint-disable-next-line @n8n/community-nodes/node-usable-as-tool
export class VectorMemory implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Vector Topic Memory',
		name: 'vectorMemory',
		icon: { light: 'file:../../icons/vector.svg', dark: 'file:../../icons/vector.dark.svg' },
		group: ['transform'],
		version: 1,
		subtitle: '={{$parameter["operation"]}}',
		description: 'Extract allowlisted topic labels from the WirePod log for the paired Vector',
		defaults: { name: 'Vector Topic Memory' },
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		credentials: [{ name: 'vectorApi', required: true, testedBy: 'vectorApiTest' }],
		properties: [
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				options: [
					{
						name: 'Extract Topics',
						value: 'extract',
						action: 'Extract topics from the log',
						description: 'Read new log entries and update the topic history',
					},
				],
				default: 'extract',
			},
		],
	};

	methods = { credentialTest };

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		// One credential means one robot, so all items share a single log read.
		let log: LogRead | undefined;
		const returnData: INodeExecutionData[] = [];
		for (const [i, { json }] of this.getInputData().entries()) {
			try {
				const active = json.enabled === true && json.clearHistory !== true;
				if (active)
					log ??= await loadLog(await this.getCredentials<VectorCredentials>('vectorApi'));
				returnData.push({
					json: remember(json, (active && log) || paused),
					pairedItem: { item: i },
				});
			} catch (error) {
				if (!this.continueOnFail()) {
					throw new NodeOperationError(this.getNode(), error, { itemIndex: i });
				}
				returnData.push({ json: { error: error.message }, pairedItem: { item: i } });
			}
		}
		return [returnData];
	}
}
