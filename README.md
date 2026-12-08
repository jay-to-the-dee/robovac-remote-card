# RoboVac Remote Card

A Home Assistant dashboard card for driving a Eufy RoboVac by hand and switching its
cleaning mode and suction. It works with touch, mouse, keyboard and game controllers.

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

## Using it

- **Touch or mouse:** press and hold an arrow to keep driving. Each direction command
  only moves the robot for about a second, so the card re-sends it while the arrow is
  held.
- **Keyboard** (only while the card is on screen, and not while typing in a text
  field). On tablets and computers each button shows its key:

  | Key | Action |
  |---|---|
  | Arrow keys | Drive (hold) |
  | Enter / Space | Start / Pause |
  | L / D | Locate / Dock |
  | A / E / R / S | Auto / Edge / Small room / Spot |
  | 1–9 | Suction, in the order shown |

  On the page showing the card, A, E and D are used by the card instead of Home
  Assistant's own shortcuts for those keys.
- **Game controller** (e.g. a PS4/PS5 controller paired over Bluetooth): the left
  stick or D-pad drives; Cross starts, Circle pauses, Square locates and Triangle
  docks. Browsers only let web pages use controllers over HTTPS, so Home Assistant
  needs to be reached over HTTPS for this.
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
