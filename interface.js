(function () {
  'use strict';
  var C = SudokuCore;
  var $ = function (id) { return document.getElementById(id); };
  var zeros = function () { return new Array(81).fill(0); };
  var S = { k: 30, puzzle: zeros(), solution: null, view: zeros(), user: zeros(), sel: -1, now: -1, raf: 0, animating: false, layout: 'circle', won: false };
  var G = { started: false, running: false, t0: 0, elapsed: 0, tick: 0, tries: 0, back: 0, errors: 0, over: false };
  var cells = [];
  var reduced = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;

  function fmtMs(ms) {
    if (ms < 0.01) return '< 0,01 ms';
    if (ms < 1) return ms.toFixed(2).replace('.', ',') + ' ms';
    if (ms < 100) return ms.toFixed(1).replace('.', ',') + ' ms';
    return Math.round(ms).toLocaleString('pt-BR') + ' ms';
  }
  function fmtN(n) { return n.toLocaleString('pt-BR'); }
  function status(t) { $('status').textContent = t; }

  /* ---------- Tabuleiro ---------- */
  function buildBoard() {
    var b = $('board');
    for (var i = 0; i < 81; i++) {
      var r = (i / 9) | 0, c = i % 9, el = document.createElement('button');
      el.type = 'button';
      el.dataset.i = i;
      el.style.setProperty('--w', r + c);
      el._base = 'cell' + (c % 3 === 2 && c < 8 ? ' bx' : '') + (r % 3 === 2 && r < 8 ? ' by' : '') + (c === 8 ? ' ex' : '') + (r === 8 ? ' ey' : '');
      b.appendChild(el);
      cells.push(el);
    }
    b.addEventListener('click', function (e) {
      var t = e.target.closest('.cell');
      if (t) select(+t.dataset.i);
    });
    var pad = $('pad');
    for (var d = 1; d <= 9; d++) {
      var bt = document.createElement('button');
      bt.type = 'button'; bt.textContent = d; bt.dataset.d = d;
      bt.style.setProperty('--pc', 'var(--d' + d + ')');
      bt.setAttribute('aria-label', 'Número ' + d);
      pad.appendChild(bt);
    }
    var er = document.createElement('button');
    er.type = 'button'; er.className = 'erase'; er.textContent = 'Apagar'; er.dataset.d = 0;
    pad.appendChild(er);
    pad.addEventListener('click', function (e) {
      var t = e.target.closest('button');
      if (t) setDigit(+t.dataset.d);
    });
  }

  function combined() {
    var a = new Array(81);
    for (var i = 0; i < 81; i++) a[i] = S.view[i] || S.user[i] || 0;
    return a;
  }

  function renderBoard() {
    var vals = combined(), conf = C.findConflicts(vals), tint = $('colorize').checked;
    var peer = new Uint8Array(81);
    if (S.sel >= 0) { var a = C.ADJ[S.sel]; for (var k = 0; k < 20; k++) peer[a[k]] = 1; }
    var selv = S.sel >= 0 ? vals[S.sel] : 0;
    for (var i = 0; i < 81; i++) {
      var v = vals[i], clue = S.puzzle[i] > 0, found = !clue && S.view[i] > 0, user = !clue && !S.view[i] && S.user[i] > 0;
      var cls = cells[i]._base;
      if (clue) cls += ' clue';
      if (found) cls += ' found';
      if (user) cls += ' user';
      if (tint && v) cls += ' tint';
      if (i === S.sel) cls += ' sel';
      else if (selv && v === selv) cls += ' same';
      else if (peer[i]) cls += ' peer';
      if (conf[i]) cls += ' err';
      if (i === S.now) cls += ' now';
      cells[i].className = cls;
      cells[i].dataset.d = v || '';
      cells[i].textContent = v || '';
      cells[i].setAttribute('aria-label', 'Linha ' + (((i / 9) | 0) + 1) + ', coluna ' + (i % 9 + 1) + ', ' +
        (v ? 'número ' + v + (clue ? ', pista' : found ? ', encontrado pelo algoritmo' : ', digitado por você') : 'vazia'));
    }
  }

  function select(i) {
    S.sel = i;
    renderBoard(); drawGraph();
  }

  /* ---------- Placar da partida ---------- */
  function fmtClock(ms) {
    var t = Math.floor(ms / 1000), h = Math.floor(t / 3600), m = Math.floor(t / 60) % 60, sec = t % 60;
    var p = function (n) { return (n < 10 ? '0' : '') + n; };
    return (h ? h + ':' : '') + p(m) + ':' + p(sec);
  }
  function gameTime() { return G.running ? performance.now() - G.t0 : G.elapsed; }
  function startTimer() {
    G.started = true; G.running = true; G.t0 = performance.now();
    G.tick = setInterval(renderGame, 250);
  }
  function stopTimer() {
    if (G.running) { G.elapsed = performance.now() - G.t0; G.running = false; }
    if (G.tick) clearInterval(G.tick);
    G.tick = 0;
  }
  function setBanner(text, kind) {
    var b = $('gBanner');
    if (!text) { b.hidden = true; return; }
    b.hidden = false; b.textContent = text; b.className = 'banner' + (kind ? ' ' + kind : '');
  }
  function renderGame() {
    var need = 81 - S.puzzle.filter(Boolean).length;
    var done = S.user.filter(Boolean).length;
    $('gTime').textContent = fmtClock(gameTime());
    $('gErrors').textContent = fmtN(G.errors); $('gErrors').className = G.errors ? 'bad' : '';
    $('gTries').textContent = fmtN(G.tries);
    $('gBack').textContent = fmtN(G.back);
    $('gFilled').textContent = done + ' de ' + need;
    $('gProg').max = need || 1; $('gProg').value = done;
  }
  function resetGame() {
    stopTimer();
    G = { started: false, running: false, t0: 0, elapsed: 0, tick: 0, tries: 0, back: 0, errors: 0, over: false };
    S.won = false;
    $('board').classList.remove('won');
    $('win').hidden = true;
    setBanner('');
    renderGame();
  }
  function closeWin() {
    $('win').hidden = true;
    var c = cells[S.sel >= 0 ? S.sel : 0]; if (c) c.focus();
  }
  function win() {
    stopTimer(); S.won = true; G.over = true;
    var vals = combined(), v = C.validate(vals, S.puzzle), t = timed({});
    var need = 81 - S.puzzle.filter(Boolean).length;
    renderGame();
    $('wTime').textContent = fmtClock(G.elapsed);
    $('wErrors').textContent = fmtN(G.errors);
    $('wTries').textContent = fmtN(G.tries);
    $('wBack').textContent = fmtN(G.back);
    $('wFilled').textContent = need + ' de ' + need;
    $('wValid').textContent = 'Validação: ' + v.groups + ' de ' + v.totalGroups + ' grupos corretos e ' + v.badEdges + ' de ' + v.totalEdges + ' arestas com cores iguais.';
    $('wAlgo').textContent = 'Para comparar, o algoritmo de coloração resolveu este tabuleiro em ' + fmtMs(t.ms) + ', com ' + fmtN(t.r.attempts) + ' tentativas e ' + fmtN(t.r.backtracks) + ' retrocessos.';
    $('board').classList.add('won');
    setBanner('Você venceu em ' + fmtClock(G.elapsed) + ', com ' + G.errors + (G.errors === 1 ? ' erro.' : ' erros.'));
    status('Você venceu! Todos os vértices estão coloridos e a coloração é válida.');
    $('win').hidden = false;
    $('btnWinNew').focus();
  }

  function setDigit(d) {
    if (S.animating) return;
    if (S.won) { status('Você já venceu esta partida. Gere um novo tabuleiro para jogar de novo.'); return; }
    if (S.sel < 0) { status('Selecione uma célula primeiro.'); return; }
    if (S.puzzle[S.sel]) { status('Essa célula é uma pista inicial e não pode ser alterada.'); return; }
    if (S.view[S.sel]) { status('Essa célula já foi preenchida pelo algoritmo. Use Limpar para jogar de novo.'); return; }
    var i = S.sel, prev = S.user[i], next = (d && prev === d) ? 0 : d;
    if (next === prev) return;
    if (!G.started) startTimer();
    if (prev) G.back++;
    if (next) {
      G.tries++;
      var vals0 = combined(), a = C.ADJ[i], clash = false;
      for (var k = 0; k < 20; k++) if (vals0[a[k]] === next) clash = true;
      if (clash) G.errors++;
    }
    S.user[i] = next;
    renderBoard(); drawGraph(); renderGame();
    var vals = combined();
    var conf = C.findConflicts(vals).some(Boolean);
    var full = vals.every(Boolean);
    if (full && !conf && C.validate(vals, S.puzzle).valid) { win(); return; }
    status(conf ? 'Há números repetidos na mesma linha, coluna ou bloco (em vermelho).' : (full ? 'Tabuleiro cheio, mas ainda há números repetidos.' : ''));
  }

  document.addEventListener('keydown', function (e) {
    if (!$('win').hidden) { if (e.key === 'Escape') closeWin(); return; }
    var t = e.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA')) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key >= '1' && e.key <= '9') { setDigit(+e.key); e.preventDefault(); return; }
    if (e.key === 'Backspace' || e.key === 'Delete' || e.key === '0') { setDigit(0); return; }
    if (S.sel >= 0 && $('pane-board').hidden === false) {
      var r = (S.sel / 9) | 0, c = S.sel % 9, n = S.sel;
      if (e.key === 'ArrowUp' && r > 0) n -= 9;
      else if (e.key === 'ArrowDown' && r < 8) n += 9;
      else if (e.key === 'ArrowLeft' && c > 0) n -= 1;
      else if (e.key === 'ArrowRight' && c < 8) n += 1;
      else return;
      e.preventDefault(); select(n); cells[n].focus();
    }
  });

  /* ---------- Estatísticas ---------- */
  function resetStats() {
    ['stTime', 'stTries', 'stBack', 'stFilled'].forEach(function (id) { $(id).textContent = '—'; });
    var v = $('stValid'); v.textContent = 'Resolva o tabuleiro para validar.'; v.className = '';
    $('stUnique').textContent = 'Não verificada.'; $('stUnique').className = '';
    $('timeNote').textContent = 'O tempo mede só o algoritmo de coloração, sem a animação.';
    $('cmpCard').hidden = true;
  }

  // mede o algoritmo sem rastro, repetindo execuções curtas para ter uma média estável
  function timed(opts) {
    var t0 = performance.now(), n = 0, el = 0, r;
    do { r = C.run(S.puzzle, opts); n++; el = performance.now() - t0; } while (el < 8 && n < 500 && !r.aborted);
    return { r: r, ms: el / n, n: n };
  }

  /* ---------- Gerar, resolver, limpar ---------- */
  function stopAnim() {
    if (S.raf) cancelAnimationFrame(S.raf);
    S.raf = 0; S.animating = false; S.now = -1;
    $('btnSkip').hidden = true; $('prog').hidden = true;
    $('btnGen').disabled = false; $('btnSolve').disabled = false; $('btnClear').disabled = false;
  }

  function generate(quiet) {
    stopAnim();
    var g = C.generate(S.k);
    S.puzzle = g.puzzle; S.solution = null; S.view = g.puzzle.slice(); S.user = zeros(); S.sel = -1;
    resetGame(); resetStats(); renderBoard(); drawGraph(); updateGraphInfo();
    if (!quiet) status(S.k === 81 ? 'Com 81 pistas o tabuleiro já vem completo. Escolha menos pistas para jogar.' : 'Novo tabuleiro com ' + S.k + ' pistas. Selecione uma célula e digite um número de 1 a 9. O cronômetro começa na primeira jogada.');
  }

  function finish(instant) {
    stopAnim();
    if (!instant) { stopTimer(); G.over = true; setBanner('Partida encerrada: o algoritmo completou o tabuleiro. Gere um novo para jogar.', 'info'); }
    S.view = S.solution.slice(); S.user = zeros();
    renderBoard(); drawGraph(); updateGraphInfo();
    if (!instant) status('Coloração completa. Veja a validação ao lado.');
  }

  function playTrace(trace) {
    var idx = 0, last = null, carry = 0, speed = +$('speed').value;
    S.animating = true; S.view = S.puzzle.slice();
    $('btnSkip').hidden = false; $('prog').hidden = false; $('prog').max = trace.length; $('prog').value = 0;
    $('btnGen').disabled = true; $('btnSolve').disabled = true; $('btnClear').disabled = true;
    status('Colorindo os vértices. Passos que voltam atrás aparecem quando uma escolha leva a um beco sem saída.');
    function frame(ts) {
      if (last === null) last = ts;
      carry += (ts - last) / 1000 * speed; last = ts;
      var n = Math.floor(carry); carry -= n;
      while (n-- > 0 && idx < trace.length) {
        var e = trace[idx++];
        if (e > 0) { S.view[(e / 10) | 0] = e % 10; S.now = (e / 10) | 0; }
        else { var m = -e; S.view[(m / 10) | 0] = 0; S.now = (m / 10) | 0; }
      }
      $('prog').value = idx;
      renderBoard(); drawGraph();
      if (idx >= trace.length) { finish(); return; }
      S.raf = requestAnimationFrame(frame);
    }
    S.raf = requestAnimationFrame(frame);
  }

  function solve(instant) {
    if (S.animating) return;
    var res = C.run(S.puzzle, { trace: true });
    if (!res.ok) { status('Não foi possível colorir este tabuleiro.'); return; }
    var t = timed({});
    S.solution = res.solution; S.user = zeros();
    $('stTime').textContent = fmtMs(t.ms);
    $('stTries').textContent = fmtN(res.attempts);
    $('stBack').textContent = fmtN(res.backtracks);
    $('stFilled').textContent = (81 - S.puzzle.filter(Boolean).length) + ' de 81';
    $('timeNote').textContent = 'Tempo médio de ' + t.n + (t.n === 1 ? ' execução' : ' execuções') + ' do algoritmo, sem a animação.';
    var v = C.validate(res.solution, S.puzzle), el = $('stValid');
    el.className = v.valid ? 'good' : 'bad';
    el.textContent = (v.valid ? 'Válido. ' : 'Inválido. ') + v.groups + ' de ' + v.totalGroups + ' grupos corretos, ' +
      v.badEdges + ' de ' + v.totalEdges + ' arestas com cores iguais, pistas ' + (v.cluesKept ? 'preservadas.' : 'alteradas.');
    if (!instant && $('animate').checked && res.trace.length && !res.truncated) playTrace(res.trace);
    else if (!instant && $('animate').checked && res.trace.length) { playTrace(res.trace); }
    else finish(instant);
  }

  function clearBoard() {
    stopAnim();
    S.solution = null; S.view = S.puzzle.slice(); S.user = zeros(); S.sel = -1;
    resetGame(); resetStats(); renderBoard(); drawGraph(); updateGraphInfo();
    status('Tabuleiro reiniciado com as pistas originais.');
  }

  function checkUnique() {
    $('stUnique').className = ''; $('stUnique').textContent = 'Procurando uma segunda solução…';
    setTimeout(function () {
      var r = C.run(S.puzzle, { limit: 2, maxNodes: 400000 }), el = $('stUnique');
      if (r.found >= 2) { el.textContent = 'Há mais de uma solução. As pistas sorteadas não a determinam por completo.'; }
      else if (r.aborted) { el.textContent = 'Inconclusivo: a busca passou de 400 mil tentativas.'; }
      else { el.textContent = 'Solução única.'; el.className = 'good'; }
    }, 30);
  }

  function compare() {
    var body = $('cmpBody'); $('cmpCard').hidden = false;
    body.innerHTML = '<tr><td colspan="4">Executando…</td></tr>';
    setTimeout(function () {
      var variants = [
        { name: 'DSATUR + cor menos restritiva (usada)', o: {}, main: true },
        { name: 'DSATUR, cores em ordem de 1 a 9', o: { lcv: false } },
        { name: 'Sequencial simples, sem heurística', o: { order: 'static', lcv: false, forward: false } }
      ];
      body.innerHTML = '';
      variants.forEach(function (vr) {
        var o = Object.assign({ maxNodes: 300000 }, vr.o), t = timed(o), r = t.r, tr = document.createElement('tr');
        if (vr.main) tr.className = 'main';
        var cells4 = [vr.name, r.aborted ? 'interrompida' : fmtMs(t.ms), r.aborted ? '> 300.000' : fmtN(r.attempts), r.aborted ? '—' : fmtN(r.backtracks)];
        cells4.forEach(function (txt, i) {
          var td = document.createElement('td'); td.textContent = txt; if (i) td.className = 'num'; tr.appendChild(td);
        });
        body.appendChild(tr);
      });
    }, 30);
  }

  /* ---------- Grafo ---------- */
  function cssVar(n) { return getComputedStyle(document.documentElement).getPropertyValue(n).trim(); }

  function layout(w) {
    var xs = [], ys = [], r;
    if (S.layout === 'circle') {
      var R = w * 0.5 - 22;
      r = Math.min(R * Math.sin(Math.PI / 81) * 0.85, 16);
      for (var i = 0; i < 81; i++) {
        var a = -Math.PI / 2 + 2 * Math.PI * i / 81;
        xs.push(w / 2 + R * Math.cos(a)); ys.push(w / 2 + R * Math.sin(a));
      }
    } else {
      var pad = 26, cell = (w - 2 * pad) / 9;
      r = cell * 0.34;
      for (var j = 0; j < 81; j++) { xs.push(pad + cell * (j % 9 + .5)); ys.push(pad + cell * (((j / 9) | 0) + .5)); }
    }
    return { xs: xs, ys: ys, r: r };
  }

  function drawGraph() {
    var cv = $('graph');
    if ($('pane-graph').hidden) return;
    var w = cv.clientWidth; if (!w) return;
    var dpr = window.devicePixelRatio || 1, px = Math.round(w * dpr);
    if (cv.width !== px) { cv.width = px; cv.height = px; }
    var ctx = cv.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, w);
    var L = layout(w), vals = combined(), sel = S.sel;
    var line = cssVar('--line-strong'), accent = cssVar('--accent'), fg = cssVar('--fg'), surf = cssVar('--surface'), muted = cssVar('--muted'), ink = cssVar('--node-ink');
    var i, k;
    // arestas
    ctx.lineWidth = 0.7; ctx.strokeStyle = line; ctx.globalAlpha = sel >= 0 ? 0.13 : 0.3;
    ctx.beginPath();
    C.EDGES.forEach(function (e) { ctx.moveTo(L.xs[e[0]], L.ys[e[0]]); ctx.lineTo(L.xs[e[1]], L.ys[e[1]]); });
    ctx.stroke();
    var peer = new Uint8Array(81);
    if (sel >= 0) {
      ctx.globalAlpha = 0.9; ctx.lineWidth = 1.6; ctx.strokeStyle = accent; ctx.beginPath();
      var a = C.ADJ[sel];
      for (k = 0; k < 20; k++) { peer[a[k]] = 1; ctx.moveTo(L.xs[sel], L.ys[sel]); ctx.lineTo(L.xs[a[k]], L.ys[a[k]]); }
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    // vértices
    var showText = L.r >= 7;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = '700 ' + Math.round(L.r * 1.2) + 'px "Space Grotesk", system-ui, sans-serif';
    for (i = 0; i < 81; i++) {
      var v = vals[i], clue = S.puzzle[i] > 0;
      ctx.beginPath(); ctx.arc(L.xs[i], L.ys[i], L.r, 0, 6.2832);
      ctx.fillStyle = v ? cssVar('--d' + v) : surf; ctx.fill();
      ctx.lineWidth = clue ? 2.2 : 1.2; ctx.strokeStyle = clue ? fg : (v ? surf : muted); ctx.stroke();
      if (v && showText) { ctx.fillStyle = ink; ctx.fillText(v, L.xs[i], L.ys[i] + 0.5); }
    }
    if (sel >= 0) {
      for (i = 0; i < 81; i++) if (peer[i]) {
        ctx.beginPath(); ctx.arc(L.xs[i], L.ys[i], L.r + 2.5, 0, 6.2832); ctx.lineWidth = 1.5; ctx.strokeStyle = accent; ctx.stroke();
      }
      ctx.beginPath(); ctx.arc(L.xs[sel], L.ys[sel], L.r + 4, 0, 6.2832); ctx.lineWidth = 3; ctx.strokeStyle = accent; ctx.stroke();
    }
    if (S.now >= 0) {
      ctx.beginPath(); ctx.arc(L.xs[S.now], L.ys[S.now], L.r + 3, 0, 6.2832); ctx.lineWidth = 2.5; ctx.strokeStyle = fg; ctx.stroke();
    }
  }

  function updateGraphInfo() {
    var el = $('graphInfo');
    if (S.sel < 0) {
      el.textContent = 'Cada ponto é uma célula e cada linha liga duas células que não podem ter o mesmo número. Clique em um vértice para destacar seus 20 vizinhos. Contorno grosso marca as pistas iniciais.';
      return;
    }
    var v = combined()[S.sel], r = ((S.sel / 9) | 0) + 1, c = S.sel % 9 + 1;
    el.textContent = 'Vértice da linha ' + r + ', coluna ' + c + ': ' + (v ? 'cor ' + v : 'ainda sem cor') +
      '. Tem 20 vizinhos: 8 na linha, 8 na coluna e 4 que só dividem o bloco.';
  }

  $('graph').addEventListener('click', function (e) {
    var rect = this.getBoundingClientRect(), w = rect.width, x = e.clientX - rect.left, y = e.clientY - rect.top;
    var L = layout(w), best = -1, bd = Infinity;
    for (var i = 0; i < 81; i++) {
      var d = Math.hypot(L.xs[i] - x, L.ys[i] - y);
      if (d < bd) { bd = d; best = i; }
    }
    if (best >= 0 && bd <= Math.max(L.r * 1.8, 10)) select(best);
    else if (S.sel >= 0) select(-1);
    updateGraphInfo();
  });

  /* ---------- Controles ---------- */
  function setTab(name) {
    var g = name === 'graph';
    $('tab-board').setAttribute('aria-selected', String(!g));
    $('tab-graph').setAttribute('aria-selected', String(g));
    $('pane-board').hidden = g; $('pane-graph').hidden = !g;
    if (g) { drawGraph(); updateGraphInfo(); }
  }
  $('tab-board').addEventListener('click', function () { setTab('board'); });
  $('tab-graph').addEventListener('click', function () { setTab('graph'); });

  function setLayout(l) {
    S.layout = l;
    $('lay-circle').setAttribute('aria-pressed', String(l === 'circle'));
    $('lay-grid').setAttribute('aria-pressed', String(l === 'grid'));
    drawGraph();
  }
  $('lay-circle').addEventListener('click', function () { setLayout('circle'); });
  $('lay-grid').addEventListener('click', function () { setLayout('grid'); });

  function setK(k) {
    S.k = Math.max(17, Math.min(81, k | 0));
    $('clues').value = S.k;
    if (document.activeElement !== $('cluesNum') || +$('cluesNum').value !== S.k) $('cluesNum').value = S.k;
    $('cluesNum').removeAttribute('aria-invalid');
    $('cluesHint').className = 'hint'; $('cluesHint').textContent = 'Digite um valor de 17 a 81, ou use o controle abaixo.';
    $('btnGen').textContent = 'Gerar com ' + S.k + ' pistas';
    Array.prototype.forEach.call($('chips').children, function (b) { b.setAttribute('aria-pressed', String(+b.dataset.k === S.k)); });
  }
  [17, 25, 30, 40, 55, 81].forEach(function (k) {
    var b = document.createElement('button');
    b.type = 'button'; b.className = 'chip'; b.textContent = k; b.dataset.k = k; b.setAttribute('aria-pressed', 'false');
    b.addEventListener('click', function () { setK(k); });
    $('chips').appendChild(b);
  });
  $('clues').addEventListener('input', function () { setK(+this.value); });
  function hintBad(msg) {
    $('cluesNum').setAttribute('aria-invalid', 'true');
    $('cluesHint').className = 'hint bad'; $('cluesHint').textContent = msg;
  }
  $('cluesNum').addEventListener('input', function () {
    var raw = this.value.trim(), n = Number(raw);
    if (raw === '') { hintBad('Digite um valor de 17 a 81.'); return; }
    if (!Number.isInteger(n)) { hintBad('Use um número inteiro entre 17 e 81.'); return; }
    if (n < 17) { if (raw.length >= 2) hintBad('O mínimo é 17 pistas.'); return; }
    if (n > 81) { hintBad('O máximo é 81 pistas.'); return; }
    setK(n);
  });
  $('cluesNum').addEventListener('change', function () {
    var n = Math.round(Number(this.value));
    setK(isNaN(n) ? S.k : Math.max(17, Math.min(81, n)));
  });
  $('cluesNum').addEventListener('keydown', function (e) {
    if (e.key === 'Enter') { e.preventDefault(); var n = Math.round(Number(this.value)); setK(isNaN(n) ? S.k : Math.max(17, Math.min(81, n))); generate(false); }
  });

  $('btnGen').addEventListener('click', function () { generate(false); });
  $('btnSolve').addEventListener('click', function () { solve(false); });
  $('btnSkip').addEventListener('click', function () { if (S.animating && S.solution) finish(); });
  $('btnClear').addEventListener('click', clearBoard);
  $('btnUnique').addEventListener('click', checkUnique);
  $('btnCompare').addEventListener('click', compare);
  $('colorize').addEventListener('change', renderBoard);
  $('btnWinNew').addEventListener('click', function () { generate(false); $('win').hidden = true; });
  $('btnWinClose').addEventListener('click', closeWin);
  $('win').addEventListener('click', function (e) { if (e.target === this) closeWin(); });

  window.addEventListener('resize', drawGraph);
  if (window.ResizeObserver) new ResizeObserver(drawGraph).observe($('graph'));
  new MutationObserver(function () { drawGraph(); }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  if (window.matchMedia) matchMedia('(prefers-color-scheme: dark)').addEventListener('change', drawGraph);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(drawGraph);

  /* ---------- Início: exemplo já resolvido ---------- */
  if (reduced) $('animate').checked = false;
  buildBoard();
  setK(30);
  generate(true);
  updateGraphInfo();
  status('Tabuleiro com 30 pistas pronto. Selecione uma célula e digite um número de 1 a 9, ou use Resolver por coloração para ver o algoritmo.');
})();
