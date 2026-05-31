// ============================================================
// 中国军棋 - Chinese Army Chess (Human vs AI)
// ============================================================

const ROWS = 12;
const COLS = 5;
const CELL_SIZE = 58;
const BOARD_X = 30;
const BOARD_Y = 30;

// Piece definitions: id, name (Chinese), rank (higher = stronger), count, movable
const PIECE_DEFS = [
  { id: 'commander', name: '司令', rank: 9, count: 1, movable: true  },
  { id: 'general',   name: '军长', rank: 8, count: 1, movable: true  },
  { id: 'division',  name: '师长', rank: 7, count: 2, movable: true  },
  { id: 'brigade',   name: '旅长', rank: 6, count: 2, movable: true  },
  { id: 'regiment',  name: '团长', rank: 5, count: 2, movable: true  },
  { id: 'battalion', name: '营长', rank: 4, count: 2, movable: true  },
  { id: 'company',   name: '连长', rank: 3, count: 3, movable: true  },
  { id: 'platoon',   name: '排长', rank: 2, count: 3, movable: true  },
  { id: 'engineer',  name: '工兵', rank: 1, count: 3, movable: true  },
  { id: 'bomb',      name: '炸弹', rank: -1, count: 2, movable: true  },
  { id: 'mine',      name: '地雷', rank: -2, count: 3, movable: false },
  { id: 'flag',      name: '军棋', rank: -3, count: 1, movable: false },
];

// Lookup map
const PIECE_MAP = {};
for (const p of PIECE_DEFS) PIECE_MAP[p.id] = p;

// Board special positions
const HEADQUARTERS = {
  red:  [{row: 0, col: 1}, {row: 0, col: 3}],
  blue: [{row: 11, col: 1}, {row: 11, col: 3}],
};

const CAMPS = [
  {row: 2, col: 1}, {row: 2, col: 3}, {row: 4, col: 1}, {row: 4, col: 3},
  {row: 7, col: 1}, {row: 7, col: 3}, {row: 9, col: 1}, {row: 9, col: 3},
];

const RAILWAY_ROWS = new Set([1, 5, 6, 10]);
const RAILWAY_COLS = new Set([0, 4]);

// ============================================================
// Game state
// ============================================================

let board = [];              // board[row][col] = { player, pieceId } | null
let gamePhase = 'setup';     // 'setup' | 'playing' | 'over'
let currentPlayer = 'red';
let winner = null;

// Setup state
let selectedSetupPiece = null;  // piece id currently selected in tray
let redPieceCounts = {};        // { pieceId: remaining count }
let redSetupDone = false;

// Play state
let selectedCell = null;        // {row, col}
let validMoves = [];
let battleLogMessage = '';

// ============================================================
// Helpers
// ============================================================

function inBounds(r, c) { return r >= 0 && r < ROWS && c >= 0 && c < COLS; }
function isCamp(r, c) { return CAMPS.some(p => p.row === r && p.col === c); }
function isHQ(player, r, c) { return HEADQUARTERS[player].some(p => p.row === r && p.col === c); }
function isOnRailway(r, c) { return RAILWAY_ROWS.has(r) || RAILWAY_COLS.has(c); }
function isRedZone(r) { return r <= 5; }
function isBlueZone(r) { return r >= 6; }
function getBackRows(p) { return p === 'red' ? [0, 1] : [10, 11]; }
function getFrontRow(p) { return p === 'red' ? 5 : 6; }

function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
}

// ============================================================
// Board init
// ============================================================

function initBoard() {
  board = Array.from({length: ROWS}, () => Array(COLS).fill(null));
}

function buildPieceCounts() {
  const counts = {};
  for (const p of PIECE_DEFS) counts[p.id] = p.count;
  return counts;
}

// ============================================================
// Setup validation
// ============================================================

function isValidSetup(player, pieceId, r, c) {
  if (!inBounds(r, c)) return false;
  if (board[r][c] !== null) return false;

  const zoneMin = player === 'red' ? 0 : 6;
  const zoneMax = player === 'red' ? 5 : 11;
  if (r < zoneMin || r > zoneMax) return false;

  if (pieceId === 'flag') return isHQ(player, r, c);
  if (pieceId === 'mine') return getBackRows(player).includes(r);
  if (pieceId === 'bomb') return r !== getFrontRow(player);

  return true;
}

// ============================================================
// Movement
// ============================================================

