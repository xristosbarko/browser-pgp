export const day = date => date.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

export const keyLabel = k => k.email ? `${k.name} <${k.email}>` : k.name;

export const keyFileBase = k => (k.email || k.name).replace(/[^\p{L}\p{N}@._+-]+/gu, "_");

/** A name chosen by someone else, without folders, invisible characters (which can disguise an extension) or leading dots. */
export const safeFilename = name => (name ?? "").split(/[\\/]/).pop().replace(/\p{C}/gu, "").replace(/^[.\s]+/, "").trim();

export const prettyFpr = fpr => fpr.toUpperCase().match(/.{1,4}/g).join(" ");
