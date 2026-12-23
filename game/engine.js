// game/engine.js
// 纯逻辑状态机，与渲染解耦：负责连线规则、动态空格、撤销、过关/失败判定。
'use strict';

const inBounds = (r, c, rows, cols) => r >= 0 && r < rows && c >= 0 && c < cols;

const NEIGHBORS = [
  [-1, -1], [-1, 0], [-1, 1],
  [0, -1], [0, 1],
  [1, -1], [1, 0], [1, 1],
];

function keyOf(r, c) {
  return r + ',' + c;
}

function isAdjacent(a, b) {
  return Math.max(Math.abs(a.r - b.r), Math.abs(a.c - b.c)) === 1;
}

class Engine {
  constructor(puzzle) {
    this.rows = puzzle.rows;
    this.cols = puzzle.cols;
    this.total = puzzle.rows * puzzle.cols;
    this.grid = puzzle.grid.map((row) => row.slice());
    this.solution = puzzle.solution ? puzzle.solution.map((p) => ({ r: p.r, c: p.c })) : null;
    this.startCell = this._findStart();
    this.reset();
  }

  _findStart() {
    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        if (this.grid[r][c] === 1) return { r, c };
      }
    }
    return null;
  }

  reset() {
    this.path = [];          // 已连格子，path[i] 的数字为 i+1
    this.assigned = {};      // 空格动态数字: key -> number
    this.status = 'idle';    // idle | playing | won | lost
    this.deadEnd = false;
    this.lastReason = '';
    this._recomputeDeadEnd();
    return this;
  }

  get currentNumber() {
    return this.path.length;
  }

  isVisited(r, c) {
    for (let i = 0; i < this.path.length; i++) {
      if (this.path[i].r === r && this.path[i].c === c) return true;
    }
    return false;
  }

  // 空格在连线中被赋予的动态数字；未经过的空格返回 0
  displayedValue(r, c) {
    const k = keyOf(r, c);
    if (Object.prototype.hasOwnProperty.call(this.assigned, k)) return this.assigned[k];
    return this.grid[r][c];
  }

  // 从 (r,c) 出发是否存在合法下一步
  hasNextMove(r, c) {
    const expected = this.currentNumber + 1;
    if (expected > this.total) return false;
    for (let d = 0; d < NEIGHBORS.length; d++) {
      const nr = r + NEIGHBORS[d][0];
      const nc = c + NEIGHBORS[d][1];
      if (!inBounds(nr, nc, this.rows, this.cols)) continue;
      if (this.isVisited(nr, nc)) continue;
      const v = this.grid[nr][nc];
      if (v === 0 || v === expected) return true;
    }
    return false;
  }

  _recomputeDeadEnd() {
    if (this.path.length === 0) {
      this.deadEnd = false;
      return;
    }
    if (this.status === 'won' || this.status === 'lost') {
      this.deadEnd = false;
      return;
    }
    const last = this.path[this.path.length - 1];
    this.deadEnd = this.path.length < this.total && !this.hasNextMove(last.r, last.c);
  }

  // 尝试从 (r,c) 开始一笔连线。只允许从数字 1 的格子开始。
  startAt(r, c) {
    if (this.status === 'won' || this.status === 'lost') return false;
    if (!inBounds(r, c, this.rows, this.cols)) return false;
    if (!this.startCell || this.grid[r][c] !== 1) return false;
    this.reset();
    this.path.push({ r, c });
    this.status = 'playing';
    this._recomputeDeadEnd();
    return true;
  }

  // 当前手指移动到 (r,c)：合法则前进，指向上一格则撤销，其余忽略。
  moveTo(r, c) {
    if (this.status !== 'playing') {
      return { ok: false, action: 'none', status: this.status };
    }
    if (!inBounds(r, c, this.rows, this.cols)) {
      return { ok: false, action: 'none', status: this.status };
    }
    const last = this.path[this.path.length - 1];
    if (last && last.r === r && last.c === c) {
      return { ok: true, action: 'none', status: this.status };
    }
    // 回退：指向路径倒数第二格 → 撤销最后一步
    if (this.path.length >= 2) {
      const prev = this.path[this.path.length - 2];
      if (prev.r === r && prev.c === c) {
        const popped = this.path.pop();
        const pk = keyOf(popped.r, popped.c);
        if (this.grid[popped.r][popped.c] === 0) delete this.assigned[pk];
        this._recomputeDeadEnd();
        return { ok: true, action: 'undo', status: this.status };
      }
    }
    if (!last || !isAdjacent(last, { r, c })) {
      return { ok: false, action: 'none', status: this.status };
    }
    if (this.isVisited(r, c)) {
      return { ok: false, action: 'none', status: this.status };
    }
    const expected = this.path.length + 1;
    const v = this.grid[r][c];
    if (v !== 0 && v !== expected) {
      return { ok: false, action: 'none', status: this.status };
    }
    if (this.deadEnd) {
      // 已处于死路，不允许继续（只能回退或松手判负）
      return { ok: false, action: 'none', status: this.status };
    }
    if (v === 0) this.assigned[keyOf(r, c)] = expected;
    this.path.push({ r, c });
    if (this.path.length === this.total) {
      this.status = 'won';
      this.deadEnd = false;
    } else {
      this._recomputeDeadEnd();
    }
    return { ok: true, action: 'move', status: this.status };
  }

  // 松手：只要还没连满全部格子就判负（“一笔连不成就失败”）
  endStroke() {
    if (this.status !== 'playing') return this.status;
    if (this.path.length === this.total) {
      this.status = 'won';
    } else if (this.path.length > 0) {
      this.status = 'lost';
      this.lastReason = this.deadEnd ? '无路可走' : '没有连到最大值';
    }
    return this.status;
  }

  // 从失败状态撤销最后一步，恢复为可继续连线（点击模式/失败弹窗用）
  undoLast() {
    if (this.status !== 'lost' && this.status !== 'playing') return false;
    if (this.path.length < 2) return false;
    const popped = this.path.pop();
    if (this.grid[popped.r][popped.c] === 0) {
      delete this.assigned[keyOf(popped.r, popped.c)];
    }
    this.status = 'playing';
    this.lastReason = '';
    this._recomputeDeadEnd();
    return true;
  }

  getState() {
    return {
      rows: this.rows,
      cols: this.cols,
      total: this.total,
      grid: this.grid,
      path: this.path.map((p) => ({ r: p.r, c: p.c })),
      assigned: Object.assign({}, this.assigned),
      status: this.status,
      deadEnd: this.deadEnd,
      currentNumber: this.currentNumber,
    };
  }
}

module.exports = { Engine, isAdjacent, NEIGHBORS };
