// RoboVac remote card: hold-to-drive pad, cleaning modes and suction, with
// keyboard shortcuts and game controller support.
//
// https://github.com/jay-to-the-dee/robovac-remote-card
// For the Eufy RoboVac integration (https://github.com/damacus/robovac).
// Add it to a dashboard with:
//
//   type: custom:robovac-remote-card
//   entity: vacuum.robovac
//   # Optional:
//   # drive: true          show the drive arrows (needs the "direction" command)
//   # repeat_ms: 400       how often a held arrow re-sends its direction
//   # modes: [auto, edge, small_room, spot]
//   # fan_speeds: [...]    defaults to the entity's fan_speed_list, minus "No suction"
//   # battery_entity: sensor.robovac_battery   found on the vacuum's device if not set
//   # error_entity: sensor.robovac_error       (false hides either one)
//
// The top line shows the vacuum's state and battery. On an error it shows the
// reason instead, from the integration's error sensor.
//
// Many models move for about a second per direction command, so while an
// arrow is held the command is re-sent every `repeat_ms` milliseconds.
//
// Keyboard (only while the card is on screen; ignored in text fields/dialogs):
//   arrows or W A S D drive, Enter start, Space pause, L locate, H dock,
//   Q auto, E edge, R small room, F spot, 1-9 suction.
// A, E and D replace Home Assistant's own shortcuts for those keys, but only
// on the page showing this card.
//
// Game controller (PlayStation, Xbox, or anything the browser maps to the
// standard layout): left stick or D-pad drives; Cross/A and Start/Options/Menu
// start or pause; Triangle/Y steps to the next cleaning mode; Circle/B steps
// to the next suction; Square/X locates; Select/Share/View docks; L1/LB auto,
// R1/RB spot, L2/LT edge, R2/RT small room.
// Browsers only expose controllers on HTTPS pages.
// If the vacuum reports an error while the card is on screen, the controller
// rumbles twice and the phone vibrates (if "Vibrate" is on in the HA profile).
//
// The same file also adds two rows ("card features") for Home Assistant's own
// tile card, so a single vacuum tile can carry the controls:
//
//   type: tile
//   entity: vacuum.robovac
//   features:
//     - type: vacuum-commands         # built in: start, pause, dock...
//       commands: [start_pause, stop, return_home]
//     - type: custom:robovac-drive-feature   # hold-to-drive arrows
//     - type: custom:robovac-mode-feature    # auto, edge, small room, spot
//     - type: vacuum-fan-speed        # built in: suction

const CARD_TAG = "robovac-remote-card";
const VERSION = "1.8.0";
const DRIVE_FEATURE_TAG = "robovac-drive-feature";
const MODE_FEATURE_TAG = "robovac-mode-feature";

const DIRS = {
  forward: { icon: "mdi:arrow-up-bold", label: "Forward", key: "ArrowUp", alt: "w" },
  back: { icon: "mdi:arrow-down-bold", label: "Back", key: "ArrowDown", alt: "s" },
  left: { icon: "mdi:arrow-left-bold", label: "Left", key: "ArrowLeft", alt: "a" },
  right: { icon: "mdi:arrow-right-bold", label: "Right", key: "ArrowRight", alt: "d" },
};
const KEY_TO_DIR = Object.fromEntries(
  Object.entries(DIRS).flatMap(([dir, d]) => [[d.key, dir], [d.alt, dir]])
);
const ARROW_GLYPH = { forward: "↑", back: "↓", left: "←", right: "→" };

// `key` is KeyboardEvent.key (lower case for letters); `cap` is the keycap.
const BASIC = {
  start: { icon: "mdi:play", label: "Start", service: "start", key: "Enter", cap: "Enter" },
  pause: { icon: "mdi:pause", label: "Pause", service: "pause", key: " ", cap: "Space" },
  locate: { icon: "mdi:map-marker-radius", label: "Locate", service: "locate", key: "l", cap: "L" },
  dock: { icon: "mdi:home-import-outline", label: "Dock", service: "return_to_base", key: "h", cap: "H" },
};
const MODE_DEFS = {
  auto: { icon: "mdi:robot-vacuum", label: "Auto", service: "send_command", data: { command: "autoClean" }, key: "q", cap: "Q", mode: "auto" },
  edge: { icon: "mdi:border-outside", label: "Edge", service: "send_command", data: { command: "edgeClean" }, key: "e", cap: "E", mode: "edge" },
  small_room: { icon: "mdi:floor-plan", label: "Small room", service: "send_command", data: { command: "smallRoomClean" }, key: "r", cap: "R", mode: "smallroom" },
  spot: { icon: "mdi:target", label: "Spot", service: "clean_spot", key: "f", cap: "F", mode: "spot" },
};
const DEFAULT_MODES = ["auto", "edge", "small_room", "spot"];
const FAN_ICONS = ["mdi:fan-speed-1", "mdi:fan-speed-2", "mdi:fan-speed-3"];

