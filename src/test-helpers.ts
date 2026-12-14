import { Buffer } from 'buffer';

/**
 * `block` repeated 2^doublings times, as bytes and as the big-endian bigint
 * they hold. The bigint is built by doubling rather than by parsing one long
 * hex string, since BigInt() takes quadratic time on long strings before
 * Node 18, and these fixtures run to a mebibyte.
 */
export function repeatBlock(
  block: Buffer,
  doublings: number,
): { bytes: Buffer; value: bigint } {
  let value = BigInt(`0x${block.toString('hex')}`);
  let bits = BigInt(block.length * 8);
  for (let step = 0; step < doublings; step++) {
    value = (value << bits) | value;
    bits *= 2n;
  }

  return { bytes: Buffer.alloc(block.length * 2 ** doublings, block), value };
}
