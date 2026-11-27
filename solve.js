// Fast, dependency-free implementation of makefun-diff/1.
const KEEP = 1;
const DELETE = 2;
const INSERT = 3;

function tokenize(text) {
  const parts = text.split('\n');
  const lines = new Array(parts.length);
  let length = parts.length - 1;
  for (let i = 0; i < length; i++) lines[i] = parts[i] + '\n';
  if (parts[length] !== '') {
    lines[length] = parts[length];
    length++;
  }
  lines.length = length;
  return lines;
}

function intern(linesA, linesB) {
  const ids = new Map();
  let next = 0;
  const mapLines = (lines) => {
    const out = new Int32Array(lines.length);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      let id = ids.get(line);
      if (id === undefined) {
        id = ++next;
        ids.set(line, id);
      }
      out[i] = id;
    }
    return out;
  };
  return [mapLines(linesA), mapLines(linesB)];
}

function makeNodes(initial = 64) {
  let capacity = initial;
  let prev = new Int32Array(capacity);
  let kind = new Uint8Array(capacity);
  let count = new Int32Array(capacity);
  let size = 1; // node zero is the empty path
  function add(head, type, amount) {
    const oldKind = head === 0 ? 0 : kind[head];
    let parent = head;
    let n = amount;
    if (oldKind === type) {
      parent = prev[head];
      n += count[head];
    }
    if (size === capacity) {
      capacity *= 2;
      const p = new Int32Array(capacity); p.set(prev); prev = p;
      const k = new Uint8Array(capacity); k.set(kind); kind = k;
      const c = new Int32Array(capacity); c.set(count); count = c;
    }
    const id = size++;
    prev[id] = parent;
    kind[id] = type;
    count[id] = n;
    return id;
  }
  return { add, prev: () => prev, kind: () => kind, count: () => count };
}

// Reused by the flat search. The harness calls run() sequentially.
let flatV = new Int32Array(0);
let flatValid = new Uint8Array(0);
let flatTraceX = new Int32Array(0);
let flatTracePred = new Uint8Array(0);
let flatCheckV = new Int32Array(0);
let flatCheckValid = new Uint8Array(0);
let flatTraceOffsets = new Int32Array(0);
const FLAT_CHECKPOINT_INTERVAL = 128;

function ensureFlatCapacity(max, traceCells = 0, checkpointCells = 0, traceRows = 0) {
  const diagonals = 2 * max + 3;
  if (flatV.length < diagonals) {
    flatV = new Int32Array(diagonals);
    flatValid = new Uint8Array(diagonals);
  }
  if (flatTraceX.length < traceCells) {
    flatTraceX = new Int32Array(traceCells);
    flatTracePred = new Uint8Array(traceCells);
  }
  if (flatCheckV.length < checkpointCells) {
    flatCheckV = new Int32Array(checkpointCells);
    flatCheckValid = new Uint8Array(checkpointCells);
  }
  if (flatTraceOffsets.length < traceRows) flatTraceOffsets = new Int32Array(traceRows);
}

function addRun(runs, type, amount) {
  if (!amount) return;
  const last = runs[runs.length - 1];
  if (last && last[0] === type) last[1] += amount;
  else runs.push([type, amount]);
}