// Drive pad, 3×3; null is an empty cell.
const PAD = [
  ["action", "start"], ["dir", "forward"], ["action", "locate"],
  ["dir", "left"], ["action", "pause"], ["dir", "right"],
  null, ["dir", "back"], ["action", "dock"],
];

// Standard Gamepad layout: 0 Cross/A, 1 Circle/B, 2 Square/X, 3 Triangle/Y,
// 4 L1/LB, 5 R1/RB, 6 L2/LT, 7 R2/RT, 8 Select/Share/View, 9 Start/Options/Menu,
// 12-15 D-pad up/down/left/right.
const PAD_ACTIONS = {
  0: "start_pause", 1: "next_fan", 2: "locate", 3: "next_mode",
  4: "auto", 5: "spot", 6: "edge", 7: "small_room",
  8: "dock", 9: "start_pause",
};
// A mode or suction choice is shown (and stepped on from) for this long,
// until the vacuum reports it. Some models only report mode and
// suction while cleaning.
const PENDING_MS = 5000;
const PAD_DIRS = { 12: "forward", 13: "back", 14: "left", 15: "right" };
const STICK_DEADZONE = 0.5;
const GAMEPAD_OK = (() => {
  try {
    return window.isSecureContext && typeof navigator.getGamepads === "function";
  } catch (e) {
    return false;
  }
})();

// Error sensor values that mean "no error".
const NO_ERROR = new Set(["", "noerror", "none", "0", "unknown", "unavailable"]);

const batteryIcon = (level, charging) => {
  const r = Math.max(0, Math.min(100, Math.round(level / 10) * 10));
  if (charging) return r === 0 ? "mdi:battery-charging-outline" : `mdi:battery-charging-${r}`;
  return r === 100 ? "mdi:battery" : r === 0 ? "mdi:battery-outline" : `mdi:battery-${r}`;
};

const norm = (s) => String(s == null ? "" : s).toLowerCase().replace(/[\s_-]/g, "");
const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

class RoboVacRemoteCard extends HTMLElement {
  static getStubConfig(hass) {
    const entity = Object.keys((hass && hass.states) || {}).find((id) => id.startsWith("vacuum."));
    return { entity: entity || "vacuum.robovac" };
  }

  setConfig(config) {
    if (!config || !config.entity) throw new Error("entity is required");
    const modes = config.modes || DEFAULT_MODES;
    const unknown = modes.filter((m) => !MODE_DEFS[m]);
    if (unknown.length) throw new Error(`Unknown mode(s): ${unknown.join(", ")}`);
    this._config = { repeat_ms: 400, drive: true, ...config, modes };
    this._renderedFans = null;
    this._render();
  }

  set hass(hass) {
    this._hass = hass;
    // Suction buttons come from the entity, so render again once it is known.
    if (this._fanKey() !== this._renderedFans) this._render();
    else this._showCurrent();
    this._showStatus();
    const st = this._stateObj();
    const state = st && st.state;
    if (this._lastState !== undefined && state === "error" && this._lastState !== "error") this._buzz();
    this._lastState = state;
  }

  // The vacuum just reported an error: a short double rumble on any connected
  // game controller, and a "failure" haptic on the phone. Only while the card
  // is on screen.
  _buzz() {
    if (!this.isConnected || this.offsetParent === null || document.hidden) return;
    if (GAMEPAD_OK) {
      let pads = [];
      try {
        pads = Array.from(navigator.getGamepads()).filter(Boolean);
      } catch (e) {
        pads = [];
      }
      const pulse = () => {
        for (const pad of pads) {
          try {
            if (pad.vibrationActuator && pad.vibrationActuator.playEffect) {
              pad.vibrationActuator
                .playEffect("dual-rumble", { startDelay: 0, duration: 120, weakMagnitude: 0.5, strongMagnitude: 0.9 })
                .catch(() => {});
            } else if (pad.hapticActuators && pad.hapticActuators[0]) {
              pad.hapticActuators[0].pulse(0.9, 120);
            }
          } catch (e) {
            // no rumble on this controller
          }
        }
      };
      if (pads.length) {
        pulse();
        setTimeout(pulse, 240);
      }
    }
    // Home Assistant turns this into a phone vibration: through the app, or the
    // browser's Vibration API, as long as "Vibrate" is on in the user's profile.
    window.dispatchEvent(new CustomEvent("haptic", { detail: "failure" }));
  }

