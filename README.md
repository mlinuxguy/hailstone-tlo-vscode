# Hailstone TLO for VS Code

VS Code completion and hover documentation for Hailstone top-level objects
(TLOs) inside `${...}` strings, for Python scripts, Lua scripts (`mq.parse`
or `${...}` in strings, plus native `mq.TLO.…` chains) and Hailstone scripts
(`.mac`, `.hscript`).

```python
mq.parse("${Me.Level}")                   # completes Level, Levitate, ...
mq.parse("${Target.Buff[1].}")            # completes Spell, Duration, ... (buffs inherit spell)
mq.parse("${Me.Inventory[head].Item.}")   # completes Name, ID, ... (item chains)
```

```lua
local level = mq.parse("${Me.Level}")     -- completes Level, Levitate, ...
local buff = mq.parse("${Target.Buff[1].Duration}")
local native = mq.TLO.Me.Level()          -- native Lua chains complete too
local spell = mq.TLO.Target.Buff(1).Duration.TotalSeconds()
```

The extension bundles a static catalogue generated from the Hailstone
documentation, so it works offline and does not need a running client.

## What it does

- **Completion** — type `${` inside a string (or press `Ctrl+Space` inside an
  existing `${...}` path), then `Tab` to complete roots, members, nested
  indices and inherited members. Matching is case-insensitive, like TLOs
  themselves.
- **Hover** — hover a completed path such as `${Me.Level}` or
  `${Target.Buff[1].Duration}` to see its result type and documentation.
- **Native Lua TLO chains** — in `.lua` files, `mq.TLO.` completes roots and
  members with Lua syntax: indexing members insert as `Buff($1)`, value members
  as `Level()`, and complex members stop so you can chain with `.`. Hover works
  on `mq.TLO.Me.Level()` and `mq.TLO.Target.Buff(1).Duration` too. The shared
  catalogue and `${...}` logic stay language-neutral; Lua syntax lives in a
  separate adapter (`lib/lua-tlo.js`).
- **Hailstone script highlighting** — registers `.mac` and `.hscript` with a
  minimal grammar for `#` comments, strings, `${...}` and numbers.
- **Optional runtime registry dump** — point `hailstoneTlo.registryDump` at
  `tlodump --out FILE` output to merge exact result types, members and
  load-time add-on TLOs that are not in the static docs catalogue.
- **Optional server TLO policy** — point `hailstoneTlo.serverConfig` at a
  Hailstone server `.cfg` to hide roots blocked by its `[tlos]` section.
- Works in VS Code Restricted Mode (it only reads bundled data, the current
  document and any configured local files).

Example: `${Me.Inventory[head].Item.Name}`, `${Window[Chat].Open}`,
`${Target.Buff[1].Duration}`, `${FindItem[item].ID}`.

## Install

Requires VS Code 1.85 or newer. No Marketplace account or publishing is
needed.

1. Download the latest `.vsix` from the
   [Releases page](https://github.com/mlinuxguy/hailstone-tlo-vscode/releases).
2. Install it with either:
   - **VS Code UI:** Extensions view → `...` menu → **Install from VSIX...** →
     select `hailstone-tlo-0.2.2.vsix`.
   - **Command line:**
     ```sh
     code --install-extension hailstone-tlo-0.2.2.vsix --force
     ```
     On Windows, `code` is usually
     `%LOCALAPPDATA%\Programs\Microsoft VS Code\bin\code.cmd`.
3. Run **Developer: Reload Window** if the extension was already open.

> The extension is not signed by the Marketplace. VS Code may ask you to
> confirm installing an extension from a VSIX; accept it. To update, install
> the newer `.vsix` with `--force` and reload the window.

### Install from source without packaging

Clone this repository, then either run `npm test` and package it with
`npx @vscode/vsce package --allow-missing-repository --skip-license`, or copy
the folder to `%USERPROFILE%\.vscode\extensions\hailstone.hailstone-tlo-0.2.2\`
and reload VS Code.

## Usage

- Open a Python file (`.py`), Lua file (`.lua`) or Hailstone script (`.mac`,
  `.hscript`).
- Type `mq.parse("${` (or any string containing `${`) and start typing a TLO
  name. Suggestions appear as you type; `Tab` accepts.
- In Lua, type `mq.TLO.` and pick a root, then continue with `.` after members.
  Indexed members insert `($1)` with the snippet cursor inside the parentheses.
- Or press `Ctrl+Space` inside an existing `${...}` path to list the available
  roots.
- Hover a finished `${...}` path (or a Lua `mq.TLO.…` chain) to see what it
  yields.

If Tab inserts a tab instead:

1. Check that **Hailstone TLO** is enabled in the Extensions view (not
   "Disabled in Restricted Mode" or "Disabled in Workspace").
2. Press `Ctrl+Space` explicitly inside `${...}` — VS Code does not always
   open suggestions on typing inside a string literal.
3. Run **Developer: Reload Window** after installing or upgrading.

## Settings

| Setting | Default | Meaning |
| --- | --- | --- |
| `hailstoneTlo.dataPath` | `""` | Path to a `tlo.json` catalogue to use instead of the bundled one. |
| `hailstoneTlo.registryDump` | `""` | Path to a JSON dump from `tlodump --out FILE`; merged over the bundled catalogue at runtime. |
| `hailstoneTlo.serverConfig` | `""` | Path to a Hailstone server `.cfg`; its `[tlos]` section filters completion. |

`[tlos]` follows the client's `TloRules`:

- `default = allow | deny`
- `allow = Me, Target, ...`
- `block = ...`
- `addon_allow = owner/repo:TLO, ...` (modelled by the policy API; generic
  editor completion has no verified add-on identity, so it applies the base
  rules only).

Blocked roots are hidden from completion. The server config file is re-read
when its modification time changes.

## Development

```sh
node --test test/tlo.test.js
npx @vscode/vsce package --allow-missing-repository --skip-license
```

The language-neutral extension logic is in `lib/tlo.js` (no `vscode` import, so
it is unit testable). `lib/lua-tlo.js` is a pure Lua adapter that translates
native `mq.TLO.…` chains into the canonical form for `lib/tlo.js` and renders
completion insertions in Lua syntax. `extension.js` wires completion and hover
providers. `data/tlo.json` is the bundled catalogue.

### Updating the catalogue

The catalogue is maintained in the Hailstone client repository:

```sh
# in a hailstone-client checkout
python3 tools/gen_tlo_catalog.py
# copies tools/tlo-vscode/data/tlo.json into this repository
```

The generator reads `docs/scripting-reference.md` and cross-checks the roots
registered in `src/mq/tlo_game.cpp`. To dump the live client registry for
comparison or for `hailstoneTlo.registryDump`:

```sh
cmake --build build --config RelWithDebInfo --target tlodump
./build/RelWithDebInfo/tlodump.exe --out C:/path/to/tlo_registry.json
python3 tools/gen_tlo_catalog.py --dump C:/path/to/tlo_registry.json --check
```

## Relationship to Hailstone

This repository is the standalone distribution of the extension that also
lives at `tools/tlo-vscode` in
[mlinuxguy/hailstone-client](https://github.com/mlinuxguy/hailstone-client),
where the catalogue generator and CI sync check are kept.

## License

MIT