function diffMiddleFlat(a, b, aStart, aEnd, bStart, bEnd) {
  const n = aEnd - aStart;
  const m = bEnd - bStart;
  const max = n + m;
  const offset = max + 1;
  const interval = FLAT_CHECKPOINT_INTERVAL;
  const stride = 2 * max + 3;
  const maxCheckpoints = Math.floor(max / interval) + 1;
  ensureFlatCapacity(max, interval * (max + 1), maxCheckpoints * stride);
  flatValid.fill(0, 0, 2 * max + 3);
  let x = -1, y = -1;
  while (x + 1 < n && y + 1 < m && a[aStart + x + 1] === b[bStart + y + 1]) { x++; y++; }
  flatV[offset] = x;
  flatValid[offset] = 1;
  let checkpointCount = 1;
  flatCheckV.set(flatV.subarray(0, stride), 0);
  flatCheckValid.set(flatValid.subarray(0, stride), 0);
  if (x + 1 >= n && y + 1 >= m) {
    const out = [];
    addRun(out, KEEP, x + 1);
    return out;
  }

  let found = false;
  let finalD = 0;
  let finalK = 0;
  outer: for (let d = 1; d <= max; d++) {
    for (let k = -d; k <= d; k += 2) {
      const ri = offset + k - 1;
      const ai = offset + k + 1;
      const canDelete = flatValid[ri] !== 0 && flatV[ri] + 1 < n;
      const canInsert = flatValid[ai] !== 0 && flatV[ai] - k < m;
      if (!canDelete && !canInsert) {
        flatValid[offset + k] = 0;
        continue;
      }
      // With an unavailable move its comparison value is -2, as in the
      // node implementation. Equal reach chooses deletion.
      const deleteX = canDelete ? flatV[ri] + 1 : -2;
      const insertX = canInsert ? flatV[ai] : -2;
      const deleting = deleteX >= insertX;
      x = deleting ? deleteX : insertX;
      y = x - k;
      while (x + 1 < n && y + 1 < m && a[aStart + x + 1] === b[bStart + y + 1]) { x++; y++; }
      flatV[offset + k] = x;
      flatValid[offset + k] = 1;
      if (x + 1 >= n && y + 1 >= m) { found = true; finalD = d; finalK = k; break outer; }
    }
    if (d % interval === 0) {
      const at = checkpointCount++ * stride;
      flatCheckV.set(flatV.subarray(0, stride), at);
      flatCheckValid.set(flatValid.subarray(0, stride), at);
    }
  }
  if (!found) throw new Error('makefun-diff: the search ended without reaching both ends');

  const out = [];
  let backD = finalD;
  let backK = finalK;
  while (backD > 0) {
    const startD = Math.floor((backD - 1) / interval) * interval;
    const endD = backD;
    const segmentCells = endD * (endD + 1) / 2 - startD * (startD + 1) / 2;
    ensureFlatCapacity(max, segmentCells, checkpointCount * stride, endD - startD + 1);
    const checkpointIndex = startD / interval;
    const snapshotAt = checkpointIndex * stride;
    flatV.set(flatCheckV.subarray(snapshotAt, snapshotAt + stride), 0);
    flatValid.set(flatCheckValid.subarray(snapshotAt, snapshotAt + stride), 0);

    // Replay this checkpoint interval, keeping trace rows only for this segment.
    let cellBase = 0;
    for (let d = startD + 1; d <= endD; d++) {
      flatTraceOffsets[d - startD] = cellBase;
      cellBase += d + 1;
    }
    for (let d = startD + 1; d <= endD; d++) {
      const row = flatTraceOffsets[d - startD];
      for (let k = -d; k <= d; k += 2) {
        const ri = offset + k - 1;
        const ai = offset + k + 1;
        const canDelete = flatValid[ri] !== 0 && flatV[ri] + 1 < n;
        const canInsert = flatValid[ai] !== 0 && flatV[ai] - k < m;
        if (!canDelete && !canInsert) {
          flatValid[offset + k] = 0;
          continue;
        }
        const deleteX = canDelete ? flatV[ri] + 1 : -2;
        const insertX = canInsert ? flatV[ai] : -2;
        const deleting = deleteX >= insertX;
        x = deleting ? deleteX : insertX;
        let yy = x - k;
        while (x + 1 < n && yy + 1 < m && a[aStart + x + 1] === b[bStart + yy + 1]) { x++; yy++; }
        const cell = row + ((k + d) >> 1);
        flatTraceX[cell] = x;
        flatTracePred[cell] = deleting ? 1 : 0;
        flatV[offset + k] = x;
        flatValid[offset + k] = 1;
        if (d === endD && k === backK) break;
      }
    }

    for (let d = endD; d > startD; d--) {
      const at = flatTraceOffsets[d - startD] + ((backK + d) >> 1);
      const endX = flatTraceX[at];
      const deleting = flatTracePred[at] !== 0;
      const prevK = deleting ? backK - 1 : backK + 1;
      const prevX = d - 1 === startD
        ? flatV[offset + prevK]
        : flatTraceX[flatTraceOffsets[d - 1 - startD] + ((prevK + d - 1) >> 1)];
      const moveX = deleting ? prevX + 1 : prevX;
      addRun(out, KEEP, endX - moveX);
      addRun(out, deleting ? DELETE : INSERT, 1);
      backK = prevK;
    }
    backD = startD;
  }
  const initialAt = max + 1;
  addRun(out, KEEP, flatCheckV[initialAt] + 1);
  out.reverse();
  return out;
}

