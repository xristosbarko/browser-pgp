const isBinaryPgp = bytes =>
  bytes[0] & 0x80 && !(bytes[0] === 0xef && bytes[1] === 0xbb); // packets set the top bit; so does a UTF-8 BOM

/** Read pasted text or a dropped .asc/.gpg file as { armored } or { binary }. */
export async function pgpInput({ file, text }) {
  if (!file) return { armored: text.trim() };
  const bytes = new Uint8Array(await file.arrayBuffer());
  return isBinaryPgp(bytes) ? { binary: bytes } : { armored: new TextDecoder().decode(bytes).trim() };
}