function getMoveTargets(r, c) {
  const cell = board[r][c];
  if (!cell) return [];
  if (!PIECE_MAP[cell.pieceId].movable) return [];

  const moves = [];
  const player = cell.player;
  const dirs = [[-1, 0], [1, 0], [0, -1], [0, 1]];

  for (const [dr, dc] of dirs) {
    const nr = r + dr;
    const nc = c + dc;
    if (!inBounds(nr, nc)) continue;
    const target = board[nr][nc];
    if (target && target.player === player) continue;
    if (target && isCamp(nr, nc)) continue;
    moves.push({row: nr, col: nc});
  }

  // Engineer railway movement
  if (cell.pieceId === 'engineer' && isOnRailway(r, c)) {
    for (const [dr, dc] of dirs) {
      let nr = r + dr;
      let nc = c + dc;

      while (inBounds(nr, nc)) {
        const target = board[nr][nc];
        if (target) {
          if (target.player !== player && !isCamp(nr, nc)) {
            moves.push({row: nr, col: nc});
          }
          break;
        }

        if (isOnRailway(nr, nc)) {
          moves.push({row: nr, col: nc});
        } else {
          // Can step off railway onto road (1 step)
          moves.push({row: nr, col: nc});
          break;
        }

        // Continue along railway
        if (RAILWAY_ROWS.has(nr) && RAILWAY_COLS.has(nc)) {
          nr += dr;
          nc += dc;
        } else if (RAILWAY_ROWS.has(nr) && dr !== 0) {
          nr += dr;
        } else if (RAILWAY_COLS.has(nc) && dc !== 0) {
          nc += dc;
        } else {
          break;
        }
      }
    }
  }

  return moves;
}

// ============================================================
// Battle resolution
// ============================================================

function resolveBattle(attacker, defender) {
  const ap = PIECE_MAP[attacker.pieceId];
  const dp = PIECE_MAP[defender.pieceId];

  // Engineer defuses bomb/mine
  if (attacker.pieceId === 'engineer' && (defender.pieceId === 'bomb' || defender.pieceId === 'mine')) {
    return { result: 'attacker_wins', msg: `工兵排除了${dp.name}` };
  }

  // Bomb destroys everything (except engineer, handled above)
  if (attacker.pieceId === 'bomb') {
    return { result: 'both_die', msg: '炸弹同归于尽' };
  }

  // Attacking bomb or mine (except engineer)
  if (defender.pieceId === 'bomb' || defender.pieceId === 'mine') {
    return { result: 'both_die', msg: `撞上了${dp.name}，同归于尽` };
  }

  // Flag captured
  if (defender.pieceId === 'flag') {
    return { result: 'flag_captured', msg: '军棋被夺！' };
  }

  // Rank comparison
  if (ap.rank > dp.rank) return { result: 'attacker_wins', msg: `${ap.name}击败${dp.name}` };
  if (ap.rank < dp.rank) return { result: 'defender_wins', msg: `${ap.name}被${dp.name}击败` };
  return { result: 'both_die', msg: `${ap.name}与${dp.name}同归于尽` };
}

// ============================================================
// Game actions
// ============================================================

function executeMove(fromR, fromC, toR, toC) {
  const attacker = board[fromR][fromC];
  const defender = board[toR][toC];

  if (!attacker) return null;
  battleLogMessage = '';

  if (!defender) {
    board[toR][toC] = attacker;
    board[fromR][fromC] = null;
    battleLogMessage = `${PIECE_MAP[attacker.pieceId].name} 移动到 (${toR},${toC})`;
    return { type: 'move' };
  }

  const outcome = resolveBattle(attacker, defender);
  battleLogMessage = outcome.msg;

  switch (outcome.result) {
    case 'attacker_wins':
      board[toR][toC] = attacker;
      board[fromR][fromC] = null;
      return { type: 'battle', winner: 'attacker' };

    case 'defender_wins':
      board[fromR][fromC] = null;
      return { type: 'battle', winner: 'defender' };

    case 'both_die':
      board[fromR][fromC] = null;
      board[toR][toC] = null;
      return { type: 'battle', winner: 'both' };

    case 'flag_captured':
      board[toR][toC] = attacker;
      board[fromR][fromC] = null;
      return { type: 'flag_captured', winner: attacker.player };

    default:
      return null;
  }
}

