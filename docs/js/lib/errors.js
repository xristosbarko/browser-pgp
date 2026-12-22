/** An error whose message is already written for the person using the page. */
export class UserError extends Error {}

const KNOWN = [
  [/signed digest did not match/i, "The text was changed after it was signed."],
  [/incorrect key passphrase/i, "That passphrase is not correct. Try again."],
  [/misformed armored|no .*armor|unknown ASCII armor/i, "This is not complete PGP text. Include the BEGIN and END lines."],
  [/session key decryption failed|modification detected|authentication|integrity/i, "This message could not be decrypted. It may be damaged, or the passphrase may be wrong."],
  [/dynamically imported module|importing a module script/i, "Part of the encryption code did not load. Check your connection and reload the page."],
];

/** Turn any error into text that can be shown. */
export function explain(error) {
  const message = error?.message || String(error);
  if (error instanceof UserError) return message;
  return KNOWN.find(([pattern]) => pattern.test(message))?.[1] ?? message.replace(/^Error [a-z ]+: /i, "");
}
