# Claude inbox

A one-way mailbox that lets Claude (or any script) update TopBoard by writing to the Firebase Realtime
Database. No PC control is needed. TopBoard on the PC, the web app and the phone all listen to it. The first
signed-in screen that sees a new entry checks it, applies it once, and marks it as applied.

- **Database:** `https://pc-power-733d2-default-rtdb.asia-southeast1.firebasedatabase.app`
- **Path:** `claude_inbox/<id>`. Use `POST` to `claude_inbox.json`, which picks a time-ordered id, or `PUT` to
  `claude_inbox/<your-id>.json`. An id can be up to 64 characters and must not contain `. $ # [ ] /`.
- **Result:** after a few seconds TopBoard writes `claude_inbox/<id>/applied` = `{ at, by, ok, result }`.
  `ok: false` means nothing changed; `result` says why.

An entry can do only the four things below. Any other `type`, any extra field, or a wrong value is not
applied. It is marked `ok: false, result: "ignored: …"`. Entries are never applied twice. Writing the same
content again makes a new entry, so a task with the same title as an open task in that list is skipped
("already on the list").

Every type may also carry `"from"` (a string of up to 40 characters, for example `"Claude"`) and `"t"` (a number, such as a timestamp in milliseconds).
TopBoard needs to be open and signed in somewhere for an entry to be applied. Entries wait until then.

## 1. Add a task: `task_add`

```json
{ "type": "task_add", "list": "work", "title": "Send Komune invoice", "pri": 2, "due": "2026-12-22", "from": "Claude" }
```

| field | required | value |
|---|---|---|
| `list` | yes | `"school"` or `"work"` |
| `title` | yes | 1–140 characters |
| `pri` | no | `1` (high), `2` (default) or `3` |
| `due` | no | `"YYYY-MM-DD"` (11:59 PM that day, PC time) or `"YYYY-MM-DDTHH:MM"` |

```bash
curl -X POST "https://pc-power-733d2-default-rtdb.asia-southeast1.firebasedatabase.app/claude_inbox.json" \
  -d '{"type":"task_add","list":"work","title":"Send Komune invoice","pri":2,"due":"2026-12-22","from":"Claude"}'
```

## 2. Tick a task: `task_done`

```json
{ "type": "task_done", "list": "school", "title": "ArchiNEXT ILAYA", "from": "Claude" }
```

| field | required | value |
|---|---|---|
| `list` | yes | `"school"` or `"work"` |
| `title` | yes | 1–140 characters: the task's title, or a part of it |

Matching ignores case and extra spaces. It checks open tasks in that list for an exact title first, then for
titles that contain the text. Exactly one task must match. Otherwise nothing is ticked and `result` says
"no open task matches" or "N open tasks match, be more specific".

```bash
curl -X PUT "https://pc-power-733d2-default-rtdb.asia-southeast1.firebasedatabase.app/claude_inbox/tick-archinext-1.json" \
  -d '{"type":"task_done","list":"school","title":"ArchiNEXT ILAYA","from":"Claude"}'
```

## 3. Komune batch count: `batch`

```json
{ "type": "batch", "done": 140, "total": 965, "from": "Claude" }
```

| field | required | value |
|---|---|---|
| `done` | yes | whole number 0–100000: the new **total done**, not an increment |
| `total` | no | whole number 1–100000: the batch size. Leave it out to keep the current size |

This changes only the Komune batch: the active one, or the newest batch whose client contains "Komune". The
change is logged like a click on the batch card, so the pace and earnings figures stay correct. `done` cannot be
more than the total.

```bash
curl -X POST "https://pc-power-733d2-default-rtdb.asia-southeast1.firebasedatabase.app/claude_inbox.json" \
  -d '{"type":"batch","done":140,"from":"Claude"}'
```

## 4. Short note: `note`

```json
{ "type": "note", "text": "Komune sent 30 new images for the advance.", "from": "Claude" }
```

| field | required | value |
|---|---|---|
| `text` | yes | 1–280 characters |

The note is pinned to the cork board as a sticky note, below the batch card. Move it or take it down like any other note.

```bash
curl -X POST "https://pc-power-733d2-default-rtdb.asia-southeast1.firebasedatabase.app/claude_inbox.json" \
  -d '{"type":"note","text":"Komune sent 30 new images for the advance.","from":"Claude"}'
```

## Checking the result

```bash
curl "https://pc-power-733d2-default-rtdb.asia-southeast1.firebasedatabase.app/claude_inbox/<id>/applied.json"
```

Answers `null` while waiting, then for example `{"at":1797735915903,"by":"o1nz9y14","ok":true,"result":"ticked in work"}`.

PowerShell has no `curl` with these flags (its `curl` is `Invoke-WebRequest`), so use `curl.exe`, or:

```powershell
Invoke-RestMethod -Method Post -Uri "https://pc-power-733d2-default-rtdb.asia-southeast1.firebasedatabase.app/claude_inbox.json" -ContentType "application/json" -Body '{"type":"note","text":"Hello from Claude","from":"Claude"}'
```

## Sending from the cloud (scheduled Claude sessions)

Any plain HTTPS request works: no sign-in, no API key, no SDK. Send the JSON body with
`Content-Type: application/json`.

- `POST https://pc-power-733d2-default-rtdb.asia-southeast1.firebasedatabase.app/claude_inbox.json`
  answers `{"name":"<new id>"}`.
- `PUT https://pc-power-733d2-default-rtdb.asia-southeast1.firebasedatabase.app/claude_inbox/<id>.json`
  answers with the entry. Choose a fixed id per job and day, for example `komune-2026-12-21`. A scheduled run
  that fires twice then writes the same entry again instead of adding a second one, as long as the first one has
  not been applied yet.
- Then `GET .../claude_inbox/<id>/applied.json` until it is not `null` (TopBoard must be open somewhere).

The environment's network must allow the host `pc-power-733d2-default-rtdb.asia-southeast1.firebasedatabase.app`.
A refusal from the network proxy means it does not, while a timeout means TopBoard's database couldn't be reached.

Python, with nothing to install:

```python
import json, urllib.request

DB = "https://pc-power-733d2-default-rtdb.asia-southeast1.firebasedatabase.app"

def send(entry, entry_id=None):
    url = f"{DB}/claude_inbox/{entry_id}.json" if entry_id else f"{DB}/claude_inbox.json"
    req = urllib.request.Request(url, data=json.dumps(entry).encode(), method="PUT" if entry_id else "POST",
                                 headers={"Content-Type": "application/json"})
    return json.loads(urllib.request.urlopen(req, timeout=20).read())

send({"type": "batch", "done": 140, "from": "Claude"}, "komune-2026-12-21")
print(json.loads(urllib.request.urlopen(f"{DB}/claude_inbox/komune-2026-12-21/applied.json").read()))
```

## Security

Right now the live database rules leave the root open, so the inbox needs no rule of its own. Anyone with the
address can also read and write everything else, including `users/`. TopBoard's own check (`src/lib/inbox.ts`)
is what keeps the inbox to these four actions.

When you lock the database with `database.rules.json`, publish its `claude_inbox` block too. That block allows
reads only when signed in, except each entry's `applied` result. It lets anyone **create** a new entry of these
four shapes, without signing in. It allows no other changes, so the database also refuses bad shapes. Only a
signed-in TopBoard can mark entries applied. The `logs` and `users` blocks in that file are unchanged.

Code: `src/lib/inbox.ts` (shape check and apply). It is started from `start()` in `src/lib/sync.ts`.
