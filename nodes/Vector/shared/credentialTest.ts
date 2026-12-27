import type {
	ICredentialsDecrypted,
	ICredentialTestFunctions,
	INodeCredentialTestResult,
} from 'n8n-workflow';
import { authError, LookupError, wireGuid } from './recovery';
import { verify } from './robot';
import type { VectorCredentials } from './settings';

/** Checks the robot, and WirePod too when its address is set. */
export async function checkCredential(
	c: VectorCredentials,
	check: (c: VectorCredentials) => Promise<unknown> = verify,
	lookup: (c: VectorCredentials) => Promise<string> = wireGuid,
): Promise<INodeCredentialTestResult> {
	const failed = (message: string): INodeCredentialTestResult => ({ status: 'Error', message });
	let rejected = false;
	try {
		await check(c);
	} catch (error) {
		if (!authError(error)) return failed(`Could not connect to Vector: ${error.message}`);
		rejected = true;
	}
	if (!c.wirePodUrl?.trim()) {
		return rejected
			? failed('Vector rejected the GUID. Copy the current one from WirePod.')
			: { status: 'OK', message: 'Connected to Vector' };
	}
	let guid: string;
	try {
		guid = await lookup(c);
	} catch (error) {
		// Other errors may contain private details.
		const reason =
			error instanceof LookupError ? error.message : 'WirePod did not answer at this address';
		return failed(
			`${rejected ? 'Vector rejected the GUID' : 'Connected to Vector'}, but the WirePod check failed: ${reason}`,
		);
	}
	if (!rejected) return { status: 'OK', message: 'Connected to Vector and WirePod' };
	if (c.autoRecover === false) {
		return failed('Vector rejected the GUID, and Automatic GUID Recovery is off.');
	}
	try {
		await check({ ...c, guid });
	} catch (error) {
		return failed(
			authError(error)
				? 'Vector rejected both the saved GUID and the one from WirePod. Pair Vector again.'
				: `Could not connect to Vector: ${error.message}`,
		);
	}
	return { status: 'OK', message: 'Connected to Vector with the current GUID from WirePod' };
}

/** Shared by every node that uses the Vector SDK credential. */
export const credentialTest = {
	async vectorApiTest(
		this: ICredentialTestFunctions,
		credential: ICredentialsDecrypted,
	): Promise<INodeCredentialTestResult> {
		return await checkCredential(credential.data as unknown as VectorCredentials);
	},
};