  getCardSize() {
    return 10;
  }

  getGridOptions() {
    return { columns: 12, min_columns: 6 };
  }

  connectedCallback() {
    this._onKeyDown = (e) => this._keyDown(e);
    this._onKeyUp = (e) => this._keyUp(e);
    this._onBlur = () => this._stop();
    // Capture phase on window runs before Home Assistant's own shortcuts.
    window.addEventListener("keydown", this._onKeyDown, true);
    window.addEventListener("keyup", this._onKeyUp, true);
    window.addEventListener("blur", this._onBlur);
    document.addEventListener("visibilitychange", this._onBlur);
    if (GAMEPAD_OK) {
      this._padPressed = {};
      this._onPadConnect = () => this._pollPads();
      window.addEventListener("gamepadconnected", this._onPadConnect);
      this._pollPads();
    }
  }

  disconnectedCallback() {
    clearTimeout(this._pendingTimer);
    window.removeEventListener("keydown", this._onKeyDown, true);
    window.removeEventListener("keyup", this._onKeyUp, true);
    window.removeEventListener("blur", this._onBlur);
    document.removeEventListener("visibilitychange", this._onBlur);
    if (this._onPadConnect) window.removeEventListener("gamepadconnected", this._onPadConnect);
    if (this._padFrame) cancelAnimationFrame(this._padFrame);
    this._padFrame = null;
    this._stop();
  }

  _stateObj() {
    return this._hass && this._config ? (this._hass.states || {})[this._config.entity] : undefined;
  }

  // The battery and error sensors: from the config, else the vacuum's device.
  _sensors() {
    const hass = this._hass;
    const ents = (hass && hass.entities) || {};
    const vac = ents[this._config.entity];
    const pick = (key, test) => {
      if (this._config[key] !== undefined) return this._config[key] || null;
      if (!vac || !vac.device_id) return null;
      return Object.keys(ents).find((id) => {
        const st = hass.states[id];
        return id.startsWith("sensor.") && ents[id].device_id === vac.device_id && st && test(id, st);
      }) || null;
    };
    return {
      battery: pick("battery_entity", (id, st) => st.attributes.device_class === "battery"),
      error: pick("error_entity", (id) => /error/i.test(id)),
    };
  }

  // State (or the error reason) and battery, on the card's top line.
  _showStatus() {
    if (!this.shadowRoot || !this._hass) return;
    const line = this.shadowRoot.querySelector(".status");
    if (!line) return;
    const hass = this._hass;
    const st = this._stateObj();
    const fmt = (s) => (hass.formatEntityState ? hass.formatEntityState(s) : s.state);
    const sensors = this._sensors();
    const isError = !!st && st.state === "error";
    let text = st ? fmt(st) : "";
    if (isError && sensors.error) {
      const es = hass.states[sensors.error];
      if (es && !NO_ERROR.has(norm(es.state))) text = es.state;
    }
    line.classList.toggle("error", isError);
    line.querySelector(".state-text").textContent = text;

    const bs = sensors.battery && hass.states[sensors.battery];
    const level = bs ? parseFloat(bs.state) : NaN;
    const battery = line.querySelector(".battery");
    battery.hidden = isNaN(level);
    if (!isNaN(level)) {
      battery.querySelector("ha-icon").setAttribute("icon", batteryIcon(level, !!st && st.state === "docked" && level < 100));
      battery.querySelector("span").textContent = fmt(bs);
      battery.classList.toggle("low", level <= 20);
    }
  }

  _fanSpeeds() {
    if (this._config.fan_speeds) return this._config.fan_speeds;
    const st = this._stateObj();
    const list = (st && st.attributes && st.attributes.fan_speed_list) || [];
    return list.filter((f) => norm(f) !== "nosuction");
  }

  _fanKey() {
    return this._config ? JSON.stringify(this._fanSpeeds()) : null;
  }

