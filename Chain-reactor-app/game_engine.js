// Game engine - pure logic, no DOM

(function (global) {
  'use strict';

  // Defaults
  const DEFAULT_ROWS = 12;
  const DEFAULT_COLS = 6;

  // Helpers
  function makeCell() {
    return { count: 0, owner: null };
  }

  function inBounds(r, c, rows, cols) {
    return r >= 0 && c >= 0 && r < rows && c < cols;
  }

  function neighbours(r, c, rows, cols) {
    const out = [];
    if (r > 0)        out.push([r - 1, c]);
    if (r < rows - 1) out.push([r + 1, c]);
    if (c > 0)        out.push([r, c - 1]);
    if (c < cols - 1) out.push([r, c + 1]);
    return out;
  }

  function capacityOf(r, c, rows, cols) {
    return neighbours(r, c, rows, cols).length;
  }

  // Game state
  function createEngine(config) {
    config = config || {};
    const rows = config.rows || DEFAULT_ROWS;
    const cols = config.cols || DEFAULT_COLS;
    const numPlayers = config.numPlayers || 2;

    // Init grid
    const grid = [];
    for (let r = 0; r < rows; r++) {
      const row = [];
      for (let c = 0; c < cols; c++) row.push(makeCell());
      grid.push(row);
    }

    const state = {
      rows: rows,
      cols: cols,
      grid: grid,
      numPlayers: numPlayers,
      currentPlayer: 0,           // 0..numPlayers-1
      movesMade: Array(numPlayers).fill(0),
      totalMoves: 0,
      winner: null,
      gameOver: false,
      lastExplosions: []          // [{r,c,player,wave}] for animation
    };

    // Queries
    function capacity(r, c) {
      return capacityOf(r, c, state.rows, state.cols);
    }

    function cellAt(r, c) {
      return state.grid[r][c];
    }

    function clone() {
      // Deep clone
      const g = state.grid.map(row => row.map(cell => ({ count: cell.count, owner: cell.owner })));
      return {
        rows: state.rows,
        cols: state.cols,
        grid: g,
        numPlayers: state.numPlayers,
        currentPlayer: state.currentPlayer,
        movesMade: state.movesMade.slice(),
        totalMoves: state.totalMoves,
        winner: state.winner,
        gameOver: state.gameOver
      };
    }

    function restore(snap) {
      state.rows = snap.rows;
      state.cols = snap.cols;
      state.numPlayers = snap.numPlayers;
      state.currentPlayer = snap.currentPlayer;
      state.movesMade = snap.movesMade.slice();
      state.totalMoves = snap.totalMoves;
      state.winner = snap.winner;
      state.gameOver = snap.gameOver;
      // Restore grid
      state.grid.length = 0;
      for (let r = 0; r < snap.rows; r++) {
        const row = [];
        for (let c = 0; c < snap.cols; c++) {
          row.push({ count: snap.grid[r][c].count, owner: snap.grid[r][c].owner });
        }
        state.grid.push(row);
      }
    }

    // Validate moves
    function isFirstTurnOf(player) {
      return state.movesMade[player] === 0;
    }

    function isValidMove(r, c, player) {
      if (state.gameOver) return { ok: false, reason: 'Game over' };
      if (!inBounds(r, c, state.rows, state.cols)) return { ok: false, reason: 'Out of bounds' };
      if (player !== state.currentPlayer) return { ok: false, reason: 'Not your turn' };

      const cell = state.grid[r][c];
      if (isFirstTurnOf(player)) {
        if (cell.owner !== null) return { ok: false, reason: 'First move must be on an empty cell' };
        return { ok: true, firstTurn: true };
      }
      if (cell.owner !== player) return { ok: false, reason: 'You can only play on your own cells' };
      return { ok: true, firstTurn: false };
    }

    // Apply move and cascade
    function applyMove(r, c, player) {
      const validity = isValidMove(r, c, player);
      if (!validity.ok) return { ok: false, reason: validity.reason };

      const log = [];
      const cell = state.grid[r][c];
      let added;
      if (validity.firstTurn) {
        added = Math.max(1, capacity(r, c) - 1);
        cell.count = added;
        cell.owner = player;
      } else {
        added = 1;
        cell.count += 1;
        cell.owner = player; // (already player, but defensive)
      }
      log.push({ type: 'place', r: r, c: c, player: player, addedCount: added, newCount: cell.count });

      // Process waves of explosions
      let wave = 0;
      const MAX_WAVES = 5000; // safety
      while (wave < MAX_WAVES) {
        const toExplode = [];
        for (let i = 0; i < state.rows; i++) {
          for (let j = 0; j < state.cols; j++) {
            const cap = capacity(i, j);
            if (state.grid[i][j].count >= cap && state.grid[i][j].count > 0) {
              toExplode.push([i, j]);
            }
          }
        }
        if (toExplode.length === 0) break;

        const explosions = [];
        const captureRecords = [];
        // Drain exploding cells
        const explosionOwners = {};
        for (const [i, j] of toExplode) {
          const cap = capacity(i, j);
          const explodingOwner = state.grid[i][j].owner;
          explosionOwners[i + ',' + j] = { owner: explodingOwner, cap: cap, count: state.grid[i][j].count };
          state.grid[i][j].count -= cap; // remove cap units (handles overshoot)
          if (state.grid[i][j].count <= 0) {
            state.grid[i][j].count = 0;
            state.grid[i][j].owner = null;
          }
          explosions.push({ r: i, c: j, owner: explodingOwner });
        }
        // Distribute to neighbors
        for (const [i, j] of toExplode) {
          const info = explosionOwners[i + ',' + j];
          for (const [nr, nc] of neighbours(i, j, state.rows, state.cols)) {
            const target = state.grid[nr][nc];
            const prevOwner = target.owner;
            target.count += 1;
            if (prevOwner !== info.owner) {
              if (prevOwner !== null) {
                captureRecords.push({ r: nr, c: nc, from: prevOwner, to: info.owner });
              }
              target.owner = info.owner;
            }
          }
        }

        log.push({
          type: 'wave',
          wave: wave,
          explosions: explosions,
          captures: captureRecords
        });

        // Stop if game won
        if (checkWinAfterMove(player)) {
          break;
        }

        wave += 1;
      }

      // Update counters
      state.movesMade[player] += 1;
      state.totalMoves += 1;

      // Check win condition
      const everyonePlayed = state.movesMade.every(m => m > 0);
      if (everyonePlayed) {
        const survivors = activePlayers();
        if (survivors.length === 1) {
          state.gameOver = true;
          state.winner = survivors[0];
          log.push({ type: 'gameover', winner: state.winner });
        }
      }

      if (!state.gameOver) {
        state.currentPlayer = nextPlayer(state.currentPlayer);
      }

      return { ok: true, log: log };
    }

    function checkWinAfterMove(player) {
      const everyonePlayed = state.movesMade.every((m, i) => i === player ? true : m > 0);
      if (!everyonePlayed) return false;
      const survivors = activePlayers();
      return survivors.length === 1;
    }

    function nextPlayer(p) {
      return (p + 1) % state.numPlayers;
    }

    function activePlayers() {
      const seen = new Set();
      for (let i = 0; i < state.rows; i++) {
        for (let j = 0; j < state.cols; j++) {
          const o = state.grid[i][j].owner;
          if (o !== null) seen.add(o);
        }
      }
      return [...seen];
    }

    function countOf(player) {
      let c = 0;
      for (let i = 0; i < state.rows; i++) {
        for (let j = 0; j < state.cols; j++) {
          if (state.grid[i][j].owner === player) c += state.grid[i][j].count;
        }
      }
      return c;
    }

    function scoreOf(player) {
      // Score formula
      let units = 0, cells = 0;
      for (let i = 0; i < state.rows; i++) {
        for (let j = 0; j < state.cols; j++) {
          if (state.grid[i][j].owner === player) {
            units += state.grid[i][j].count;
            cells += 1;
          }
        }
      }
      return units * 2 + cells;
    }

    function reset(newConfig) {
      if (newConfig) {
        state.rows = newConfig.rows || state.rows;
        state.cols = newConfig.cols || state.cols;
        state.numPlayers = newConfig.numPlayers || state.numPlayers;
      }
      state.grid.length = 0;
      for (let r = 0; r < state.rows; r++) {
        const row = [];
        for (let c = 0; c < state.cols; c++) row.push(makeCell());
        state.grid.push(row);
      }
      state.currentPlayer = 0;
      state.movesMade = Array(state.numPlayers).fill(0);
      state.totalMoves = 0;
      state.winner = null;
      state.gameOver = false;
      state.lastExplosions = [];
    }

    function legalMovesFor(player) {
      const moves = [];
      if (isFirstTurnOf(player)) {
        for (let i = 0; i < state.rows; i++) {
          for (let j = 0; j < state.cols; j++) {
            if (state.grid[i][j].owner === null) moves.push([i, j]);
          }
        }
      } else {
        for (let i = 0; i < state.rows; i++) {
          for (let j = 0; j < state.cols; j++) {
            if (state.grid[i][j].owner === player) moves.push([i, j]);
          }
        }
      }
      return moves;
    }

    return {
      state: state,
      // queries
      capacity: capacity,
      cellAt: cellAt,
      isValidMove: isValidMove,
      legalMovesFor: legalMovesFor,
      activePlayers: activePlayers,
      countOf: countOf,
      scoreOf: scoreOf,
      // actions
      applyMove: applyMove,
      reset: reset,
      // serialization
      clone: clone,
      restore: restore
    };
  }

  // Expose
  global.ChainReactorEngine = {
    create: createEngine,
    capacityOf: capacityOf,
    neighbours: neighbours
  };

})(typeof window !== 'undefined' ? window : globalThis);
