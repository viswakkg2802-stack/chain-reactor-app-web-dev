// UI rendering and animations

(function (global) {
  'use strict';

  function createUI(opts) {
    const root = opts.root;
    const stateMgr = opts.stateManager;
    const onCellClick = opts.onCellClick;
    const onCommand = opts.onCommand;

    // Setup DOM
    root.innerHTML = `
      <header class="cr-topbar">
        <div class="cr-brand">
          <span class="cr-logo">⌬</span>
          <span class="cr-title">CHAIN<span class="cr-accent">·</span>REACTOR</span>
        </div>
        <div class="cr-timers">
          <div class="cr-timer cr-timer-game" id="cr-timer-game">
            <span class="cr-timer-label">MATCH</span>
            <span class="cr-timer-value" id="cr-game-time">--:--</span>
          </div>
          <div class="cr-timer cr-timer-turn" id="cr-timer-turn">
            <span class="cr-timer-label">TURN</span>
            <span class="cr-timer-value" id="cr-turn-time">--</span>
          </div>
        </div>
        <div class="cr-controls">
          <button class="cr-btn" id="cr-undo" title="Undo last move">↶ UNDO</button>
          <button class="cr-btn" id="cr-pause" title="Pause/Resume">PAUSE</button>
          <button class="cr-btn cr-btn-primary" id="cr-restart" title="New game">RESTART</button>
        </div>
      </header>

      <main class="cr-main">
        <aside class="cr-sidebar cr-sidebar-left">
          <div class="cr-panel">
            <div class="cr-panel-title">PLAYERS</div>
            <ul class="cr-players" id="cr-players"></ul>
          </div>
          <div class="cr-panel cr-panel-leaderboard">
            <div class="cr-panel-title">LEADERBOARD</div>
            <ol class="cr-leaderboard" id="cr-leaderboard"></ol>
          </div>
        </aside>

        <section class="cr-board-wrap">
          <div class="cr-board-glow"></div>
          <div class="cr-board" id="cr-board"></div>
          <div class="cr-banner" id="cr-banner"></div>
        </section>

        <aside class="cr-sidebar cr-sidebar-right">
          <div class="cr-panel">
            <div class="cr-panel-title">MOVE HISTORY</div>
            <div class="cr-history" id="cr-history"></div>
          </div>
        </aside>
      </main>

      <div class="cr-modal" id="cr-modal" hidden>
        <div class="cr-modal-card">
          <div class="cr-modal-title" id="cr-modal-title">TITLE</div>
          <div class="cr-modal-body" id="cr-modal-body"></div>
          <div class="cr-modal-actions" id="cr-modal-actions"></div>
        </div>
      </div>
    `;

    const board     = root.querySelector('#cr-board');
    const banner    = root.querySelector('#cr-banner');
    const elPlayers = root.querySelector('#cr-players');
    const elHistory = root.querySelector('#cr-history');
    const elLB      = root.querySelector('#cr-leaderboard');
    const elGameT   = root.querySelector('#cr-game-time');
    const elTurnT   = root.querySelector('#cr-turn-time');
    const btnPause  = root.querySelector('#cr-pause');
    const btnRestart= root.querySelector('#cr-restart');
    const btnUndo   = root.querySelector('#cr-undo');
    const modal     = root.querySelector('#cr-modal');
    const modalTitle= root.querySelector('#cr-modal-title');
    const modalBody = root.querySelector('#cr-modal-body');
    const modalActs = root.querySelector('#cr-modal-actions');

    btnPause.addEventListener('click',   () => onCommand && onCommand('pause-toggle'));
    btnRestart.addEventListener('click', () => onCommand && onCommand('restart'));
    btnUndo.addEventListener('click',    () => onCommand && onCommand('undo'));

    // Build board grid
    function buildBoard() {
      const rows = stateMgr.engine.state.rows;
      const cols = stateMgr.engine.state.cols;
      board.style.setProperty('--rows', rows);
      board.style.setProperty('--cols', cols);
      board.innerHTML = '';
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const cell = document.createElement('div');
          cell.className = 'cr-cell';
          cell.dataset.r = r;
          cell.dataset.c = c;
          // capacity badge in corner
          const cap = stateMgr.engine.capacity(r, c);
          cell.dataset.cap = cap;
          // pre-build atom container
          const atoms = document.createElement('div');
          atoms.className = 'cr-atoms';
          cell.appendChild(atoms);
          // pulsing ring
          const ring = document.createElement('div');
          ring.className = 'cr-ring';
          cell.appendChild(ring);
          cell.addEventListener('click', () => {
            if (onCellClick) onCellClick(r, c);
          });
          board.appendChild(cell);
        }
      }
    }

    // Render cell atoms
    function renderCell(r, c) {
      const idx = r * stateMgr.engine.state.cols + c;
      const cell = board.children[idx];
      if (!cell) return;
      const data = stateMgr.engine.state.grid[r][c];
      const cap = parseInt(cell.dataset.cap, 10);

      const atomsBox = cell.querySelector('.cr-atoms');
      atomsBox.innerHTML = '';

      cell.classList.remove('owner-0', 'owner-1', 'owner-2', 'owner-3');
      cell.classList.remove('critical');

      if (data.owner !== null && data.count > 0) {
        cell.classList.add('owner-' + data.owner);
        const color = stateMgr.players[data.owner].color;
        const glow  = stateMgr.players[data.owner].glow;
        cell.style.setProperty('--cell-color', color);
        cell.style.setProperty('--cell-glow',  glow);

        // Render atoms (up to 5)
        const visible = Math.min(data.count, 5);
        for (let k = 0; k < visible; k++) {
          const a = document.createElement('div');
          a.className = 'cr-atom cr-atom-' + visible + ' cr-atom-i-' + k;
          a.style.setProperty('--orbital-delay', (k * 0.15) + 's');
          atomsBox.appendChild(a);
        }
        if (data.count === cap - 1 && cap > 1) {
          cell.classList.add('critical');
        }
      } else {
        cell.style.removeProperty('--cell-color');
        cell.style.removeProperty('--cell-glow');
      }
    }

    function renderAll() {
      for (let r = 0; r < stateMgr.engine.state.rows; r++) {
        for (let c = 0; c < stateMgr.engine.state.cols; c++) {
          renderCell(r, c);
        }
      }
      renderPlayers();
      renderHistory();
      renderTimers();
      renderLeaderboard();
    }

    // Render players
    function renderPlayers() {
      elPlayers.innerHTML = '';
      const cur = stateMgr.engine.state.currentPlayer;
      stateMgr.players.forEach(p => {
        const li = document.createElement('li');
        li.className = 'cr-player';
        if (p.id === cur && !stateMgr.engine.state.gameOver) li.classList.add('active');
        li.style.setProperty('--p-color', p.color);
        li.style.setProperty('--p-glow', p.glow);
        li.innerHTML = `
          <div class="cr-player-dot"></div>
          <div class="cr-player-info">
            <div class="cr-player-name">${escapeHtml(p.name)}${p.isAI ? ' <span class="cr-tag">BOT</span>' : ''}</div>
            <div class="cr-player-stats">
              <span title="score">SCR <b>${p.score}</b></span>
              <span title="captures">CAP <b>${p.captures}</b></span>
              <span title="biggest chain">CHN <b>×${p.maxChain}</b></span>
            </div>
          </div>
        `;
        elPlayers.appendChild(li);
      });
    }

    // Render move history
    function renderHistory() {
      elHistory.innerHTML = '';
      const items = stateMgr.history.slice(-30).reverse();
      if (items.length === 0) {
        elHistory.innerHTML = '<div class="cr-history-empty">No moves yet. Click any empty cell to begin.</div>';
        return;
      }
      items.forEach((h, i) => {
        const idxOrig = stateMgr.history.length - i; // 1-indexed move number
        const p = stateMgr.players[h.player];
        const div = document.createElement('div');
        div.className = 'cr-history-item';
        div.style.setProperty('--p-color', p.color);
        div.innerHTML = `
          <span class="cr-history-idx">#${idxOrig}</span>
          <span class="cr-history-dot"></span>
          <span class="cr-history-text">
            <b>${escapeHtml(p.name)}</b>
            → (${h.r},${h.c})
            ${h.waveCount ? `<span class="cr-history-chain">×${h.waveCount}</span>` : ''}
            ${h.captured ? `<span class="cr-history-cap">+${h.captured}</span>` : ''}
          </span>
        `;
        elHistory.appendChild(div);
      });
    }

    // Render leaderboard
    function renderLeaderboard() {
      const list = stateMgr.readLeaderboard();
      elLB.innerHTML = '';
      if (list.length === 0) {
        elLB.innerHTML = '<li class="cr-lb-empty">No games yet.</li>';
        return;
      }
      list.slice(0, 8).forEach(entry => {
        const li = document.createElement('li');
        li.className = 'cr-lb-item';
        const top = entry.scores.slice().sort((a,b) => b.score - a.score)[0];
        const date = new Date(entry.date);
        li.innerHTML = `
          <span class="cr-lb-winner">${escapeHtml(entry.winner || 'Draw')}</span>
          <span class="cr-lb-meta">${top.score} pts · ${date.toLocaleDateString()}</span>
        `;
        elLB.appendChild(li);
      });
    }

    // Render timers
    function renderTimers() {
      const t = stateMgr.timers;
      const gm = Math.floor(t.gameRemaining / 60);
      const gs = t.gameRemaining % 60;
      elGameT.textContent = String(gm).padStart(2,'0') + ':' + String(gs).padStart(2,'0');
      elTurnT.textContent = String(t.turnRemaining).padStart(2,'0');

      // urgency colouring
      elTurnT.parentElement.classList.toggle('urgent', t.turnRemaining <= 5);
      elGameT.parentElement.classList.toggle('urgent', t.gameRemaining <= 30);
      btnPause.textContent = t.paused ? 'RESUME' : 'PAUSE';
    }

    // Animate move log
    function animateLog(log) {
      return new Promise(resolve => {
        const rows = stateMgr.engine.state.rows;
        const cols = stateMgr.engine.state.cols;
        const grid = stateMgr.engine.state.grid;

        const PLACE_MS = 220;
        const WAVE_MS  = 400;

        function neighbours(r, c) {
          const out = [];
          if (r > 0) out.push([r-1, c]);
          if (r < rows-1) out.push([r+1, c]);
          if (c > 0) out.push([r, c-1]);
          if (c < cols-1) out.push([r, c+1]);
          return out;
        }
        function capacity(r, c) { return neighbours(r, c).length; }

        let i = 0;
        function step() {
          if (i >= log.length) { resolve(); return; }
          const entry = log[i++];

          if (entry.type === 'place') {
            // apply the placement to engine grid
            const cell = grid[entry.r][entry.c];
            cell.owner = entry.player;
            cell.count = entry.newCount;

            const idx = entry.r * cols + entry.c;
            const node = board.children[idx];
            if (node) {
              node.classList.remove('placing');
              void node.offsetWidth;
              node.classList.add('placing');
              setTimeout(() => node.classList.remove('placing'), PLACE_MS);
            }
            renderCell(entry.r, entry.c);
            setTimeout(step, PLACE_MS);
            return;
          }

          if (entry.type === 'wave') {
            // Trigger explosion visuals
            for (const e of entry.explosions) {
              const idx = e.r * cols + e.c;
              const node = board.children[idx];
              if (!node) continue;
              node.classList.add('exploding');
              node.style.setProperty('--explosion-color', stateMgr.players[e.owner].color);
              const shock = document.createElement('div');
              shock.className = 'cr-shockwave';
              shock.style.setProperty('--explosion-color', stateMgr.players[e.owner].color);
              node.appendChild(shock);
              setTimeout(() => {
                node.classList.remove('exploding');
                if (shock.parentNode) shock.parentNode.removeChild(shock);
              }, WAVE_MS + 80);
            }

            // Halfway through, apply the wave to engine grid + redraw
            setTimeout(() => {
              // 1. Drain exploding cells
              const owners = {};
              for (const e of entry.explosions) {
                const cap = capacity(e.r, e.c);
                owners[e.r + ',' + e.c] = { owner: e.owner, cap: cap };
                const cell = grid[e.r][e.c];
                cell.count -= cap;
                if (cell.count <= 0) { cell.count = 0; cell.owner = null; }
              }
              // 2. Distribute to neighbours
              for (const e of entry.explosions) {
                const info = owners[e.r + ',' + e.c];
                for (const [nr, nc] of neighbours(e.r, e.c)) {
                  const t = grid[nr][nc];
                  t.count += 1;
                  t.owner = info.owner;
                }
              }
              // 3. Redraw whole board (wave can affect many cells)
              for (let r = 0; r < rows; r++) {
                for (let c = 0; c < cols; c++) renderCell(r, c);
              }
            }, WAVE_MS * 0.5);

            setTimeout(step, WAVE_MS);
            return;
          }

          // 'gameover' or other: skip
          setTimeout(step, 0);
        }

        step();
      });
    }

    // Banner
    function showBanner(text, ms) {
      banner.textContent = text;
      banner.classList.add('visible');
      if (ms) {
        setTimeout(() => banner.classList.remove('visible'), ms);
      }
    }
    function hideBanner() { banner.classList.remove('visible'); }

    // Modals
    function showModal(opts) {
      modalTitle.textContent = opts.title || '';
      modalBody.innerHTML = opts.bodyHtml || '';
      modalActs.innerHTML = '';
      (opts.actions || []).forEach(a => {
        const b = document.createElement('button');
        b.className = 'cr-btn' + (a.primary ? ' cr-btn-primary' : '');
        b.textContent = a.label;
        b.addEventListener('click', () => {
          if (a.onClick) a.onClick();
        });
        modalActs.appendChild(b);
      });
      modal.hidden = false;
      // focus first action
      setTimeout(() => {
        const first = modalActs.querySelector('button');
        if (first) first.focus();
      }, 50);
    }
    function hideModal() { modal.hidden = true; }

    // Utils
    function escapeHtml(s) {
      return String(s).replace(/[&<>"']/g, ch => ({
        '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
      }[ch]));
    }

    return {
      buildBoard: buildBoard,
      renderAll: renderAll,
      renderCell: renderCell,
      renderPlayers: renderPlayers,
      renderHistory: renderHistory,
      renderTimers: renderTimers,
      renderLeaderboard: renderLeaderboard,
      animateLog: animateLog,
      showBanner: showBanner,
      hideBanner: hideBanner,
      showModal: showModal,
      hideModal: hideModal
    };
  }

  global.ChainReactorUI = {
    create: createUI
  };

})(typeof window !== 'undefined' ? window : globalThis);