  // All buttons that run a service, by name.
  _actions() {
    const actions = { ...BASIC };
    for (const m of this._config.modes) actions[m] = MODE_DEFS[m];
    this._fanSpeeds().slice(0, 9).forEach((fan, i) => {
      actions[`fan_${i}`] = {
        icon: FAN_ICONS[i] || "mdi:fan", label: fan, service: "set_fan_speed",
        data: { fan_speed: fan }, key: String(i + 1), cap: String(i + 1), fan,
      };
    });
    return actions;
  }

  _button(kind, name) {
    const d = kind === "dir" ? DIRS[name] : this._actionMap[name];
    const tip = kind === "dir" ? `${d.label} (hold, or ${ARROW_GLYPH[name]} / ${d.alt.toUpperCase()})` : `${d.label} (${d.cap})`;
    const cap = kind === "dir" ? "" : `<kbd>${esc(d.cap)}</kbd>`;
    return `<button class="${kind}" data-kind="${kind}" data-name="${name}" title="${esc(tip)}">
      ${cap}<ha-icon icon="${d.icon}"></ha-icon><span>${esc(d.label)}</span></button>`;
  }

  _render() {
    if (!this._config) return;
    if (!this.shadowRoot) this.attachShadow({ mode: "open" });
    this._stop();
    this._actionMap = this._actions();
    this._keyMap = Object.fromEntries(
      Object.entries(this._actionMap).map(([name, a]) => [a.key, name])
    );
    this._renderedFans = this._fanKey();

    const top = this._config.drive
      ? `<div class="grid pad">${PAD.map((c) => (c ? this._button(...c) : "<div></div>")).join("")}</div>`
      : `<div class="grid basic">${Object.keys(BASIC).map((n) => this._button("action", n)).join("")}</div>`;
    const modes = this._config.modes.length
      ? `<h3>Cleaning mode</h3><div class="grid" style="grid-template-columns: repeat(${this._config.modes.length}, 1fr)">${this._config.modes.map((n) => this._button("action", n)).join("")}</div>`
      : "";
    const fanNames = Object.keys(this._actionMap).filter((n) => n.startsWith("fan_"));
    const suction = fanNames.length
      ? `<h3>Suction</h3><div class="grid" style="grid-template-columns: repeat(${Math.min(fanNames.length, 4)}, 1fr)">${fanNames.map((n) => this._button("action", n)).join("")}</div>`
      : "";

    this.shadowRoot.innerHTML = `
      <style>
        ha-card { padding: 12px; }
        .grid { display: grid; gap: 8px; }
        .pad { grid-template-columns: repeat(3, 1fr); }
        .status {
          display: flex; align-items: center; justify-content: space-between; gap: 8px;
          margin: 0 2px 12px; min-height: 24px; font-size: 14px; color: var(--secondary-text-color);
        }
        .status > span { display: flex; align-items: center; gap: 4px; min-width: 0; }
        .state-text { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .status ha-icon { --mdc-icon-size: 20px; flex: none; }
        .status .alert { display: none; }
        .status.error .state { color: var(--error-color); font-weight: 500; }
        .status.error .alert { display: inline-flex; }
        .battery.low { color: var(--warning-color); }
        .battery[hidden] { display: none; }
        .basic { grid-template-columns: repeat(4, 1fr); }
        h3 { margin: 16px 2px 8px; font-size: 14px; font-weight: 500; color: var(--secondary-text-color); }
        button {
          position: relative;
          display: flex; flex-direction: column; align-items: center; justify-content: center;
          gap: 4px; min-height: 64px; padding: 6px 4px; border-radius: 12px; cursor: pointer;
          border: 1px solid var(--divider-color);
          background: var(--secondary-background-color);
          color: var(--primary-text-color); font: inherit; font-size: 13px; line-height: 1.2;
          touch-action: none; user-select: none; -webkit-user-select: none;
          -webkit-touch-callout: none;
        }
        .pad button { min-height: 72px; }
        button.dir { background: var(--card-background-color); }
        button.dir ha-icon { --mdc-icon-size: 32px; color: var(--primary-color); }
        button.active, button.current { background: var(--primary-color); color: var(--text-primary-color, #fff); }
        button.active ha-icon, button.current ha-icon { color: var(--text-primary-color, #fff); }
        button:active:not(.dir) { filter: brightness(0.9); }
        /* Keyboard shortcut keycaps: hidden on phones (narrow, or short and touch-only). */
        kbd {
          position: absolute; top: 5px; right: 5px;
          min-width: 1.6em; padding: 1px 5px; border-radius: 5px;
          font: 600 11px/1.4 var(--code-font-family, monospace); text-align: center;
          color: var(--secondary-text-color);
          border: 1px solid var(--divider-color); border-bottom-width: 2px;
          background: var(--card-background-color);
        }
        @media (max-width: 599px), (pointer: coarse) and (max-height: 499px) {
          kbd { display: none; }
        }
      </style>
      <ha-card>
        <div class="status"><span class="state"><ha-icon class="alert" icon="mdi:alert-circle"></ha-icon><span class="state-text"></span></span><span class="battery" title="Battery" hidden><ha-icon icon="mdi:battery"></ha-icon><span></span></span></div>
        ${top}${modes}${suction}
      </ha-card>`;

    this.shadowRoot.querySelectorAll("button").forEach((btn) => {
      const { kind, name } = btn.dataset;
      btn.addEventListener("contextmenu", (e) => e.preventDefault());
      if (kind === "dir") {
        btn.addEventListener("pointerdown", (e) => {
          e.preventDefault();
          if (btn.setPointerCapture) btn.setPointerCapture(e.pointerId);
          this._start(name, "pointer");
        });
        for (const ev of ["pointerup", "pointercancel", "lostpointercapture"]) {
          btn.addEventListener(ev, () => this._stop(name));
        }
      } else {
        btn.addEventListener("click", () => {
          // Don't keep focus, or Space/Enter would also "click" this button.
          if (btn.blur) btn.blur();
          this._action(name);
        });
      }
    });
    this._showCurrent();
    this._showStatus();
  }

