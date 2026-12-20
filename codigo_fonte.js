/* Núcleo do Sudoku como problema de coloração de grafos.
 * Vértices: 81 células (índice = linha*9 + coluna). Cores: 1..9.
 * Arestas: células na mesma linha, coluna ou bloco 3x3.
 */
var SudokuCore = (function () {
  'use strict';
  var N = 81;

  /* ---------- Grafo ---------- */
  var ADJ = [];
  var EDGES = [];
  (function () {
    for (var v = 0; v < N; v++) {
      var r = (v / 9) | 0, c = v % 9;
      var br = r - (r % 3), bc = c - (c % 3);
      var list = [];
      for (var u = 0; u < N; u++) {
        if (u === v) continue;
        var ur = (u / 9) | 0, uc = u % 9;
        if (ur === r || uc === c || (ur - (ur % 3) === br && uc - (uc % 3) === bc)) {
          list.push(u);
          if (u > v) EDGES.push([v, u]);
        }
      }
      ADJ.push(Uint8Array.from(list));
    }
  })();

  function shuffle(a) {
    for (var i = a.length - 1; i > 0; i--) {
      var j = (Math.random() * (i + 1)) | 0;
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }

  /* ---------- Coloração ----------
   * Heurística padrão: DSATUR (Brélaz) com retrocesso.
   *  - vértice: maior grau de saturação (nº de cores distintas nos vizinhos);
   *    desempate pelo maior nº de vizinhos ainda sem cor;
   *  - cor: a menos restritiva (tira menos opções dos vizinhos sem cor);
   *  - verificação adiante: se um vizinho fica sem cor possível, desfaz.
   * Opções:
   *  order: 'dsatur' | 'static'   lcv: bool   forward: bool
   *  randomize: bool   maxNodes: número   limit: nº de soluções a procurar
   *  trace: bool (registra atribuições e desfazimentos)
   */
  function run(board, o) {
    o = o || {};
    var useDsatur = o.order !== 'static';
    var useLcv = o.lcv !== false;
    var forward = o.forward !== false;
    var randomize = !!o.randomize;
    var maxNodes = o.maxNodes || Infinity;
    var limit = o.limit || 1;
    var wantTrace = !!o.trace;
    var traceCap = o.traceCap || 60000;

    var col = new Uint8Array(N);
    var cnt = new Uint8Array(N * 10);   // cnt[v*10+c] = vizinhos de v com a cor c
    var sat = new Uint8Array(N);        // cores distintas presentes na vizinhança
    var udeg = new Uint8Array(N);       // vizinhos ainda sem cor
    var v, i;
    for (v = 0; v < N; v++) udeg[v] = 20;

    var attempts = 0, backtracks = 0, aborted = false, found = 0, first = null;
    var trace = [], truncated = false;

    function assign(x, c) {
      col[x] = c;
      var a = ADJ[x];
      for (var k = 0; k < 20; k++) {
        var u = a[k];
        if (cnt[u * 10 + c]++ === 0) sat[u]++;
        udeg[u]--;
      }
    }
    function unassign(x) {
      var c = col[x];
      col[x] = 0;
      var a = ADJ[x];
      for (var k = 0; k < 20; k++) {
        var u = a[k];
        if (--cnt[u * 10 + c] === 0) sat[u]--;
        udeg[u]++;
      }
    }
    function log(e) {
      if (!wantTrace || truncated) return;
      if (trace.length >= traceCap) { truncated = true; return; }
      trace.push(e);
    }

    // pistas: vértices previamente coloridos (não podem mudar)
    for (v = 0; v < N; v++) {
      var b = board[v] | 0;
      if (b) {
        if (b < 1 || b > 9 || cnt[v * 10 + b] > 0) {
          return { ok: false, conflict: true, attempts: 0, backtracks: 0, aborted: false, found: 0, solution: null, trace: [], truncated: false };
        }
        assign(v, b);
      }
    }

    function search() {
      var best = -1, bs = -1, bd = -1, ties = 0;
      for (var x = 0; x < N; x++) {
        if (col[x]) continue;
        if (!useDsatur) { best = x; break; }
        var s = sat[x], d = udeg[x];
        if (s > bs || (s === bs && d > bd)) { best = x; bs = s; bd = d; ties = 1; }
        else if (randomize && s === bs && d === bd) { ties++; if (Math.random() * ties < 1) best = x; }
      }
      if (best < 0) {
        found++;
        if (found === 1) first = Array.prototype.slice.call(col);
        return found >= limit;
      }
      var cands = [];
      for (var c = 1; c <= 9; c++) if (cnt[best * 10 + c] === 0) cands.push(c);
      if (!cands.length) return false;
      if (randomize) shuffle(cands);
      if (useLcv && cands.length > 1) {
        var cost = {};
        var a = ADJ[best];
        for (var ci = 0; ci < cands.length; ci++) {
          var cc = cands[ci], n = 0;
          for (var k = 0; k < 20; k++) {
            var u = a[k];
            if (!col[u] && cnt[u * 10 + cc] === 0) n++;
          }
          cost[cc] = n;
        }
        cands.sort(function (p, q) { return cost[p] - cost[q]; });
      }
      for (var j = 0; j < cands.length; j++) {
        var color = cands[j];
        if (++attempts > maxNodes) { aborted = true; return false; }
        assign(best, color);
        log(best * 10 + color);
        var ok = true;
        if (forward) {
          var nb = ADJ[best];
          for (var q = 0; q < 20; q++) {
            var w = nb[q];
            if (!col[w] && sat[w] === 9) { ok = false; break; }
          }
        }
        if (ok && search()) return true;
        if (aborted) return false;
        unassign(best);
        log(-(best * 10 + color));
        backtracks++;
      }
      return false;
    }

    search();
    return {
      ok: found > 0,
      conflict: false,
      solution: first,
      found: found,
      attempts: attempts,
      backtracks: backtracks,
      aborted: aborted,
      trace: trace,
      truncated: truncated
    };
  }

  /* ---------- Geração ----------
   * 1) colore o tabuleiro vazio com a mesma heurística (desempates aleatórios);
   * 2) embaralha os rótulos das cores;
   * 3) mantém k células sorteadas como pistas.
   * Como as pistas vêm de uma coloração completa e válida, existe ao menos uma solução.
   */
  function generate(k) {
    k = Math.max(17, Math.min(81, k | 0));
    var empty = new Array(N).fill(0), full = null;
    for (var tries = 0; tries < 20 && !full; tries++) {
      var r = run(empty, { randomize: true, maxNodes: 100000 });
      if (r.ok) full = r.solution;
    }
    var perm = shuffle([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    var sol = full.map(function (c) { return perm[c - 1]; });
    var idx = shuffle(sol.map(function (_, i) { return i; })).slice(0, k);
    var puzzle = new Array(N).fill(0);
    idx.forEach(function (i) { puzzle[i] = sol[i]; });
    return { puzzle: puzzle, solution: sol };
  }

  /* ---------- Validação ---------- */
  function groups() {
    var g = [], r, c, i;
    for (r = 0; r < 9; r++) { var row = []; for (c = 0; c < 9; c++) row.push(r * 9 + c); g.push(row); }
    for (c = 0; c < 9; c++) { var colm = []; for (r = 0; r < 9; r++) colm.push(r * 9 + c); g.push(colm); }
    for (var b = 0; b < 9; b++) {
      var box = [], br = ((b / 3) | 0) * 3, bc = (b % 3) * 3;
      for (i = 0; i < 9; i++) box.push((br + ((i / 3) | 0)) * 9 + bc + (i % 3));
      g.push(box);
    }
    return g;
  }
  var GROUPS = groups();

  function validate(board, puzzle) {
    var okGroups = 0;
    GROUPS.forEach(function (g) {
      var seen = 0;
      g.forEach(function (i) { if (board[i] >= 1 && board[i] <= 9) seen |= 1 << board[i]; });
      if (seen === 0x3fe) okGroups++;
    });
    var badEdges = 0;
    EDGES.forEach(function (e) { if (board[e[0]] && board[e[0]] === board[e[1]]) badEdges++; });
    var cluesKept = true;
    if (puzzle) for (var i = 0; i < N; i++) if (puzzle[i] && puzzle[i] !== board[i]) cluesKept = false;
    return {
      groups: okGroups, totalGroups: GROUPS.length,
      badEdges: badEdges, totalEdges: EDGES.length,
      cluesKept: cluesKept,
      valid: okGroups === GROUPS.length && badEdges === 0 && cluesKept
    };
  }

  function findConflicts(board) {
    var bad = new Array(N).fill(false);
    for (var i = 0; i < EDGES.length; i++) {
      var a = EDGES[i][0], b = EDGES[i][1];
      if (board[a] && board[a] === board[b]) { bad[a] = true; bad[b] = true; }
    }
    return bad;
  }

  return { N: N, ADJ: ADJ, EDGES: EDGES, run: run, generate: generate, validate: validate, findConflicts: findConflicts };
})();

if (typeof module !== 'undefined') module.exports = SudokuCore;