function countPieces(player) {
  let cnt = 0;
  for (let r = 0; r < ROWS; r++)
    for (let c = 0; c < COLS; c++)
      if (board[r][c] && board[r][c].player === player) cnt++;
  return cnt;
}

function countMovable(player) {
  let cnt = 0;
  for (let r = 0; r < ROWS; r++)
    for (let c = 0; c < COLS; c++) {
      const cell = board[r][c];
      if (cell && cell.player === player && PIECE_MAP[cell.pieceId].movable) cnt++;
    }
  return cnt;
}

function checkWin() {
  let redFlag = false, blueFlag = false;
  for (let r = 0; r < ROWS; r++)
    for (let c = 0; c < COLS; c++) {
      const cell = board[r][c];
      if (cell && cell.pieceId === 'flag') {
        if (cell.player === 'red') redFlag = true;
        if (cell.player === 'blue') blueFlag = true;
      }
    }
  if (!redFlag) return 'blue';
  if (!blueFlag) return 'red';
  if (countMovable('red') === 0) return 'blue';
  if (countMovable('blue') === 0) return 'red';
  return null;
}

// ============================================================
// AI Setup
// ============================================================

function aiSetup() {
  const pieces = [];
  for (const p of PIECE_DEFS)
    for (let i = 0; i < p.count; i++)
      pieces.push(p.id);
  shuffle(pieces);

  // Collect empty cells in blue zone
  const cells = [];
  for (let r = 6; r <= 11; r++)
    for (let c = 0; c < COLS; c++)
      if (!board[r][c]) cells.push({r, c});
  shuffle(cells);

  // Place flag in HQ
  const flagIdx = pieces.indexOf('flag');
  if (flagIdx >= 0) {
    pieces.splice(flagIdx, 1);
    const hq = [...HEADQUARTERS.blue];
    shuffle(hq);
    board[hq[0].row][hq[0].col] = { player: 'blue', pieceId: 'flag' };
  }

  // Place mines in back rows
  const backRows = getBackRows('blue');
  const backCells = cells.filter(c => backRows.includes(c.r) && !board[c.r][c.c]);
  shuffle(backCells);
  for (let i = 0; i < 3; i++) {
    const mi = pieces.indexOf('mine');
    if (mi >= 0 && backCells.length > 0) {
      pieces.splice(mi, 1);
      const pos = backCells.pop();
      board[pos.r][pos.c] = { player: 'blue', pieceId: 'mine' };
    }
  }

  // Update available cells
  const used = new Set();
  for (let r = 6; r <= 11; r++)
    for (let c = 0; c < COLS; c++)
      if (board[r][c]) used.add(`${r},${c}`);

  const avail = [];
  for (let r = 6; r <= 11; r++)
    for (let c = 0; c < COLS; c++)
      if (!used.has(`${r},${c}`)) avail.push({r, c});
  shuffle(avail);

  // Separate bombs from normal pieces
  const bombs = pieces.filter(p => p === 'bomb');
  const normal = pieces.filter(p => p !== 'bomb');

  // Place bombs not in front row
  const frontRow = getFrontRow('blue');
  const nonFront = avail.filter(c => c.r !== frontRow);
  const frontOnes = avail.filter(c => c.r === frontRow);
  shuffle(nonFront);

  for (const b of bombs) {
    if (nonFront.length > 0) {
      const pos = nonFront.pop();
      board[pos.r][pos.c] = { player: 'blue', pieceId: 'bomb' };
    } else if (frontOnes.length > 0) {
      const pos = frontOnes.pop();
      board[pos.r][pos.c] = { player: 'blue', pieceId: 'bomb' };
    }
  }

  // Remaining normal pieces
  shuffle(normal);
  const rest = [...nonFront, ...frontOnes];
  shuffle(rest);
  for (const p of normal) {
    if (rest.length > 0) {
      const pos = rest.pop();
      board[pos.r][pos.c] = { player: 'blue', pieceId: p };
    }
  }
}

// ============================================================
// AI Play
// ============================================================