  // Highlight the current cleaning mode and suction. Some models (e.g. the
  // 30C) only report them while cleaning.
  _showCurrent() {
    if (!this.shadowRoot || !this._actionMap) return;
    const cur = { mode: this._currentName("mode"), fan: this._currentName("fan") };
    for (const [name, a] of Object.entries(this._actionMap)) {
      if (!a.mode && !a.fan) continue;
      const btn = this.shadowRoot.querySelector(`button[data-name="${name}"]`);
      if (btn) btn.classList.toggle("current", name === cur[a.mode ? "mode" : "fan"]);
    }
  }

  // Button names of the cleaning modes ("mode") or suction levels ("fan"), in order.
  _choices(kind) {
    return Object.keys(this._actionMap || {}).filter((n) => (kind === "mode" ? this._actionMap[n].mode : this._actionMap[n].fan));
  }

  // The selected mode or suction button: a recent controller choice, else what
  // the vacuum reports.
  _currentName(kind) {
    const p = this._pending && this._pending[kind];
    if (p && Date.now() - p.t < PENDING_MS) return p.name;
    const st = this._stateObj();
    const attrs = (st && st.attributes) || {};
    const value = norm(kind === "mode" ? attrs.mode : attrs.fan_speed);
    return this._choices(kind).find((n) => {
      const a = this._actionMap[n];
      return kind === "mode" ? a.mode === value : norm(a.fan) === value;
    });
  }

  // Step to the next cleaning mode or suction level, wrapping round.
  _cycle(kind) {
    const names = this._choices(kind);
    if (!names.length) return;
    const i = names.indexOf(this._currentName(kind));
    const next = names[(i + 1) % names.length]; // nothing selected: the first
    this._action(next);
  }

  // Show a mode/suction choice straight away, before the vacuum reports it.
  _setPending(kind, name) {
    this._pending = { ...(this._pending || {}), [kind]: { name, t: Date.now() } };
    clearTimeout(this._pendingTimer);
    this._pendingTimer = setTimeout(() => this._showCurrent(), PENDING_MS + 50);
    this._showCurrent();
  }

  // Poll connected controllers once per frame while this card is on screen.
  _pollPads() {
    if (this._padFrame || !this.isConnected) return;
    const tick = () => {
      this._padFrame = null;
      if (!this.isConnected) return;
      let pads = [];
      try {
        pads = Array.from(navigator.getGamepads()).filter(Boolean);
      } catch (e) {
        return;
      }
      if (!pads.length) {
        if (this._source === "pad") this._stop();
        return; // wait for the next gamepadconnected event
      }
      const visible = this.offsetParent !== null && !document.hidden;
      let dir = null;
      for (const pad of pads) {
        if (this._config.drive) dir = dir || this._padDirection(pad);
        for (const [idx, action] of Object.entries(PAD_ACTIONS)) {
          const down = !!(pad.buttons[idx] && pad.buttons[idx].pressed);
          const id = pad.index + ":" + idx;
          if (down && !this._padPressed[id] && visible) this._action(action);
          this._padPressed[id] = down;
        }
      }
      if (visible && dir) this._start(dir, "pad");
      else if (this._source === "pad") this._stop();
      this._padFrame = requestAnimationFrame(tick);
    };
    this._padFrame = requestAnimationFrame(tick);
  }

