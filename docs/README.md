# browser-pgp

PGP encryption, decryption and signing in the browser. It is a static page: keys, messages and files are processed on your device and never uploaded.

- Create a key (Curve25519, expires in 2 years) and get a backup file straight away
- Import public and private keys, including ones exported from GnuPG
- Encrypt and sign text or files for one or more people
- Decrypt text or files and check who signed them
- Verify signed messages that are not encrypted (`BEGIN PGP SIGNED MESSAGE`)
- Renew your key for 2 more years, before or after it expires
- Revoke your key, or save a revocation file for later

## Working with GnuPG

    gpg --import alice@example.com-private.asc
    gpg --armor --export alice@example.com > alice.asc

## Security

- Private keys are saved in the browser's IndexedDB, always protected by a passphrase. The passphrase is never saved.
- A Content Security Policy blocks third-party code and background network requests.
- Clearing site data deletes the keys. Keep the backup file.
- Save a revocation file in advance (Revoke, then "Only save a revocation file for later"). Without it, a lost key or forgotten passphrase cannot be revoked. Keep it private: anyone who has it can revoke your key.
- You trust the code served each time you open the page. For highly sensitive work, use GnuPG locally.
- Sites on the same `<user>.github.io` address share browser storage. Use a custom domain if you host other projects there.

## Run locally

    python3 -m http.server -d docs 8000

Then open <http://localhost:8000>.

## Code

Plain JavaScript modules and CSS with no build step: the code in this repository is exactly what runs.

| Folder | Holds |
|---|---|
| `js/crypto/` | Keys and messages. No page or storage access |
| `js/state/` | Saved keys, and the in-memory list the views subscribe to |
| `js/ui/` | Reusable interface pieces |
| `js/views/`, `js/dialogs/` | One file per page and per dialog |
| `js/lib/` | Small helpers |

When you add a module, also add its `modulepreload` line in `index.html`. A test checks this.

Styles are plain CSS: `base.css` for colours and elements, `layout.css` for the page, `components.css` for the rest.

## Tests

You need Node 22 or later, GnuPG 2.4, Chrome and Firefox. The tests use temporary keyrings and never touch yours.

    npm install
    npm test

Set `CHROME_PATH` or `FIREFOX_PATH` if a browser is not found.

Encryption by [OpenPGP.js](https://openpgpjs.org/) 6.3.3 (LGPL-3.0-or-later), its "lightweight" build, included unmodified in `vendor/openpgp/` apart from the removed source map comment.