function diffMiddle(a, b, aStart, aEnd, bStart, bEnd) {
  const n = aEnd - aStart;
  const m = bEnd - bStart;
  const max = n + m;
  if (max <= 20000) return diffMiddleFlat(a, b, aStart, aEnd, bStart, bEnd);
  const offset = max + 1;
  const v = new Int32Array(2 * max + 3);
  v.fill(-2);
  const heads = new Int32Array(2 * max + 3);
  heads.fill(-1);
  const nodes = makeNodes(Math.max(64, Math.min(4096, max * 2 + 8)));
  heads[offset] = 0;
  v[offset] = -1;

  let x = -1;
  let y = -1;
  while (x + 1 < n && y + 1 < m && a[aStart + x + 1] === b[bStart + y + 1]) {
    x++; y++;
  }
  let head = 0;
  if (x >= 0) head = nodes.add(head, KEEP, x + 1);
  v[offset] = x;
  heads[offset] = head;
  if (x + 1 >= n && y + 1 >= m) return collect(head, nodes);

  for (let d = 1; d <= max; d++) {
    for (let k = -d; k <= d; k += 2) {
      const ri = offset + k - 1;
      const ai = offset + k + 1;
      const rh = heads[ri];
      const ah = heads[ai];
      const rx = v[ri];
      const ax = v[ai];
      if (rh !== -1) heads[ri] = -1;
      const canDelete = rh !== -1 && rx + 1 < n;
      const canInsert = ah !== -1 && ax - k < m;
      if (!canDelete && !canInsert) {
        heads[offset + k] = -1;
        v[offset + k] = -2;
        continue;
      }
      const deleteX = canDelete ? rx + 1 : -2;
      const insertX = canInsert ? ax : -2;
      const deleting = deleteX >= insertX;
      x = deleting ? deleteX : insertX;
      head = nodes.add(deleting ? rh : ah, deleting ? DELETE : INSERT, 1);
      y = x - k;
      let snake = 0;
      while (x + 1 < n && y + 1 < m && a[aStart + x + 1] === b[bStart + y + 1]) {
        x++; y++; snake++;
      }
      if (snake) head = nodes.add(head, KEEP, snake);
      if (x + 1 >= n && y + 1 >= m) return collect(head, nodes);
      v[offset + k] = x;
      heads[offset + k] = head;
    }
  }
  throw new Error('makefun-diff: the search ended without reaching both ends');
}

function collect(head, nodes) {
  const prev = nodes.prev();
  const kind = nodes.kind();
  const count = nodes.count();
  const result = [];
  while (head !== 0) {
    result.push([kind[head], count[head]]);
    head = prev[head];
  }
  result.reverse();
  return result;
}

function writeLine(out, op, line) {
  if (line.endsWith('\n')) out.push(op, line);
  else out.push(op, line, '\n%\n');
}

export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  const oldLines = tokenize(input.old);
  const newLines = tokenize(input.new);
  const n = oldLines.length;
  const m = newLines.length;
  const [a, b] = intern(oldLines, newLines);
  let prefix = 0;
  while (prefix < n && prefix < m && a[prefix] === b[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && a[n - suffix - 1] === b[m - suffix - 1]) suffix++;

  const runs = [];
  if (prefix) runs.push([KEEP, prefix]);
  if (prefix < n || prefix < m) {
    const middle = diffMiddle(a, b, prefix, n - suffix, prefix, m - suffix);
    for (const r of middle) runs.push(r);
  }
  if (suffix) runs.push([KEEP, suffix]);

  const changes = [];
  let o = 0, p = 0, deleted = 0, inserted = 0;
  for (const [type, amount] of runs) {
    if (type === KEEP) { o += amount; p += amount; continue; }
    let c = changes[changes.length - 1];
    if (!c || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (type === DELETE) { c.dels += amount; o += amount; deleted += amount; }
    else { c.ins += amount; p += amount; inserted += amount; }
  }

  const hunks = [];
  for (const c of changes) {
    const h = hunks[hunks.length - 1];
    const last = h && h[h.length - 1];
    if (last && c.o - (last.o + last.dels) <= 6) h.push(c);
    else hunks.push([c]);
  }

  const out = [`makefun-diff/1 old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  for (const h of hunks) {
    const first = h[0];
    const last = h[h.length - 1];
    const oldStart = Math.max(0, first.o - 3);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(3, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (const c of h) {
      while (at < c.o) writeLine(out, '=', oldLines[at++]);
      for (let i = 0; i < c.dels; i++) writeLine(out, '-', oldLines[c.o + i]);
      for (let i = 0; i < c.ins; i++) writeLine(out, '+', newLines[c.p + i]);
      at = c.o + c.dels;
    }
    while (at < oldEnd) writeLine(out, '=', oldLines[at++]);
  }
  return out.join('');
}