  _padDirection(pad) {
    for (const [idx, dir] of Object.entries(PAD_DIRS)) {
      if (pad.buttons[idx] && pad.buttons[idx].pressed) return dir;
    }
    const x = pad.axes[0] || 0;
    const y = pad.axes[1] || 0;
    if (Math.max(Math.abs(x), Math.abs(y)) < STICK_DEADZONE) return null;
    if (Math.abs(y) >= Math.abs(x)) return y < 0 ? "forward" : "back";
    return x < 0 ? "left" : "right";
  }

  _call(service, data) {
    if (!this._hass) return;
    this._hass
      .callService("vacuum", service, { entity_id: this._config.entity, ...(data || {}) })
      .catch((err) => console.warn(`${CARD_TAG}:`, err));
  }

  _drive(dir) {
    this._call("send_command", { command: "direction", params: { direction: dir } });
  }

  _action(name) {
    if (name === "next_mode" || name === "next_fan") return this._cycle(name === "next_mode" ? "mode" : "fan");
    if (name === "start_pause") {
      const st = this._stateObj();
      name = st && st.state === "cleaning" ? "pause" : "start";
    }
    const a = this._actionMap && this._actionMap[name];
    if (!a) return;
    this._call(a.service, a.data);
    if (a.mode || a.fan) this._setPending(a.mode ? "mode" : "fan", name);
  }

  _start(dir, source) {
    if (this._dir === dir) return;
    this._stop();
    this._dir = dir;
    this._source = source;
    this._highlight(dir, true);
    this._drive(dir);
    this._timer = setInterval(() => this._drive(dir), this._config.repeat_ms);
  }

  // With a direction, only stop if that direction is the one being driven.
  _stop(dir) {
    if (dir && dir !== this._dir) return;
    if (this._timer) clearInterval(this._timer);
    this._timer = null;
    if (this._dir) this._highlight(this._dir, false);
    this._dir = null;
    this._source = null;
  }

  _highlight(dir, on) {
    const btn = this.shadowRoot && this.shadowRoot.querySelector(`button[data-name="${dir}"]`);
    if (btn) btn.classList.toggle("active", on);
  }

  _ignoreKey(e) {
    if (!this.isConnected || this.offsetParent === null) return true;
    if (e.ctrlKey || e.altKey || e.metaKey) return true;
    // Don't steal keys from text fields or open dialogs.
    const path = e.composedPath ? e.composedPath() : [];
    return path.some(
      (el) =>
        el instanceof HTMLElement &&
        (el.isContentEditable ||
          ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName) ||
          el.tagName.startsWith("HA-DIALOG") ||
          el.tagName === "HA-MORE-INFO-DIALOG")
    );
  }

  _keyName(e) {
    return e.key && e.key.length === 1 ? e.key.toLowerCase() : e.key;
  }

  _keyDown(e) {
    const key = this._keyName(e);
    const dir = this._config && this._config.drive ? KEY_TO_DIR[key] : undefined;
    const action = this._keyMap && this._keyMap[key];
    if (!dir && !action) return;
    if (e.shiftKey && !dir) return;
    if (this._ignoreKey(e)) return;
    e.preventDefault(); // no page scrolling / button clicks
    e.stopPropagation(); // keep HA's own a/e/d shortcuts off this page
    if (e.repeat) return; // our own timer does the repeating
    if (dir) this._start(dir, "key");
    else this._action(action);
  }

  _keyUp(e) {
    const key = this._keyName(e);
    const dir = KEY_TO_DIR[key];
    if (dir) this._stop(dir);
    if ((dir || (this._keyMap && this._keyMap[key])) && !this._ignoreKey(e)) e.preventDefault();
  }
}

// ---------------------------------------------------------------------------
// Tile card features. Home Assistant gives each one `hass`, `context`
// ({entity_id}) and `stateObj`, and sizes it with --feature-height etc.

