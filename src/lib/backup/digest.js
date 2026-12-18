import { BLOCK_BYTES, checkAbort } from './constants.js';
import { sha256 } from './generated/vendor.js';

export function hashHex(hash) {
    return [...hash.digest()].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

export async function blobDigest(blob, signal) {
    const hash = sha256.create();
    for (let offset = 0; offset < blob.size; offset += BLOCK_BYTES) {
        checkAbort(signal);
        hash.update(new Uint8Array(await blob.slice(offset, offset + BLOCK_BYTES).arrayBuffer()));
    }
    checkAbort(signal);
    return hashHex(hash);
}
