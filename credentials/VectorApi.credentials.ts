import type { ICredentialTestRequest, ICredentialType, INodeProperties, Icon } from 'n8n-workflow';
import { credentialTest } from '../nodes/Vector/shared/credentialTest';
import { defaultTimeoutSeconds, timingProperties } from '../nodes/Vector/shared/settings';

export class VectorApi implements ICredentialType {
	name = 'vectorApi';

	displayName = 'Vector SDK API';

	icon: Icon = { light: 'file:../icons/vector.svg', dark: 'file:../icons/vector.dark.svg' };

	documentationUrl = 'https://github.com/edgedalmacio/n8n-nodes-anki-vector#credentials';

	// n8n cannot find a node's test when the package is in its custom folder, so the
	// credential carries the same test. n8n accepts a function here, but its type does not.
	test = credentialTest.vectorApiTest as unknown as ICredentialTestRequest;

	properties: INodeProperties[] = [
		{
			displayName: 'Robot IPv4',
			name: 'address',
			type: 'string',
			default: '',
			placeholder: '192.0.2.10',
			required: true,
		},
		{
			displayName: 'Robot TLS Port',
			name: 'port',
			type: 'number',
			default: 443,
			typeOptions: { minValue: 1, maxValue: 65535, numberPrecision: 0 },
		},
		{
			displayName: 'Robot Name',
			name: 'name',
			type: 'string',
			default: '',
			placeholder: 'Vector-A1B2',
			required: true,
		},
		// A public certificate used to verify the robot, not a secret.
		// eslint-disable-next-line @n8n/community-nodes/credential-password-field
		{
			displayName: 'Robot Certificate (PEM)',
			name: 'certificate',
			type: 'string',
			typeOptions: { rows: 6 },
			default: '',
			required: true,
		},
		// The GUID authorizes control of the robot, so it is a secret.
		// eslint-disable-next-line @n8n/community-nodes/credential-unnecessary-password
		{
			displayName: 'Robot GUID',
			name: 'guid',
			type: 'string',
			typeOptions: { password: true },
			default: '',
			required: true,
			description: 'The per-robot GUID from your WirePod pairing. Do not use the global GUID.',
		},
		{
			displayName: 'WirePod Base URL',
			name: 'wirePodUrl',
			type: 'string',
			default: '',
			placeholder: 'http://192.0.2.20:8080',
			description:
				'Optional for direct SDK operations. Required for Topic Memory and automatic GUID recovery.',
		},
		{
			displayName: 'Automatic GUID Recovery',
			name: 'autoRecover',
			type: 'boolean',
			default: true,
			description: 'Whether to refresh a rejected GUID from WirePod. Needs a WirePod Base URL.',
		},
		{
			displayName: 'Request Timeout (Seconds)',
			name: 'timeoutSeconds',
			type: 'number',
			default: defaultTimeoutSeconds,
			description:
				'Maximum wait per request. Short checks can finish or time out sooner. Combined actions allow each step its own time.',
			typeOptions: { minValue: 1, maxValue: 3600, numberPrecision: 0 },
		},
		{
			displayName: 'Customize Timing',
			name: 'advanced',
			type: 'boolean',
			default: false,
			description: 'Whether to change delays, cooldowns and polling intervals',
		},
		...timingProperties,
	];
}
