# Chain Reactor

A neon-cyber take on the classic Chain Reaction strategy game, built per the
HCLTech induction spec. **HTML, CSS, vanilla JavaScript only — no canvas,
no frameworks, no build step.**

## Run

Open `index.html` in any modern browser. Or serve the folder:

```bash
python3 -m http.server 8000
# then visit http://localhost:8000
```

URL params (optional quick config):
- `?rows=10&cols=8` — grid size (rows 4-16, cols 4-12)
- `?players=3` — 2 to 4 players
- `?ai=1,2` — comma list of player indices that are bots (0-indexed)
- `?gtime=180&ttime=15` — match seconds, turn seconds

Example: `index.html?rows=8&cols=8&players=3&ai=2&ttime=15`

A custom-game form is also available inside the welcome modal.

## File structure (per spec)

```
game_engine.js      Pure game logic. No DOM. Grid, capacity, validation,
                    Explode-on-Cap cascade with wave-by-wave logs, capture,
                    win detection, clone/restore for AI search.

state_manager.js    Session state on top of the engine: players + palette,
                    move history, undo stack, per-turn + match timers
                    (pause/resume), score, persistent leaderboard
                    (localStorage).

ui_controller.js    DOM rendering and animation. Builds CSS-grid board,
                    renders orbital "atom" elements, animates explosions
                    via class toggles + shockwave overlays, drives HUD
                    (scores, history, leaderboard, timers), modal system.

event_handler.js    Orchestrator. Wires user input → engine → UI; runs
                    the greedy 1-ply bot for AI players; WebAudio synth
                    SFX (no external assets); handles turn timeout
                    auto-move and match-timeout score win; manages
                    modal flow (welcome, restart, game-over).
```

Plus `index.html`, `styles.css`.

## What's implemented

### Normal mode (required)
- 6×12 default grid with capacity = neighbour count (2 corner / 3 edge / 4 inner)
- First-turn rule: place `capacity - 1` units on any empty cell
- Subsequent moves: only on own cells, +1 unit
- "Explode on Cap" with full chain-reaction cascade (wave-by-wave for animation)
- Capture: pieces in explosion radius switch to the exploding player
- 2-player turn-based system
- Mobile-responsive UI (board scales to viewport, stacked sidebars on narrow)
- WebAudio sound effects (no external files)
- Scoring system (units × 2 + cell-control)
- Match timer + per-turn timer with pause/resume; turn-timeout triggers
  random auto-move, match-timeout ends game on score

### Hacker mode features included
- Move History panel (every move, with chain × multiplier and captures)
- Leaderboard panel (persistent across sessions via localStorage)
- 2–4 player multiplayer (configure in welcome modal)

### Hacker++ features included
- Dynamic geometry — rows/cols configurable 4×4 up to 16×12
- Animations — placement pop, critical-cell pulse + rotating dashed border,
  explosion shake + radial shockwave, orbital atom motion
- Bot AI — greedy 1-ply lookahead minimax (you vs bot, or bots vs bots)
- Undo button (per-move snapshot stack)

### Not yet implemented
- Teleportation portal cells
- Power-ups (bombs etc.)
- Full match replay with play/pause/scrub (history is logged but no playback UI)

## Notes for reviewers

- Engine is fully decoupled from DOM and was unit-tested separately during
  development (placement, capacity, cascade, capture, clone/restore).
- The cascade emits a structured **log** of `place` and `wave` entries so the
  UI can replay it with deliberate timing — explosions don't all happen at
  once, you see the chain propagate.
- All file paths, file names, and the four-file split match the brief.
- No `<canvas>` used anywhere. Every visual is DOM + CSS.