const FEATURE_STYLE = `
  :host { display: block; }
  .row { display: flex; gap: var(--feature-button-spacing, 12px); height: var(--feature-height, 42px); }
  /* Same look as Home Assistant's own control buttons (ha-control-button). */
  button {
    position: relative; overflow: hidden; z-index: 0;
    flex: 1 1 0; min-width: 0; height: 100%; padding: 0; margin: 0;
    display: flex; align-items: center; justify-content: center; gap: 6px;
    border: none; background: none; cursor: pointer;
    border-radius: var(--feature-border-radius, var(--ha-border-radius-md, 12px));
    color: var(--primary-text-color); font: inherit; font-size: 13px;
    font-weight: var(--ha-font-weight-medium, 500);
    --mdc-icon-size: 20px;
    touch-action: none; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none;
    -webkit-tap-highlight-color: transparent;
    transition: color 180ms ease-in-out;
  }
  button::before {
    content: ""; position: absolute; inset: 0; z-index: -1; pointer-events: none;
    background-color: var(--disabled-color, #bdbdbd); opacity: 0.2;
    transition: background-color 180ms ease-in-out, opacity 180ms ease-in-out;
  }
  button:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--secondary-text-color); }
  button.active, button.current { color: var(--text-primary-color, #fff); }
  button.active::before, button.current::before {
    background-color: var(--feature-color, var(--state-icon-color, var(--primary-color))); opacity: 1;
  }
  button span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  /* Drive pad layouts: one grid row per --feature-height. */
  .pad { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr));
    grid-auto-rows: var(--feature-height, 42px); gap: var(--feature-button-spacing, 12px) var(--feature-button-spacing, 12px); }
  .pad button { height: auto; }
  .pad .gap { visibility: hidden; }
`;

const featureEntity = (el) =>
  (el._context && el._context.entity_id) || (el._stateObj && el._stateObj.entity_id);

// Accepts both the (hass, context) and the older (stateObj) signature.
const featureSupported = (a, b) => {
  const st = b && b.entity_id ? a && a.states && a.states[b.entity_id] : a;
  const id = (st && st.entity_id) || (b && b.entity_id) || "";
  return id.startsWith("vacuum.");
};

class RoboVacFeatureBase extends HTMLElement {
  set hass(hass) { this._hass = hass; this._update(); }
  set context(ctx) { this._context = ctx; this._update(); }
  set stateObj(st) { this._stateObj = st; this._update(); }
  _state() {
    const id = featureEntity(this);
    return (this._hass && id && this._hass.states[id]) || this._stateObj;
  }
  _call(service, data) {
    const id = featureEntity(this);
    if (!this._hass || !id) return;
    this._hass
      .callService("vacuum", service, { entity_id: id, ...(data || {}) })
      .catch((err) => console.warn(`${this.localName}:`, err));
  }
  _update() {}
}

// Hold-to-drive arrows in one row: ← ↑ ↓ →.
class RoboVacDriveFeature extends RoboVacFeatureBase {
  static getStubConfig() { return { type: `custom:${DRIVE_FEATURE_TAG}` }; }

  setConfig(config) {
    if (!config) throw new Error("Invalid configuration");
    if (config.layout && !["keys", "cross", "row"].includes(config.layout)) {
      throw new Error(`Unknown layout: ${config.layout} (use keys, cross or row)`);
    }
    this._config = { repeat_ms: 400, layout: "keys", ...config };
    this._render();
  }

