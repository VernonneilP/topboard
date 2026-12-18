# Board photos (private)

Everything in this folder except this README stays off GitHub (see `.gitignore`).

- `*.webp` / `*.jpg`: the pictures of the real items on the cork board.
- `items.json`: the list of real items: picture file, label, real width in cm, spot, tilt, pins,
  and for two-sided tags the back picture.
- `NOTES.md`: how the pictures were made.

The desktop app bundles these at build time (`npm run tauri build -- --no-bundle`) and uploads them to your
private sync database, where the web app reads them after you sign in. The public web build never contains them.

Optional: `wall.jpg` (the painted wall) and `cork.jpg` (a close photo of the cork) replace the drawn ones.