function aiFindMove() {
  const candidates = [];

  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const cell = board[r][c];
      if (!cell || cell.player !== 'blue') continue;
      if (!PIECE_MAP[cell.pieceId].movable) continue;

      const targets = getMoveTargets(r, c);
      for (const t of targets) {
        const target = board[t.row][t.col];
        let score = 0;

        if (target) {
          const tp = PIECE_MAP[target.pieceId];
          const ap = PIECE_MAP[cell.pieceId];

          if (tp.id === 'flag') {
            score = 10000;
          } else if (ap.id === 'engineer' && (tp.id === 'bomb' || tp.id === 'mine')) {
            score = 400 + (tp.id === 'bomb' ? 100 : 200);
          } else if (ap.id === 'bomb') {
            score = tp.rank >= 5 ? 600 + tp.rank * 20 : -50;
          } else if (tp.id === 'bomb' || tp.id === 'mine') {
            score = ap.id === 'engineer' ? 300 : -500;
          } else if (ap.rank > tp.rank) {
            score = 80 + tp.rank * 15;
          } else if (ap.rank === tp.rank) {
            score = tp.rank >= 7 ? -80 : 20;
          } else {
            score = -100 - ap.rank * 10;
          }
        } else {
          score = 5;
          // Prefer moving forward (upward toward red)
          if (t.row < r) score += 15;
          // Avoid sitting in HQ
          if (isHQ('blue', r, c)) score -= 10;
          // Move toward red zone
          score += (11 - t.row) * 0.5;
        }

        candidates.push({
          fromR: r, fromC: c,
          toR: t.row, toC: t.col,
          score,
          pieceId: cell.pieceId,
        });
      }
    }
  }

  if (candidates.length === 0) return null;

  candidates.sort((a, b) => b.score - a.score);
  const topN = Math.min(4, candidates.length);
  return candidates[Math.floor(Math.random() * topN)];
}

// ============================================================
// Drawing
// ============================================================

const canvas = document.getElementById('board');
canvas.width = BOARD_X * 2 + COLS * CELL_SIZE;
canvas.height = BOARD_Y * 2 + ROWS * CELL_SIZE;
const ctx = canvas.getContext('2d');

function cx(c) { return BOARD_X + c * CELL_SIZE; }
function cy(r) { return BOARD_Y + r * CELL_SIZE; }
function midX(c) { return cx(c) + CELL_SIZE / 2; }
function midY(r) { return cy(r) + CELL_SIZE / 2; }

