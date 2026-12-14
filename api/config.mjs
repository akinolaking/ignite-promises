import { endpoint, publicKey } from './_lib/server.mjs';

export default endpoint(['GET'], async () => ({ clerkPublishableKey: publicKey() }));
