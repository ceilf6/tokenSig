// Minimal zero-dependency protobuf wire-format decoder for local binary logs.

export function decodeProtobuf(buf) {
  const fields = [];
  let offset = 0;
  const len = buf.length;

  while (offset < len) {
    const tagRes = readVarint(buf, offset);
    if (!tagRes) break;
    offset = tagRes.nextOffset;

    const fieldNumber = Number(tagRes.value >> 3n);
    const wireType = Number(tagRes.value & 7n);
    if (fieldNumber <= 0) break;

    if (wireType === 0) {
      const valRes = readVarint(buf, offset);
      if (!valRes) break;
      offset = valRes.nextOffset;
      fields.push({ field: fieldNumber, wireType, value: Number(valRes.value) });
    } else if (wireType === 1) {
      if (offset + 8 > len) break;
      fields.push({ field: fieldNumber, wireType, value: buf.subarray(offset, offset + 8) });
      offset += 8;
    } else if (wireType === 2) {
      const lenRes = readVarint(buf, offset);
      if (!lenRes) break;
      offset = lenRes.nextOffset;
      const byteLen = Number(lenRes.value);
      if (byteLen < 0 || offset + byteLen > len) break;
      fields.push({ field: fieldNumber, wireType, value: buf.subarray(offset, offset + byteLen) });
      offset += byteLen;
    } else if (wireType === 5) {
      if (offset + 4 > len) break;
      fields.push({ field: fieldNumber, wireType, value: buf.subarray(offset, offset + 4) });
      offset += 4;
    } else {
      break;
    }
  }

  return fields;
}

function readVarint(buf, startOffset) {
  let result = 0n;
  let shift = 0n;
  let offset = startOffset;

  while (offset < buf.length && shift <= 63n) {
    const byte = buf[offset++];
    result |= BigInt(byte & 0x7f) << shift;
    if ((byte & 0x80) === 0) {
      return { value: result, nextOffset: offset };
    }
    shift += 7n;
  }
  return null;
}

export function getVarintField(fields, fieldNumber) {
  const item = fields.find((f) => f.field === fieldNumber && f.wireType === 0);
  return item ? item.value : 0;
}

export function getBytesField(fields, fieldNumber) {
  const item = fields.find((f) => f.field === fieldNumber && f.wireType === 2);
  return item ? item.value : null;
}

export function getStringField(fields, fieldNumber) {
  const bytes = getBytesField(fields, fieldNumber);
  return bytes ? bytes.toString('utf8') : '';
}
