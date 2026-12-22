let loading;

/** OpenPGP.js, fetched on first use so the page can render without waiting for it. */
export function openpgp() {
  return loading ??= import("../../vendor/openpgp/openpgp.min.mjs").catch(error => {
    loading = undefined; // allow another try
    throw error;
  });
}
