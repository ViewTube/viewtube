/** Part types of YouTube's UMP stream that the stream proxy acts on. */
export const UMP_SABR_ERROR = 44;
export const UMP_RELOAD_PLAYER_RESPONSE = 46;

// Part 59, SABR_CONTEXT_SENDING_POLICY, which makes the player discard the context types 1 to 8.
const DISCARD_CONTEXTS = Buffer.from('3b0e0a0012001a080102030405060708', 'hex');
// Part 46, RELOAD_PLAYER_RESPONSE, with a ReloadPlaybackContext whose token is "vt".
const RELOAD = Buffer.from('2e060a040a027674', 'hex');

/**
 * What YouTube itself sends when a session has to be opened again. The contexts go first: the
 * player keeps those of the old session otherwise, and YouTube then refuses the new one.
 */
export const RELOAD_RESPONSE = Buffer.concat([DISCARD_CONTEXTS, RELOAD]);
export const UMP_CONTENT_TYPE = 'application/vnd.yt-ump';

const varintLength = (first: number): number =>
  first < 128 ? 1 : first < 192 ? 2 : first < 224 ? 3 : first < 240 ? 4 : 5;

const readVarint = (bytes: Buffer, length: number): number => {
  if (length === 1) return bytes[0];
  if (length === 5) return bytes.readUInt32LE(1);
  let value = bytes[0] & (0xff >> length);
  let shift = 8 - length;
  for (let index = 1; index < length; index++) {
    value += bytes[index] * 2 ** shift;
    shift += 8;
  }
  return value;
};

/**
 * Reads the part headers of a UMP stream as its chunks pass, without keeping the payloads.
 * Returns the function to feed chunks to.
 */
export const watchUmpParts = (onPart: (type: number, size: number) => void) => {
  let payloadLeft = 0;
  let header = Buffer.alloc(0);

  return (chunk: Buffer): void => {
    let offset = 0;
    while (offset < chunk.length) {
      if (payloadLeft > 0) {
        const skipped = Math.min(payloadLeft, chunk.length - offset);
        payloadLeft -= skipped;
        offset += skipped;
        continue;
      }

      // A header is two varints of at most 5 bytes each, and may be split between chunks.
      const held = header.length;
      header = Buffer.concat([header, chunk.subarray(offset, offset + 10 - held)]);
      const copied = header.length - held;
      const typeLength = varintLength(header[0]);
      const headerLength =
        header.length > typeLength ? typeLength + varintLength(header[typeLength]) : Infinity;
      if (header.length < headerLength) {
        offset += copied;
        continue;
      }

      const type = readVarint(header, typeLength);
      const size = readVarint(header.subarray(typeLength), headerLength - typeLength);
      // Only the header's own bytes are used up; the rest of what was copied is payload.
      offset += headerLength - held;
      header = Buffer.alloc(0);
      payloadLeft = size;
      onPart(type, size);
    }
  };
};