  _render() {
    // layout "keys" (default): ↑ above ← ↓ →, like a keyboard's arrow keys.
    // layout "cross": ↑ / ← → / ↓.  layout "row": ← ↑ ↓ → in one row.
    const layout = (this._config && this._config.layout) || "keys";
    const btn = (d) => `<button data-dir="${d}" title="${DIRS[d].label} (hold)" aria-label="${DIRS[d].label}"><ha-icon icon="${DIRS[d].icon}"></ha-icon></button>`;
    const gap = '<div class="gap"></div>';
    let html;
    if (layout === "row") html = `<div class="row">${["left", "forward", "back", "right"].map(btn).join("")}</div>`;
    else if (layout === "cross") html = `<div class="pad">${gap}${btn("forward")}${gap}${btn("left")}${gap}${btn("right")}${gap}${btn("back")}${gap}</div>`;
    else html = `<div class="pad">${gap}${btn("forward")}${gap}${btn("left")}${btn("back")}${btn("right")}</div>`;
    if (this.shadowRoot) this._stop();
    if (!this.shadowRoot) this.attachShadow({ mode: "open" });
    this.shadowRoot.innerHTML = `<style>${FEATURE_STYLE}</style>${html}`;
    this.shadowRoot.querySelectorAll("button").forEach((btn) => {
      const dir = btn.dataset.dir;
      btn.addEventListener("contextmenu", (e) => e.preventDefault());
      btn.addEventListener("click", (e) => e.stopPropagation());
      btn.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (btn.setPointerCapture) btn.setPointerCapture(e.pointerId);
        this._start(dir);
      });
      for (const ev of ["pointerup", "pointercancel", "lostpointercapture"]) {
        btn.addEventListener(ev, () => this._stop(dir));
      }
      // Keyboard users: Enter/Space on a focused arrow drives while held.
      btn.addEventListener("keydown", (e) => {
        if (e.key !== "Enter" && e.key !== " ") return;
        e.preventDefault();
        e.stopPropagation();
        if (!e.repeat) this._start(dir);
      });
      btn.addEventListener("keyup", (e) => {
        if (e.key === "Enter" || e.key === " ") this._stop(dir);
      });
    });
  }

  disconnectedCallback() { this._stop(); }

  _start(dir) {
    if (this._dir === dir) return;
    this._stop();
    this._dir = dir;
    this._mark(dir, true);
    const send = () => this._call("send_command", { command: "direction", params: { direction: dir } });
    send();
    this._timer = setInterval(send, (this._config && this._config.repeat_ms) || 400);
  }

  _stop(dir) {
    if (dir && dir !== this._dir) return;
    if (this._timer) clearInterval(this._timer);
    this._timer = null;
    if (this._dir) this._mark(this._dir, false);
    this._dir = null;
  }

  _mark(dir, on) {
    const btn = this.shadowRoot && this.shadowRoot.querySelector(`button[data-dir="${dir}"]`);
    if (btn) btn.classList.toggle("active", on);
  }
}

// Cleaning mode buttons in one row; the current mode is highlighted.
class RoboVacModeFeature extends RoboVacFeatureBase {
  static getStubConfig() { return { type: `custom:${MODE_FEATURE_TAG}` }; }

  setConfig(config) {
    if (!config) throw new Error("Invalid configuration");
    const modes = config.modes || DEFAULT_MODES;
    const unknown = modes.filter((m) => !MODE_DEFS[m]);
    if (unknown.length) throw new Error(`Unknown mode(s): ${unknown.join(", ")}`);
    this._config = { labels: false, ...config, modes };
    if (this.shadowRoot) this.shadowRoot.innerHTML = "";
    this._render();
  }

  _render() {
    if (!this.shadowRoot) this.attachShadow({ mode: "open" });
    const { modes, labels } = this._config;
    this.shadowRoot.innerHTML = `<style>${FEATURE_STYLE}</style><div class="row">${modes
      .map((m) => {
        const d = MODE_DEFS[m];
        return `<button data-mode="${m}" title="${d.label}" aria-label="${d.label}"><ha-icon icon="${d.icon}"></ha-icon>${labels ? `<span>${esc(d.label)}</span>` : ""}</button>`;
      })
      .join("")}</div>`;
    this.shadowRoot.querySelectorAll("button").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const d = MODE_DEFS[btn.dataset.mode];
        this._call(d.service, d.data);
      });
    });
    this._update();
  }

  _update() {
    if (!this.shadowRoot || !this._config) return;
    const st = this._state();
    const mode = norm(st && st.attributes && st.attributes.mode);
    this.shadowRoot.querySelectorAll("button").forEach((btn) => {
      btn.classList.toggle("current", MODE_DEFS[btn.dataset.mode].mode === mode);
    });
  }
}

if (!customElements.get(CARD_TAG)) {
  console.info(`%c${CARD_TAG} ${VERSION}`, "font-weight: 600");
  customElements.define(CARD_TAG, RoboVacRemoteCard);
  window.customCards = window.customCards || [];
  window.customCards.push({
    type: CARD_TAG,
    name: "RoboVac remote",
    description: "Hold-to-drive pad, cleaning modes and suction for a Eufy RoboVac, with keyboard and controller support.",
    documentationURL: "https://github.com/jay-to-the-dee/robovac-remote-card",
  });
}

if (!customElements.get(DRIVE_FEATURE_TAG)) {
  customElements.define(DRIVE_FEATURE_TAG, RoboVacDriveFeature);
  customElements.define(MODE_FEATURE_TAG, RoboVacModeFeature);
  window.customCardFeatures = window.customCardFeatures || [];
  window.customCardFeatures.push(
    { type: DRIVE_FEATURE_TAG, name: "RoboVac drive", supported: featureSupported, configurable: false },
    { type: MODE_FEATURE_TAG, name: "RoboVac cleaning mode", supported: featureSupported, configurable: false }
  );
}
