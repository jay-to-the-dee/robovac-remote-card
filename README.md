# RoboVac Remote Card

A Home Assistant dashboard card for driving a Eufy RoboVac by hand and switching its
cleaning mode and suction. It works with touch, a mouse or touchpad, a keyboard, and
game controllers such as PlayStation and Xbox pads.

It also adds **drive** and **cleaning mode** rows to Home Assistant's own tile card, so
one vacuum tile can carry all the controls (see [Tile card rows](#tile-card-rows)).

It's made for the [Eufy RoboVac integration](https://github.com/damacus/robovac)
(`damacus/robovac`).

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="images/remote-dark.png">
  <img alt="The remote card: a 3×3 drive pad with Start, Locate, Pause and Dock, then cleaning mode and suction buttons" src="images/remote-light.png" width="480">
</picture>

## Requirements

- The [Eufy RoboVac integration](https://github.com/damacus/robovac), set up with your vacuum.
- **For the drive arrows:** the integration's `direction` command. This is proposed in
  [damacus/robovac#674](https://github.com/damacus/robovac/pull/674) and isn't in a
  release yet. Until it is, set `drive: false`. Start, Pause, Locate, Dock, the cleaning
  modes and suction all work without it.
- Manual drive only works on models whose firmware supports it (tested on a RoboVac 30C,
  T2118).

## Installing

### Home Assistant Marketplace / HACS

1. Open the Marketplace (HACS), then the three-dot menu → **Custom repositories**.
2. Add `https://github.com/jay-to-the-dee/robovac-remote-card` with the type **Dashboard**.
3. Install **RoboVac Remote Card** and reload the browser.

### By hand

1. Copy `robovac-remote-card.js` into your Home Assistant `config/www/` folder.
2. Go to **Settings → Dashboards → ⋮ → Resources** and add
   `/local/robovac-remote-card.js` as a JavaScript module.
3. Reload the browser.

## Adding the card

It appears in the card picker as **RoboVac remote**, or add it as YAML:

```yaml
type: custom:robovac-remote-card
entity: vacuum.robovac
```

### Options

| Option | Default | Description |
|---|---|---|
| `entity` | (required) | The vacuum entity. |
| `drive` | `true` | Show the drive arrows. Set `false` if your model or integration version has no manual drive; Start, Pause, Locate and Dock are still shown. |
| `repeat_ms` | `400` | How often a held arrow re-sends its direction, in milliseconds. |
| `modes` | `[auto, edge, small_room, spot]` | Cleaning mode buttons, in order. Leave out modes your model doesn't support. |
| `fan_speeds` | the entity's `fan_speed_list` | Suction buttons. "No suction" is left out by default. |
| `battery_entity` | found on the vacuum's device | Battery sensor shown on the top line. `false` hides it. |
| `error_entity` | found on the vacuum's device | Error sensor whose text is shown when the vacuum reports an error. `false` shows just "Error". |

## Tile card rows

The same file adds two rows ("features") for Home Assistant's built-in **tile card**:

- **RoboVac drive**: arrows laid out like a keyboard's arrow keys (↑ above ← ↓ →),
  or as a cross or a single row. Press and hold to keep driving, as on the full card.
  A focused arrow also drives while Enter or Space is held.
- **RoboVac cleaning mode**: Auto, Edge, Small room and Spot. The current mode is
  highlighted while cleaning.

Combined with Home Assistant's own rows, one tile can have everything, and tapping the
tile still opens Home Assistant's vacuum dialog:

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="images/tile-dark.png">
  <img alt="A Home Assistant tile card for a vacuum with rows for start/stop/spot/locate/dock, drive arrows, cleaning modes and suction" src="images/tile-light.png" width="260">
</picture>

```yaml
type: tile
entity: vacuum.robovac
grid_options:
  rows: auto        # let the tile grow to fit the drive pad
features:
  - type: vacuum-commands
    commands: [start_pause, stop, clean_spot, locate, return_home]
  - type: custom:robovac-drive-feature
  - type: custom:robovac-mode-feature
  - type: vacuum-fan-speed
```

The drive pad is taller than Home Assistant's own rows. In a sections dashboard, give the
tile `grid_options: rows: auto` (in the card's YAML), or the
rows below it get cut off. The single-row layout (`layout: row`) doesn't need this.

In the tile card editor they're listed under **Add feature** as **RoboVac drive** and
**RoboVac cleaning mode**.

| Row | Option | Default | Description |
|---|---|---|---|
| `robovac-drive-feature` | `layout` | `keys` | `keys`: ↑ above ← ↓ → (two rows). `cross`: ↑ / ← → / ↓ (three rows). `row`: ← ↑ ↓ → in one row. |
| `robovac-drive-feature` | `repeat_ms` | `400` | How often a held arrow re-sends its direction. |
| `robovac-mode-feature` | `modes` | `[auto, edge, small_room, spot]` | Which modes to show, in order. |
| `robovac-mode-feature` | `labels` | `false` | Show the mode names next to the icons. |

Keyboard shortcuts and game controllers are only on the full card.

## Using it

- **Touch or mouse:** press and hold an arrow to keep driving. Each direction command
  only moves the robot for about a second, so the card re-sends it while the arrow is
  held.
- **Keyboard** (only while the card is on screen, and not while typing in a text
  field). On tablets and computers each button shows its key:

  | Key | Action |
  |---|---|
  | Arrow keys or W A S D | Drive (hold) |
  | Enter / Space | Start / Pause |
  | L / H | Locate / Dock (home) |
  | Q / E / R / F | Auto / Edge / Small room / Spot |
  | 1–9 | Suction, in the order shown |

  On the page showing the card, A, E and D are used by the card instead of Home
  Assistant's own shortcuts for those keys.
- **Game controller** (PlayStation or Xbox over Bluetooth or USB, or anything else the
  browser recognises; a Steam Controller usually appears as an Xbox controller while
  Steam is running):

  | Button | Action |
  |---|---|
  | Left stick or D-pad | Drive (hold) |
  | Cross / A, or Start / Options / Menu | Start, or pause while cleaning |
  | Triangle / Y | Next cleaning mode |
  | L1 / LB, R1 / RB | Auto, Spot |
  | L2 / LT, R2 / RT | Edge, Small room |
  | Circle / B | Next suction level |
  | Square / X | Locate |
  | Select / Share / View | Dock |

  The selected mode and suction light up on the card straight away.

  Tested with a PS4 DualShock 4 in Chrome and Firefox. PS5 DualSense and Xbox
  controllers use the same button layout in browsers, so they should work the same.
  If you try one, please open an issue to say how it went.

  If the vacuum reports an error while the card is on screen, the controller gives a
  short double rumble (Chrome and Edge support controller rumble).

  Press any button after the page opens: browsers only reveal a controller to a page
  once it has been used. They also only let web pages use controllers over HTTPS, so
  Home Assistant needs to be reached over HTTPS for this.
- **Status:** the top line shows the vacuum's state and battery. On an error it shows
  the reason instead, such as "Wheel stuck", and the phone vibrates briefly if the card
  is on screen (with **Vibrate** on in your Home Assistant profile). The integration
  refreshes its error sensor about once a minute, so the reason can take a moment to
  replace "Error".
- While cleaning, the current mode and suction are highlighted. Some models only report
  them while cleaning.

## How it talks to the vacuum

Every button calls a standard `vacuum` action on the entity:

| Button | Action |
|---|---|
| Start / Pause / Locate / Dock | `vacuum.start` / `pause` / `locate` / `return_to_base` |
| Arrows | `vacuum.send_command`, command `direction`, params `{direction: forward\|back\|left\|right}` |
| Auto / Edge / Small room | `vacuum.send_command`, command `autoClean` / `edgeClean` / `smallRoomClean` |
| Spot | `vacuum.clean_spot` |
| Suction | `vacuum.set_fan_speed` |

## License

MIT
