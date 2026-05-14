// Session state and timer management

(function (global) {
  'use strict';

  const PLAYER_PALETTE = [
    { id: 0, name: 'Player 1', color: '#ff2a6d', glow: 'rgba(255,42,109,0.55)' },
    { id: 1, name: 'Player 2', color: '#00e0ff', glow: 'rgba(0,224,255,0.55)' },
    { id: 2, name: 'Player 3', color: '#b8ff3c', glow: 'rgba(184,255,60,0.55)' },
    { id: 3, name: 'Player 4', color: '#ffb000', glow: 'rgba(255,176,0,0.55)' }
  ];

  const LS_LEADERBOARD = 'chainReactor.leaderboard.v1';

  function createState(initialConfig) {
    initialConfig = initialConfig || {};
    const cfg = {
      rows: initialConfig.rows || 12,
      cols: initialConfig.cols || 6,
      numPlayers: initialConfig.numPlayers || 2,
      gameSeconds: initialConfig.gameSeconds || 300,
      turnSeconds: initialConfig.turnSeconds || 20,
      playerNames: initialConfig.playerNames || null,
      aiPlayers: initialConfig.aiPlayers || []
    };

    const engine = global.ChainReactorEngine.create({
      rows: cfg.rows,
      cols: cfg.cols,
      numPlayers: cfg.numPlayers
    });

    // Setup players
    const players = [];
    for (let i = 0; i < cfg.numPlayers; i++) {
      const proto = PLAYER_PALETTE[i % PLAYER_PALETTE.length];
      players.push({
        id: i,
        name: (cfg.playerNames && cfg.playerNames[i]) || proto.name,
        color: proto.color,
        glow: proto.glow,
        isAI: cfg.aiPlayers.indexOf(i) !== -1,
        score: 0,
        chainCount: 0,
        maxChain: 0,
        captures: 0
      });
    }

    const history = [];
    const undoStack = [];

    const timers = {
      gameRemaining: cfg.gameSeconds,
      turnRemaining: cfg.turnSeconds,
      running: false,
      paused: false,
      tickHandle: null,
      onTick: null,
      onTurnTimeout: null,
      onGameTimeout: null
    };

    function startTimers() {
      if (timers.tickHandle) clearInterval(timers.tickHandle);
      timers.running = true;
      timers.paused = false;
      timers.tickHandle = setInterval(() => {
        if (timers.paused) return;
        timers.gameRemaining = Math.max(0, timers.gameRemaining - 1);
        timers.turnRemaining = Math.max(0, timers.turnRemaining - 1);
        if (timers.onTick) timers.onTick(timers);
        if (timers.gameRemaining === 0) {
          stopTimers();
          if (timers.onGameTimeout) timers.onGameTimeout();
          return;
        }
        if (timers.turnRemaining === 0) {
          if (timers.onTurnTimeout) timers.onTurnTimeout();
        }
      }, 1000);
    }

    function pauseTimers() { timers.paused = true; }
    function resumeTimers() { timers.paused = false; }
    function stopTimers() {
      timers.running = false;
      if (timers.tickHandle) clearInterval(timers.tickHandle);
      timers.tickHandle = null;
    }
    function resetTurnTimer() { timers.turnRemaining = cfg.turnSeconds; }

    function setTimerCallbacks(cbs) {
      if (cbs.onTick) timers.onTick = cbs.onTick;
      if (cbs.onTurnTimeout) timers.onTurnTimeout = cbs.onTurnTimeout;
      if (cbs.onGameTimeout) timers.onGameTimeout = cbs.onGameTimeout;
    }

    function tryMove(r, c) {
      const player = engine.state.currentPlayer;
      const snap = engine.clone();
      const result = engine.applyMove(r, c, player);
      if (!result.ok) return result;
      undoStack.push(snap);

      // Track chain stats
      let waveCount = 0;
      let capturedThisMove = 0;
      for (const entry of result.log) {
        if (entry.type === 'wave' && entry.explosions.length) {
          waveCount += 1;
          capturedThisMove += entry.captures.length;
        }
      }
      const p = players[player];
      if (waveCount > 0) p.chainCount += 1;
      if (waveCount > p.maxChain) p.maxChain = waveCount;
      p.captures += capturedThisMove;

      // Update scores
      for (let i = 0; i < players.length; i++) {
        players[i].score = engine.scoreOf(i);
      }

      history.push({
        r: r, c: c,
        player: player,
        time: Date.now(),
        waveCount: waveCount,
        captured: capturedThisMove,
        log: result.log
      });

      resetTurnTimer();
      return result;
    }

    function undo() {
      if (undoStack.length === 0) return false;
      const snap = undoStack.pop();
      engine.restore(snap);
      history.pop();
      for (let i = 0; i < players.length; i++) players[i].score = engine.scoreOf(i);
      resetTurnTimer();
      return true;
    }

    function readLeaderboard() {
      try {
        const raw = localStorage.getItem(LS_LEADERBOARD);
        if (!raw) return [];
        return JSON.parse(raw);
      } catch (e) { return []; }
    }
    function writeLeaderboard(list) {
      try { localStorage.setItem(LS_LEADERBOARD, JSON.stringify(list)); }
      catch (e) {}
    }
    function recordResult(winnerId, reason) {
      const list = readLeaderboard();
      const entry = {
        date: new Date().toISOString(),
        winner: winnerId === null ? null : players[winnerId].name,
        reason: reason,
        scores: players.map(p => ({ name: p.name, score: p.score, captures: p.captures, maxChain: p.maxChain }))
      };
      list.unshift(entry);
      writeLeaderboard(list.slice(0, 25));
      return list;
    }

    function reset(newCfg) {
      Object.assign(cfg, newCfg || {});
      engine.reset({ rows: cfg.rows, cols: cfg.cols, numPlayers: cfg.numPlayers });
      players.length = 0;
      for (let i = 0; i < cfg.numPlayers; i++) {
        const proto = PLAYER_PALETTE[i % PLAYER_PALETTE.length];
        players.push({
          id: i,
          name: (cfg.playerNames && cfg.playerNames[i]) || proto.name,
          color: proto.color,
          glow: proto.glow,
          isAI: cfg.aiPlayers.indexOf(i) !== -1,
          score: 0, chainCount: 0, maxChain: 0, captures: 0
        });
      }
      history.length = 0;
      undoStack.length = 0;
      timers.gameRemaining = cfg.gameSeconds;
      timers.turnRemaining = cfg.turnSeconds;
      stopTimers();
    }

    return {
      cfg: cfg,
      engine: engine,
      players: players,
      history: history,
      timers: timers,
      tryMove: tryMove,
      undo: undo,
      reset: reset,
      startTimers: startTimers,
      pauseTimers: pauseTimers,
      resumeTimers: resumeTimers,
      stopTimers: stopTimers,
      resetTurnTimer: resetTurnTimer,
      setTimerCallbacks: setTimerCallbacks,
      recordResult: recordResult,
      readLeaderboard: readLeaderboard
    };
  }

  global.ChainReactorState = {
    create: createState,
    palette: PLAYER_PALETTE
  };

})(typeof window !== 'undefined' ? window : globalThis);
