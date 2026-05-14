// Main event handler and game orchestration

(function (global) {
  'use strict';

  // Web Audio sound effects
  const Sound = (function () {
    let ctx = null;
    let muted = false;
    function ensure() {
      if (!ctx) {
        try { ctx = new (window.AudioContext || window.webkitAudioContext)(); }
        catch (e) { ctx = null; }
      }
      if (ctx && ctx.state === 'suspended') ctx.resume();
      return ctx;
    }
    function tone(freq, dur, type, vol) {
      if (muted) return;
      const c = ensure(); if (!c) return;
      const t0 = c.currentTime;
      const osc = c.createOscillator();
      const g = c.createGain();
      osc.type = type || 'sine';
      osc.frequency.setValueAtTime(freq, t0);
      g.gain.setValueAtTime(0, t0);
      g.gain.linearRampToValueAtTime(vol || 0.18, t0 + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      osc.connect(g).connect(c.destination);
      osc.start(t0);
      osc.stop(t0 + dur + 0.02);
    }
    function chord(freqs, dur, type, vol) {
      freqs.forEach(f => tone(f, dur, type, vol));
    }
    function sweep(f0, f1, dur, type, vol) {
      if (muted) return;
      const c = ensure(); if (!c) return;
      const t0 = c.currentTime;
      const osc = c.createOscillator();
      const g = c.createGain();
      osc.type = type || 'sawtooth';
      osc.frequency.setValueAtTime(f0, t0);
      osc.frequency.exponentialRampToValueAtTime(f1, t0 + dur);
      g.gain.setValueAtTime(0, t0);
      g.gain.linearRampToValueAtTime(vol || 0.16, t0 + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      osc.connect(g).connect(c.destination);
      osc.start(t0);
      osc.stop(t0 + dur + 0.02);
    }
    return {
      place: () => tone(520, 0.09, 'square', 0.10),
      explode: () => { sweep(420, 90, 0.32, 'sawtooth', 0.20); tone(180, 0.18, 'triangle', 0.12); },
      chain: (n) => chord([440 + n*40, 660 + n*40], 0.18, 'triangle', 0.10),
      win: () => { chord([523, 659, 784], 0.5, 'triangle', 0.18); setTimeout(() => chord([659, 784, 988], 0.6, 'triangle', 0.18), 220); },
      tick: () => tone(900, 0.04, 'square', 0.08),
      invalid: () => tone(140, 0.12, 'sawtooth', 0.10),
      toggleMute: () => { muted = !muted; return muted; },
      isMuted: () => muted
    };
  })();

  // AI move selection
  function pickBotMove(state) {
    const player = state.engine.state.currentPlayer;
    const moves = state.engine.legalMovesFor(player);
    if (moves.length === 0) return null;

    let bestScore = -Infinity;
    let bestMove = moves[0];
    for (const [r, c] of moves) {
      const snap = state.engine.clone();
      const res = state.engine.applyMove(r, c, player);
      if (!res.ok) { state.engine.restore(snap); continue; }
      let score = state.engine.scoreOf(player);
      // subtract opponents
      for (let p = 0; p < state.engine.state.numPlayers; p++) {
        if (p !== player) score -= state.engine.scoreOf(p) * 0.9;
      }
      // bonus if we won
      if (state.engine.state.gameOver && state.engine.state.winner === player) {
        score += 1000;
      }
      // capacity-edge bonus: filling a critical cell of ours is risky for opponent
      if (state.engine.state.grid[r][c].count === state.engine.capacity(r, c) - 1) {
        score += 1;
      }
      state.engine.restore(snap);
      if (score > bestScore) { bestScore = score; bestMove = [r, c]; }
    }
    return bestMove;
  }

  // Initialize game
  function init() {
    const rootEl = document.getElementById('app');

    // Parse URL parameters
    const params = new URLSearchParams(location.search);
    const initialCfg = {
      rows: clampInt(params.get('rows'), 12, 4, 16),
      cols: clampInt(params.get('cols'), 6, 4, 12),
      numPlayers: clampInt(params.get('players'), 2, 2, 4),
      gameSeconds: clampInt(params.get('gtime'), 300, 60, 1800),
      turnSeconds: clampInt(params.get('ttime'), 20, 5, 120)
    };
    const aiList = (params.get('ai') || '').split(',').map(s => parseInt(s, 10)).filter(n => !isNaN(n));
    initialCfg.aiPlayers = aiList;

    // Create state and UI
    const stateMgr = global.ChainReactorState.create(initialCfg);
    const ui = global.ChainReactorUI.create({
      root: rootEl,
      stateManager: stateMgr,
      onCellClick: handleCellClick,
      onCommand: handleCommand
    });

    let busy = false;       // true during animation (lock input)
    let started = false;    // becomes true after first move

    // Timer callbacks
    stateMgr.setTimerCallbacks({
      onTick: () => {
        ui.renderTimers();
        if (stateMgr.timers.turnRemaining <= 5 && stateMgr.timers.turnRemaining > 0) {
          Sound.tick();
        }
      },
      onTurnTimeout: () => {
        // Auto-move on timeout
        if (busy || stateMgr.engine.state.gameOver) return;
        const p = stateMgr.engine.state.currentPlayer;
        const legal = stateMgr.engine.legalMovesFor(p);
        if (legal.length === 0) return;
        const pick = legal[Math.floor(Math.random() * legal.length)];
        ui.showBanner(`⏱ ${stateMgr.players[p].name} timed out — auto-move`, 1200);
        performMove(pick[0], pick[1]);
      },
      onGameTimeout: () => {
        endGameByTimeout();
      }
    });

    ui.buildBoard();
    ui.renderAll();
    showWelcomeModal();

    // Input handlers
    function handleCellClick(r, c) {
      if (busy) return;
      if (stateMgr.engine.state.gameOver) return;
      const p = stateMgr.engine.state.currentPlayer;
      if (stateMgr.players[p].isAI) return; // bot's turn — ignore clicks
      if (stateMgr.timers.paused) {
        ui.showBanner('Game is paused', 900);
        return;
      }
      const validity = stateMgr.engine.isValidMove(r, c, p);
      if (!validity.ok) {
        Sound.invalid();
        ui.showBanner(validity.reason, 900);
        return;
      }
      performMove(r, c);
    }

    function handleCommand(cmd) {
      if (cmd === 'pause-toggle') {
        if (!started) return;
        if (stateMgr.engine.state.gameOver) return;
        if (stateMgr.timers.paused) {
          stateMgr.resumeTimers();
          ui.hideBanner();
        } else {
          stateMgr.pauseTimers();
          ui.showBanner('⏸ PAUSED');
        }
        ui.renderTimers();
      } else if (cmd === 'restart') {
        showRestartModal();
      } else if (cmd === 'undo') {
        if (busy) return;
        if (stateMgr.engine.state.gameOver) return;
        if (stateMgr.history.length === 0) {
          ui.showBanner('Nothing to undo', 800);
          return;
        }
        if (stateMgr.undo()) {
          ui.renderAll();
          ui.showBanner('↶ Move undone', 700);
        }
      }
    }

    // Execute move with animation
    function performMove(r, c) {
      // Snapshot, advance, replay with animation
      const before = stateMgr.engine.clone();
      const res = stateMgr.tryMove(r, c);
      if (!res.ok) {
        Sound.invalid();
        ui.showBanner(res.reason || 'Invalid', 700);
        return;
      }
      const after = stateMgr.engine.clone();   // post-move target state
      const log = res.log;

      // Restore to pre-move state for animation
      stateMgr.engine.restore(before);
      ui.renderAll();

      busy = true;
      if (!started) {
        started = true;
        stateMgr.startTimers();
      }
      Sound.place();

      // Sync sound effects with animation
      let chainIdx = 0;
      for (const entry of log) {
        if (entry.type === 'wave' && entry.explosions.length > 0) {
          chainIdx += 1;
          setTimeout(((idx) => () => {
            Sound.explode();
            Sound.chain(idx);
          })(chainIdx), 220 + chainIdx * 360);
        }
      }

      ui.animateLog(log).then(() => {
        // Sync engine to post-move state
        stateMgr.engine.restore(after);
        ui.renderAll();
        busy = false;
        if (stateMgr.engine.state.gameOver) {
          handleGameOver();
          return;
        }
        const next = stateMgr.engine.state.currentPlayer;
        if (stateMgr.players[next].isAI) {
          setTimeout(triggerBot, 500);
        }
      });
    }

    function triggerBot() {
      if (busy || stateMgr.engine.state.gameOver) return;
      const move = pickBotMove(stateMgr);
      if (!move) return;
      ui.showBanner(`🤖 ${stateMgr.players[stateMgr.engine.state.currentPlayer].name} thinking...`, 400);
      setTimeout(() => performMove(move[0], move[1]), 300);
    }

    // Game over handling
    function handleGameOver() {
      stateMgr.stopTimers();
      const w = stateMgr.engine.state.winner;
      Sound.win();
      const winner = stateMgr.players[w];
      ui.showBanner(`✦ ${winner.name.toUpperCase()} WINS ✦`);
      stateMgr.recordResult(w, 'elimination');
      ui.renderLeaderboard();
      setTimeout(showGameOverModal.bind(null, winner, 'elimination'), 900);
    }

    function endGameByTimeout() {
      // Whoever has the highest score wins
      let bestScore = -Infinity;
      let bestPlayer = null;
      let tie = false;
      for (const p of stateMgr.players) {
        if (p.score > bestScore) { bestScore = p.score; bestPlayer = p; tie = false; }
        else if (p.score === bestScore) tie = true;
      }
      stateMgr.engine.state.gameOver = true;
      if (!tie) stateMgr.engine.state.winner = bestPlayer.id;
      Sound.win();
      const txt = tie ? '⏱ TIME OUT — TIE'
                      : `⏱ TIME — ${bestPlayer.name.toUpperCase()} WINS ON SCORE`;
      ui.showBanner(txt);
      stateMgr.recordResult(tie ? null : bestPlayer.id, 'timeout');
      ui.renderLeaderboard();
      setTimeout(showGameOverModal.bind(null, tie ? null : bestPlayer, 'timeout'), 900);
    }

    // Dialog modals
    function showWelcomeModal() {
      const numP = stateMgr.cfg.numPlayers;
      const grid = stateMgr.cfg.rows + '×' + stateMgr.cfg.cols;
      ui.showModal({
        title: 'CHAIN REACTOR',
        bodyHtml: `
          <p class="cr-modal-tagline">Detonate cells. Capture the board. Last reactor standing wins.</p>
          <div class="cr-modal-config">
            <div><span>GRID</span><b>${grid}</b></div>
            <div><span>PLAYERS</span><b>${numP}</b></div>
            <div><span>TURN</span><b>${stateMgr.cfg.turnSeconds}s</b></div>
            <div><span>MATCH</span><b>${Math.floor(stateMgr.cfg.gameSeconds/60)}m</b></div>
          </div>
          <p class="cr-modal-help">
            <b>How to play.</b> On your first move, click any empty cell. After that, only your own cells.
            Each click adds one element. When a cell reaches its neighbour-count, it explodes — sending
            one unit to each neighbour and converting them to your colour. Chain reactions are everything.
          </p>
          <details class="cr-modal-cfg">
            <summary>Custom Game</summary>
            <div class="cr-modal-form">
              <label>Rows <input type="number" id="cfg-rows" min="4" max="16" value="${stateMgr.cfg.rows}"></label>
              <label>Cols <input type="number" id="cfg-cols" min="4" max="12" value="${stateMgr.cfg.cols}"></label>
              <label>Players <input type="number" id="cfg-players" min="2" max="4" value="${numP}"></label>
              <label>Turn (s) <input type="number" id="cfg-turn" min="5" max="120" value="${stateMgr.cfg.turnSeconds}"></label>
              <label>Match (s) <input type="number" id="cfg-game" min="60" max="1800" value="${stateMgr.cfg.gameSeconds}"></label>
              <label class="cr-cb"><input type="checkbox" id="cfg-ai1"> P2 is BOT</label>
              <label class="cr-cb"><input type="checkbox" id="cfg-ai2"> P3 is BOT</label>
              <label class="cr-cb"><input type="checkbox" id="cfg-ai3"> P4 is BOT</label>
            </div>
          </details>
        `,
        actions: [
          { label: 'BEGIN', primary: true, onClick: () => {
              applyCustomConfigFromModal();
              ui.hideModal();
            } }
        ]
      });
    }

    function applyCustomConfigFromModal() {
      const get = (id) => document.getElementById(id);
      const rows = clampInt(get('cfg-rows') && get('cfg-rows').value, stateMgr.cfg.rows, 4, 16);
      const cols = clampInt(get('cfg-cols') && get('cfg-cols').value, stateMgr.cfg.cols, 4, 12);
      const pls  = clampInt(get('cfg-players') && get('cfg-players').value, stateMgr.cfg.numPlayers, 2, 4);
      const tt   = clampInt(get('cfg-turn') && get('cfg-turn').value, stateMgr.cfg.turnSeconds, 5, 120);
      const gt   = clampInt(get('cfg-game') && get('cfg-game').value, stateMgr.cfg.gameSeconds, 60, 1800);
      const ais = [];
      if (get('cfg-ai1') && get('cfg-ai1').checked) ais.push(1);
      if (get('cfg-ai2') && get('cfg-ai2').checked && pls >= 3) ais.push(2);
      if (get('cfg-ai3') && get('cfg-ai3').checked && pls >= 4) ais.push(3);
      stateMgr.reset({ rows, cols, numPlayers: pls, turnSeconds: tt, gameSeconds: gt, aiPlayers: ais });
      started = false;
      busy = false;
      ui.buildBoard();
      ui.renderAll();
    }

    function showRestartModal() {
      stateMgr.pauseTimers();
      ui.showModal({
        title: 'RESTART',
        bodyHtml: '<p>Begin a new match? Current progress will be lost.</p>',
        actions: [
          { label: 'Cancel', onClick: () => { ui.hideModal(); stateMgr.resumeTimers(); } },
          { label: 'New Match', primary: true, onClick: () => {
              ui.hideModal();
              stateMgr.reset();
              started = false;
              busy = false;
              ui.buildBoard();
              ui.renderAll();
              showWelcomeModal();
            } }
        ]
      });
    }

    function showGameOverModal(winner, reason) {
      const scores = stateMgr.players.slice().sort((a,b) => b.score - a.score);
      const rows = scores.map((p, i) => `
        <tr style="--p-color:${p.color}">
          <td>${i+1}</td>
          <td><span class="cr-dot"></span>${escapeHtml(p.name)}</td>
          <td><b>${p.score}</b></td>
          <td>${p.captures}</td>
          <td>×${p.maxChain}</td>
        </tr>
      `).join('');
      ui.showModal({
        title: winner ? winner.name + ' WINS' : 'DRAW',
        bodyHtml: `
          <p class="cr-modal-tagline">${reason === 'timeout' ? 'Game ended on the match timer.' : 'Total board domination.'}</p>
          <table class="cr-results">
            <thead><tr><th>#</th><th>Player</th><th>Score</th><th>Cap</th><th>Chain</th></tr></thead>
            <tbody>${rows}</tbody>
          </table>
        `,
        actions: [
          { label: 'Close', onClick: () => ui.hideModal() },
          { label: 'New Match', primary: true, onClick: () => {
              ui.hideModal();
              stateMgr.reset();
              started = false;
              busy = false;
              ui.buildBoard();
              ui.renderAll();
              showWelcomeModal();
            } }
        ]
      });
    }
  }

  // Utilities
  function clampInt(v, def, lo, hi) {
    const n = parseInt(v, 10);
    if (isNaN(n)) return def;
    return Math.max(lo, Math.min(hi, n));
  }
  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, ch => ({
      '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
    }[ch]));
  }

  // Start
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

})(typeof window !== 'undefined' ? window : globalThis);