function drawBoard() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  // Background
  ctx.fillStyle = '#d4a574';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const x = cx(c), y = cy(r);

      // Cell
      ctx.fillStyle = '#e8cfa0';
      ctx.fillRect(x + 2, y + 2, CELL_SIZE - 4, CELL_SIZE - 4);

      // Zone tint
      if (r <= 5) {
        ctx.fillStyle = 'rgba(200, 60, 50, 0.10)';
      } else {
        ctx.fillStyle = 'rgba(50, 90, 180, 0.10)';
      }
      ctx.fillRect(x + 2, y + 2, CELL_SIZE - 4, CELL_SIZE - 4);

      // Grid border
      ctx.strokeStyle = '#8b7355';
      ctx.lineWidth = 1;
      ctx.strokeRect(x + 2, y + 2, CELL_SIZE - 4, CELL_SIZE - 4);

      // Railway
      if (isOnRailway(r, c)) {
        ctx.strokeStyle = '#666';
        ctx.lineWidth = 2;
        ctx.strokeRect(x + 3, y + 3, CELL_SIZE - 6, CELL_SIZE - 6);
        ctx.strokeStyle = '#888';
        ctx.lineWidth = 0.6;
        ctx.setLineDash([3, 5]);
        if (RAILWAY_ROWS.has(r)) {
          ctx.beginPath();
          ctx.moveTo(x + 5, y + CELL_SIZE / 2);
          ctx.lineTo(x + CELL_SIZE - 5, y + CELL_SIZE / 2);
          ctx.stroke();
        }
        if (RAILWAY_COLS.has(c)) {
          ctx.beginPath();
          ctx.moveTo(x + CELL_SIZE / 2, y + 5);
          ctx.lineTo(x + CELL_SIZE / 2, y + CELL_SIZE - 5);
          ctx.stroke();
        }
        ctx.setLineDash([]);
      }

      // HQ
      if (isHQ('red', r, c) || isHQ('blue', r, c)) {
        ctx.fillStyle = 'rgba(255, 215, 0, 0.13)';
        ctx.fillRect(x + 3, y + 3, CELL_SIZE - 6, CELL_SIZE - 6);
        ctx.fillStyle = '#b8860b';
        ctx.font = '15px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('🏁', x + CELL_SIZE / 2, y + CELL_SIZE / 2);
      }

      // Camp
      if (isCamp(r, c)) {
        ctx.fillStyle = 'rgba(0, 180, 90, 0.15)';
        ctx.fillRect(x + 3, y + 3, CELL_SIZE - 6, CELL_SIZE - 6);
        ctx.strokeStyle = '#2e8b57';
        ctx.lineWidth = 2.5;
        ctx.strokeRect(x + 3, y + 3, CELL_SIZE - 6, CELL_SIZE - 6);
        ctx.fillStyle = '#228b22';
        ctx.font = '13px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('⛺', x + CELL_SIZE / 2, y + CELL_SIZE / 2);
      }

      // Piece
      const cell = board[r][c];
      if (cell) drawPiece(r, c, cell);
    }
  }

  // Middle divider
  const midLineY = cy(5) + CELL_SIZE + 2;
  ctx.fillStyle = '#4a7a9b';
  ctx.fillRect(BOARD_X - 4, midLineY - 3, COLS * CELL_SIZE + 8, 6);
  ctx.fillStyle = '#fff';
  ctx.font = 'bold 8px "Microsoft YaHei", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('—— 楚 河 汉 界 ——', canvas.width / 2, midLineY + 1);

  // Selected cell highlight
  if (selectedCell) {
    const sx = cx(selectedCell.col), sy = cy(selectedCell.row);
    ctx.save();
    ctx.strokeStyle = '#ffd700';
    ctx.lineWidth = 3;
    ctx.shadowColor = '#ffd700';
    ctx.shadowBlur = 14;
    ctx.strokeRect(sx - 1, sy - 1, CELL_SIZE + 2, CELL_SIZE + 2);
    ctx.restore();
  }

  // Valid moves
  for (const m of validMoves) {
    const mx = cx(m.col), my = cy(m.row);
    if (board[m.row][m.col]) {
      ctx.strokeStyle = '#ff3333';
      ctx.lineWidth = 2.5;
      ctx.setLineDash([5, 3]);
      ctx.strokeRect(mx + 1, my + 1, CELL_SIZE - 2, CELL_SIZE - 2);
      ctx.setLineDash([]);
    } else {
      ctx.fillStyle = 'rgba(255, 215, 0, 0.45)';
      ctx.beginPath();
      ctx.arc(mx + CELL_SIZE / 2, my + CELL_SIZE / 2, 9, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Setup mode: highlight valid placement for selected piece
  if (gamePhase === 'setup' && selectedSetupPiece && !redSetupDone) {
    for (let r = 0; r <= 5; r++) {
      for (let c = 0; c < COLS; c++) {
        if (isValidSetup('red', selectedSetupPiece, r, c)) {
          const mx = cx(c), my = cy(r);
          ctx.fillStyle = 'rgba(100, 255, 100, 0.3)';
          ctx.fillRect(mx + 3, my + 3, CELL_SIZE - 6, CELL_SIZE - 6);
        }
      }
    }
  }
}

function drawPiece(r, c, cell) {
  const x = cx(c), y = cy(r);
  const centerX = x + CELL_SIZE / 2, centerY = y + CELL_SIZE / 2;
  const isRed = cell.player === 'red';
  const radius = 22;

  // Shadow
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  ctx.beginPath();
  ctx.arc(centerX + 1, centerY + 1, radius, 0, Math.PI * 2);
  ctx.fill();

  // Gradient body
  const grad = ctx.createRadialGradient(centerX - 4, centerY - 4, 3, centerX, centerY, radius);
  if (isRed) {
    grad.addColorStop(0, '#ff7b7b');
    grad.addColorStop(0.6, '#c0392b');
    grad.addColorStop(1, '#7b1818');
  } else {
    grad.addColorStop(0, '#7bb3ff');
    grad.addColorStop(0.6, '#256da8');
    grad.addColorStop(1, '#153a58');
  }
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(centerX, centerY, radius, 0, Math.PI * 2);
  ctx.fill();

  // Border
  ctx.strokeStyle = isRed ? '#ffcccc' : '#c8dfff';
  ctx.lineWidth = 1.8;
  ctx.stroke();

  // Inner highlight
  ctx.strokeStyle = 'rgba(255,255,255,0.25)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(centerX, centerY, radius - 4, 0, Math.PI * 2);
  ctx.stroke();

  // Text
  const show = cell.player === 'red' || gamePhase === 'over';
  ctx.fillStyle = '#fff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  if (show) {
    ctx.font = 'bold 14px "Microsoft YaHei", sans-serif';
    ctx.fillText(PIECE_MAP[cell.pieceId].name, centerX, centerY);
  } else {
    ctx.font = 'bold 18px "Microsoft YaHei", sans-serif';
    ctx.fillText('?', centerX, centerY);
  }
}

// ============================================================
// Piece tray
// ============================================================

function buildTray() {
  const grid = document.getElementById('trayGrid');
  grid.innerHTML = '';

  for (const p of PIECE_DEFS) {
    const btn = document.createElement('div');
    btn.className = 'tray-piece';
    btn.dataset.pieceId = p.id;
    btn.innerHTML = `<span class="tray-badge">${p.name[0]}</span> ${p.name} <span class="tray-count" id="trayCount_${p.id}">x${p.count}</span>`;
    btn.addEventListener('click', () => onTrayClick(p.id));
    grid.appendChild(btn);
  }
}

function updateTray() {
  for (const p of PIECE_DEFS) {
    const btn = document.querySelector(`.tray-piece[data-piece-id="${p.id}"]`);
    const countEl = document.getElementById(`trayCount_${p.id}`);
    if (!btn || !countEl) continue;

    const remaining = redPieceCounts[p.id] || 0;
    countEl.textContent = `x${remaining}`;

    btn.classList.remove('selected', 'used');
    if (remaining <= 0) {
      btn.classList.add('used');
    }
    if (selectedSetupPiece === p.id) {
      btn.classList.add('selected');
    }
  }
}

function onTrayClick(pieceId) {
  if (gamePhase !== 'setup' || redSetupDone) return;

  const remaining = redPieceCounts[pieceId] || 0;
  if (remaining <= 0) return;

  if (selectedSetupPiece === pieceId) {
    selectedSetupPiece = null;
  } else {
    selectedSetupPiece = pieceId;
  }

  updateTray();
  drawBoard();
  updateStatus();
}

// ============================================================
// Status & UI
// ============================================================

function updateStatus() {
  const el = document.getElementById('statusText');
  const btnStart = document.getElementById('btnStart');

  if (gamePhase === 'setup') {
    if (selectedSetupPiece && !redSetupDone) {
      const p = PIECE_MAP[selectedSetupPiece];
      el.textContent = `已选中【${p.name}】，点击棋盘放置（剩余 ${redPieceCounts[selectedSetupPiece]} 个）`;
    } else if (redSetupDone) {
      el.textContent = '布阵完成！点击【开始战斗】';
    } else {
      el.textContent = '请在上方棋子列表中选择一个棋子，然后点击棋盘放置';
    }
  } else if (gamePhase === 'playing') {
    if (winner) {
      el.textContent = winner === 'red' ? '🏆 红方获胜！' : '💀 蓝方获胜！';
    } else if (currentPlayer === 'red') {
      el.textContent = battleLogMessage ? `⚔️ ${battleLogMessage} — 红方走棋` : '🔴 红方走棋，请选择棋子';
    } else {
      el.textContent = battleLogMessage ? `⚔️ ${battleLogMessage} — 蓝方思考中...` : '🔵 蓝方思考中...';
    }
  } else {
    el.textContent = winner === 'red' ? '🏆 红方获胜！点击重新开始' : '💀 蓝方获胜！点击重新开始';
  }

  document.getElementById('redCount').textContent = countPieces('red');
  document.getElementById('blueCount').textContent = countPieces('blue');
}

// ============================================================
// Event handling
// ============================================================

canvas.addEventListener('click', (e) => {
  const rect = canvas.getBoundingClientRect();
  const sx = canvas.width / rect.width;
  const sy = canvas.height / rect.height;
  const x = (e.clientX - rect.left) * sx;
  const y = (e.clientY - rect.top) * sy;

  const col = Math.floor((x - BOARD_X) / CELL_SIZE);
  const row = Math.floor((y - BOARD_Y) / CELL_SIZE);

  if (!inBounds(row, col)) return;
  onClick(row, col);
});

function onClick(r, c) {
  if (gamePhase === 'over') return;

  if (gamePhase === 'setup') {
    setupClick(r, c);
  } else if (gamePhase === 'playing' && currentPlayer === 'red') {
    playClick(r, c);
  }
}

function setupClick(r, c) {
  if (redSetupDone) return;

  const cell = board[r][c];

  // Remove placed piece
  if (cell && cell.player === 'red') {
    redPieceCounts[cell.pieceId] = (redPieceCounts[cell.pieceId] || 0) + 1;
    board[r][c] = null;
    redSetupDone = false;
    document.getElementById('btnStart').disabled = true;
    updateTray();
    drawBoard();
    updateStatus();
    return;
  }

  // Place selected piece
  if (selectedSetupPiece && !cell) {
    if (isValidSetup('red', selectedSetupPiece, r, c)) {
      board[r][c] = { player: 'red', pieceId: selectedSetupPiece };
      redPieceCounts[selectedSetupPiece]--;

      // Clear selection if no more of this piece
      if (redPieceCounts[selectedSetupPiece] <= 0) {
        selectedSetupPiece = null;
      }

      // Check if all pieces placed
      const totalRemaining = Object.values(redPieceCounts).reduce((a, b) => a + b, 0);
      if (totalRemaining <= 0) {
        redSetupDone = true;
        selectedSetupPiece = null;
        document.getElementById('btnStart').disabled = false;
      }

      updateTray();
      drawBoard();
      updateStatus();
    }
  }
}

function playClick(r, c) {
  const cell = board[r][c];

  // Already selected a piece
  if (selectedCell) {
    const isValid = validMoves.some(m => m.row === r && m.col === c);
    if (isValid) {
      doPlayerMove(selectedCell.row, selectedCell.col, r, c);
      return;
    }
    // Click on another own piece → re-select
    if (cell && cell.player === 'red') {
      doSelect(r, c);
      return;
    }
    // Deselect
    clearSelection();
    drawBoard();
    return;
  }

  // Select own piece
  if (cell && cell.player === 'red') {
    doSelect(r, c);
  }
}

function doSelect(r, c) {
  selectedCell = { row: r, col: c };
  validMoves = getMoveTargets(r, c);
  updateStatus();
  drawBoard();
}

function clearSelection() {
  selectedCell = null;
  validMoves = [];
}

function doPlayerMove(fr, fc, tr, tc) {
  battleLogMessage = '';
  executeMove(fr, fc, tr, tc);
  clearSelection();
  drawBoard();
  updateStatus();

  const w = checkWin();
  if (w) {
    winner = w;
    gamePhase = 'over';
    drawBoard();
    updateStatus();
    showModal(w);
    return;
  }

  // AI turn
  currentPlayer = 'blue';
  updateStatus();
  drawBoard();
  setTimeout(aiTurn, 500);
}

function aiTurn() {
  if (gamePhase === 'over') return;

  const move = aiFindMove();
  if (!move) {
    winner = 'red';
    gamePhase = 'over';
    drawBoard();
    updateStatus();
    showModal('red');
    return;
  }

  executeMove(move.fromR, move.fromC, move.toR, move.toC);
  drawBoard();
  updateStatus();

  const w = checkWin();
  if (w) {
    winner = w;
    gamePhase = 'over';
    drawBoard();
    updateStatus();
    showModal(w);
    return;
  }

  currentPlayer = 'red';
  updateStatus();
  drawBoard();
}

// ============================================================
// Modal
// ============================================================

function showModal(winnerPlayer) {
  const name = winnerPlayer === 'red' ? '红方 (你)' : '蓝方 (AI)';
  const emoji = winnerPlayer === 'red' ? '🎉' : '💪';
  const msg = winnerPlayer === 'red' ? '恭喜你赢得了这场战斗！' : 'AI赢得了这场战斗，再接再厉！';

  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
  overlay.innerHTML = `
    <div class="modal">
      <h2>${emoji} ${name} 获胜！</h2>
      <p>${msg}</p>
      <button class="btn btn-primary" id="modalRestart">🔄 再来一局</button>
    </div>
  `;
  document.body.appendChild(overlay);
  document.getElementById('modalRestart').addEventListener('click', () => {
    overlay.remove();
    resetGame();
  });
}

// ============================================================
// Game flow
// ============================================================

function startGame() {
  if (!redSetupDone) return;

  aiSetup();

  gamePhase = 'playing';
  currentPlayer = 'red';
  winner = null;
  clearSelection();
  battleLogMessage = '';

  document.getElementById('pieceTray').style.display = 'none';
  document.getElementById('setupHint').style.display = 'none';
  document.getElementById('btnRandom').style.display = 'none';
  document.getElementById('btnStart').style.display = 'none';

  drawBoard();
  updateStatus();
}

function randomSetup() {
  // Clear red pieces
  for (let r = 0; r <= 5; r++)
    for (let c = 0; c < COLS; c++)
      if (board[r][c] && board[r][c].player === 'red')
        board[r][c] = null;

  redPieceCounts = buildPieceCounts();
  redSetupDone = false;
  selectedSetupPiece = null;

  const pieces = [];
  for (const p of PIECE_DEFS)
    for (let i = 0; i < p.count; i++)
      pieces.push(p.id);
  shuffle(pieces);

  // Collect red cells
  const cells = [];
  for (let r = 0; r <= 5; r++)
    for (let c = 0; c < COLS; c++)
      cells.push({r, c});
  shuffle(cells);

  // Flag in HQ
  const fi = pieces.indexOf('flag');
  if (fi >= 0) {
    pieces.splice(fi, 1);
    const hq = [...HEADQUARTERS.red];
    shuffle(hq);
    board[hq[0].row][hq[0].col] = { player: 'red', pieceId: 'flag' };
    redPieceCounts['flag']--;
  }

  // Mines in back rows
  const backRows = getBackRows('red');
  const backCells = cells.filter(c => backRows.includes(c.r) && !board[c.r][c.c]);
  shuffle(backCells);
  for (let i = 0; i < 3; i++) {
    const mi = pieces.indexOf('mine');
    if (mi >= 0 && backCells.length > 0) {
      pieces.splice(mi, 1);
      const pos = backCells.pop();
      board[pos.r][pos.c] = { player: 'red', pieceId: 'mine' };
      redPieceCounts['mine']--;
    }
  }

  // Remaining cells
  const used = new Set();
  for (let r = 0; r <= 5; r++)
    for (let c = 0; c < COLS; c++)
      if (board[r][c]) used.add(`${r},${c}`);

  const avail = [];
  for (let r = 0; r <= 5; r++)
    for (let c = 0; c < COLS; c++)
      if (!used.has(`${r},${c}`)) avail.push({r, c});
  shuffle(avail);

  // Bombs not in front row
  const frontRow = getFrontRow('red');
  const nonFront = avail.filter(c => c.r !== frontRow);
  const frontOnes = avail.filter(c => c.r === frontRow);

  const bombs = pieces.filter(p => p === 'bomb');
  const normal = pieces.filter(p => p !== 'bomb');
  shuffle(nonFront);

  for (const b of bombs) {
    if (nonFront.length > 0) {
      const pos = nonFront.pop();
      board[pos.r][pos.c] = { player: 'red', pieceId: 'bomb' };
      redPieceCounts['bomb']--;
    }
  }

  // Normal pieces
  const rest = [...nonFront, ...frontOnes];
  shuffle(rest);
  shuffle(normal);
  for (const p of normal) {
    if (rest.length > 0) {
      const pos = rest.pop();
      board[pos.r][pos.c] = { player: 'red', pieceId: p };
      redPieceCounts[p]--;
    }
  }

  redSetupDone = true;
  selectedSetupPiece = null;
  document.getElementById('btnStart').disabled = false;

  updateTray();
  drawBoard();
  updateStatus();
}

function resetGame() {
  initBoard();
  redPieceCounts = buildPieceCounts();
  redSetupDone = false;
  selectedSetupPiece = null;
  gamePhase = 'setup';
  currentPlayer = 'red';
  winner = null;
  clearSelection();
  battleLogMessage = '';

  document.getElementById('pieceTray').style.display = '';
  document.getElementById('setupHint').style.display = '';
  document.getElementById('btnRandom').style.display = '';
  document.getElementById('btnStart').style.display = '';
  document.getElementById('btnStart').disabled = true;

  updateTray();
  drawBoard();
  updateStatus();
}

// ============================================================
// Init
// ============================================================

function init() {
  initBoard();
  redPieceCounts = buildPieceCounts();
  buildTray();
  updateTray();

  document.getElementById('btnStart').addEventListener('click', startGame);
  document.getElementById('btnRandom').addEventListener('click', randomSetup);
  document.getElementById('btnReset').addEventListener('click', resetGame);

  drawBoard();
  updateStatus();
}

init();
