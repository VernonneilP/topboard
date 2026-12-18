# TopBoard web app and live sync

The same cork board runs in three places, kept in sync live through your own Firebase Realtime Database:

- **TopBoard** on the top monitor (the desktop app)
- **the web app** on GitHub Pages, on any laptop
- **your iPhone**, added to the Home Screen, where it opens full screen, landscape only

Moving an item streams it to the other screens while you drag. Tasks, notes, the scratchpad, quick-copy,
schedule blocks, countdowns, batches, sticky notes and photos you add all sync. Your look settings, the
launcher and PC stats stay on the PC. Edits made offline merge in when the device reconnects.

Your photos and the item list never go to GitHub: the PC uploads them to your database, and the web app
loads them only after you sign in.

## 1. Firebase (once)

You already have the **PC Power** project with a Realtime Database in Singapore. The board lives beside your
existing `logs` data under `users/`, and nothing in `logs` is touched.

1. **Register a web app.** Project settings → *Your apps* → *Add app* → Web (`</>`), name it `TopBoard`, no hosting.
   Copy `apiKey` and `appId` from the config it shows into `src/lib/firebase-config.ts`.
   (The address, project ID and auth domain are already filled in.)
2. **Turn on email sign-in.** Authentication → *Sign-in method* → *Email/Password* → Enable.
3. **Create your login.** Authentication → *Users* → *Add user*, with your email and a strong password.
4. **Stop strangers signing up.** Authentication → *Settings* → *User actions* → untick *Enable create (sign-up)*.
5. **Lock the database to you.** Realtime Database → *Rules*. Keep whatever your PC Power app needs for `logs`,
   and add the `users` block from `database.rules.json` next to it, for example:

   ```json
   {
     "rules": {
       "logs": { ".read": true, ".write": true },
       "users": {
         "$uid": {
           ".read": "auth != null && auth.uid === $uid",
           ".write": "auth != null && auth.uid === $uid"
         }
       }
     }
   }
   ```

   Rules flow downward, so **there must be no `.read` or `.write` at the top level** (test mode puts
   `".read": true` there, which would make your board readable by anyone). Move such lines into `logs`.
   Copy your current `logs` rules rather than the example above.

## 2. TopBoard on the PC

Rebuild after filling in the config: `npm run tauri build -- --no-bundle`. Then in TopBoard open
Settings → *11 · Live sync* (or click the cloud in the header) and sign in.
The first sign-in uploads your board, your photos and your tasks.

## 3. GitHub Pages

1. Create a new repository on GitHub, for example `topboard` (public; GitHub Pages is free for public repos).
2. In GitHub Desktop: *File → Add local repository →* `E:\VERNON\topboard`, commit everything, *Publish repository*
   to that repo. `.gitignore` keeps out your photos, item list, screenshots and builds.
3. On GitHub: repo *Settings → Pages → Build and deployment → Source: GitHub Actions*.
   Every push to `main` now rebuilds the site; the address appears in *Actions* and in *Settings → Pages*,
   like `https://<your-username>.github.io/topboard/`.

## 4. iPhone

1. Open the address in **Safari** and sign in.
2. Share → *Add to Home Screen* → Add.
3. Open it from the Home Screen: it runs full screen with no Safari bars. Turn the phone sideways.
   If rotation lock is on, or you hold it upright, the board turns itself sideways anyway: it is always landscape.

Pinch to zoom in on the board. Drag photos, notes and tags with a finger; drag widgets by their heading
(their lists still scroll). Double-tap bare cork to add a sticky note or photo.

## Signing out

The cloud button in the web app's header shows the sync state. *Sign out* there also clears the board
from that browser, for laptops that aren't yours.
