(function(){
  'use strict';

  var CE = window.CE;
  var SVG_NS = 'http://www.w3.org/2000/svg';
  var XLINK_NS = 'http://www.w3.org/1999/xlink';
  var FILES = CE.FILES, NAMES = CE.NAMES, PROMOS = CE.PROMOS, BOTS = CE.BOTS;
  var enemy = CE.enemy, pieceColor = CE.pieceColor;
  var findKing = CE.findKing, inCheck = CE.inCheck, legalMoves = CE.legalMoves, nextState = CE.nextState;
  var PIECE_ID = { k:'pc-k', q:'pc-q', r:'pc-r', b:'pc-b', n:'pc-n', p:'pc-p' };

  function $(id){ return document.getElementById(id); }
  var boardEl = $('board'), bannerEl = $('banner'), bannerTitle = $('bannerTitle'), bannerText = $('bannerText');
  var promoEl = $('promo'), promoRow = $('promoRow');
  var statusEl = $('status'), substatusEl = $('substatus'), turnDot = $('turnDot');
  var movesEl = $('moves'), movesBox = movesEl.parentElement, emptyMovesEl = $('emptyMoves');
  var newBtn = $('newBtn'), undoBtn = $('undoBtn'), flipBtn = $('flipBtn'), bannerNew = $('bannerNew');
  var modeSeg = $('modeSeg'), levelSeg = $('levelSeg'), levelBox = $('levelBox'), taglineEl = $('tagline');

  var state, history, posKeys, current, selected, lastMove, pendingPromo;
  var flipped = false;
  var mode = 'human';
  var botLevel = 2;
  var botTimer = null, botToken = 0, botThinking = false;
  var squares = [];

  function sideName(c){ return c === 'w' ? 'White' : 'Black'; }
  function botMode(){ return mode !== 'human'; }
  function humanColor(){ return mode === 'white' ? 'w' : mode === 'black' ? 'b' : null; }
  function botColor(){ return mode === 'white' ? 'b' : mode === 'black' ? 'w' : null; }
  function botCfg(){ return BOTS[botLevel]; }

  function makePieceSvg(p){
    var svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 100 100');
    svg.setAttribute('class', 'piece ' + (pieceColor(p) === 'w' ? 'white' : 'black'));
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    var use = document.createElementNS(SVG_NS, 'use');
    var ref = '#' + PIECE_ID[p.toLowerCase()];
    use.setAttribute('href', ref);
    use.setAttributeNS(XLINK_NS, 'xlink:href', ref);
    svg.appendChild(use);
    return svg;
  }

  /* ---------- Board DOM (built once, then updated) ---------- */

  function buildBoard(){
    for (var r = 0; r < 8; r++){
      squares.push([]);
      for (var c = 0; c < 8; c++){
        var el = document.createElement('div');
        el.className = 'sq ' + ((r + c) % 2 === 0 ? 'light' : 'dark');
        el.setAttribute('role', 'button');
        el.tabIndex = 0;
        el.dataset.r = String(r);
        el.dataset.c = String(c);
        var host = document.createElement('span');
        host.className = 'piece-host';
        var rankEl = document.createElement('span');
        rankEl.className = 'coord rank';
        rankEl.textContent = String(8 - r);
        var fileEl = document.createElement('span');
        fileEl.className = 'coord file';
        fileEl.textContent = FILES[c];
        el.appendChild(host);
        el.appendChild(rankEl);
        el.appendChild(fileEl);
        el.addEventListener('click', onSquareElClick);
        el.addEventListener('keydown', onSquareKeyDown);
        boardEl.appendChild(el);
        squares[r].push({ el: el, host: host, rankEl: rankEl, fileEl: fileEl, key: '?' });
      }
    }
  }

  function onSquareElClick(e){
    var el = e.currentTarget;
    onSquareClick(Number(el.dataset.r), Number(el.dataset.c));
  }

  function onSquareKeyDown(e){
    if (e.key !== 'Enter' && e.key !== ' ' && e.key !== 'Spacebar') return;
    e.preventDefault();
    var el = e.currentTarget;
    onSquareClick(Number(el.dataset.r), Number(el.dataset.c));
  }

  /* ---------- Rules helpers used by the page ---------- */

  function positionKey(st){
    var epKey = '-';
    if (st.ep){
      var ms = legalMoves(st);
      for (var i = 0; i < ms.length; i++){
        if (ms[i].ep){
          epKey = FILES[st.ep.c] + (8 - st.ep.r);
          break;
        }
      }
    }
    return st.board.map(function(row){ return row.map(function(p){ return p || '.'; }).join(''); }).join('')
      + '|' + st.turn + '|'
      + (st.castling.K ? 'K' : '') + (st.castling.Q ? 'Q' : '') + (st.castling.k ? 'k' : '') + (st.castling.q ? 'q' : '') + '|'
      + epKey;
  }

  function repetitionCount(){
    var key = posKeys[posKeys.length - 1];
    var n = 0;
    for (var i = 0; i < posKeys.length; i++) if (posKeys[i] === key) n++;
    return n;
  }

  function insufficientMaterial(board){
    var pieces = [];
    for (var r = 0; r < 8; r++) for (var c = 0; c < 8; c++){
      var p = board[r][c];
      if (!p) continue;
      var l = p.toLowerCase();
      if (l === 'p' || l === 'r' || l === 'q') return false;
      if (l === 'n' || l === 'b'){
        pieces.push({ l: l, color: pieceColor(p), r: r, c: c });
        if (pieces.length > 2) return false;
      }
    }
    if (pieces.length <= 1) return true;
    if (pieces.length === 2){
      var a = pieces[0], b = pieces[1];
      return a.l === 'b' && b.l === 'b' && a.color !== b.color
        && (a.r + a.c) % 2 === (b.r + b.c) % 2;
    }
    return false;
  }

  function resultText(res){
    var cfg = botMode() ? botCfg() : null;
    switch (res.type){
      case 'checkmate':
        if (cfg){
          return { title: 'Checkmate!', text: res.winner === humanColor() ? 'You win!' : cfg.name + ' wins.' };
        }
        return { title: 'Checkmate!', text: sideName(res.winner) + ' wins.' };
      case 'stalemate': return { title: 'Stalemate', text: 'The game is a draw.' };
      case 'fifty': return { title: 'Draw', text: 'Fifty moves passed with no pawn move and no capture.' };
      case 'material': return { title: 'Draw', text: 'Not enough pieces remain to checkmate.' };
      case 'repetition': return { title: 'Draw', text: 'The same position occurred three times.' };
    }
    return { title: 'Game over', text: '' };
  }

  function toSan(st, move, legal){
    if (move.castle === 'K') return 'O-O';
    if (move.castle === 'Q') return 'O-O-O';
    var lower = move.piece.toLowerCase();
    var san = '';
    var i;
    if (lower !== 'p'){
      san += lower.toUpperCase();
      var others = [];
      for (i = 0; i < legal.length; i++){
        var m = legal[i];
        if (m !== move && m.piece === move.piece && m.to.r === move.to.r && m.to.c === move.to.c) others.push(m);
      }
      if (others.length){
        var sameFile = false, sameRank = false;
        for (i = 0; i < others.length; i++){
          if (others[i].from.c === move.from.c) sameFile = true;
          if (others[i].from.r === move.from.r) sameRank = true;
        }
        if (!sameFile) san += FILES[move.from.c];
        else if (!sameRank) san += String(8 - move.from.r);
        else san += FILES[move.from.c] + (8 - move.from.r);
      }
    }
    if (move.captured){
      if (lower === 'p') san += FILES[move.from.c];
      san += 'x';
    }
    san += FILES[move.to.c] + (8 - move.to.r);
    if (move.promotion) san += '=' + move.promotion.toUpperCase();
    return san;
  }

  /* ---------- Game flow ---------- */

  function newGame(){
    cancelBot();
    var board = [
      ['r','n','b','q','k','b','n','r'],
      ['p','p','p','p','p','p','p','p'],
      [null,null,null,null,null,null,null,null],
      [null,null,null,null,null,null,null,null],
      [null,null,null,null,null,null,null,null],
      [null,null,null,null,null,null,null,null],
      ['P','P','P','P','P','P','P','P'],
      ['R','N','B','Q','K','B','N','R']
    ];
    state = {
      board: board,
      turn: 'w',
      castling: { K: true, Q: true, k: true, q: true },
      ep: null,
      halfmove: 0,
      fullmove: 1
    };
    history = [];
    posKeys = [positionKey(state)];
    selected = null;
    pendingPromo = null;
    lastMove = null;
    flipped = mode === 'black';
    refreshPosition();
  }

  function refreshPosition(){
    var legal = legalMoves(state);
    var check = inCheck(state.board, state.turn);
    var result = null;
    if (legal.length === 0){
      result = check ? { type: 'checkmate', winner: enemy(state.turn) } : { type: 'stalemate' };
    } else if (state.halfmove >= 100){
      result = { type: 'fifty' };
    } else if (insufficientMaterial(state.board)){
      result = { type: 'material' };
    } else if (repetitionCount() >= 3){
      result = { type: 'repetition' };
    }
    current = { legal: legal, check: check, result: result };
    if (result) selected = null;
    render();
    maybeScheduleBot();
  }

  function commitMove(move){
    var sanBase = toSan(state, move, current.legal);
    var prev = {
      board: state.board,
      turn: state.turn,
      castling: state.castling,
      ep: state.ep,
      halfmove: state.halfmove,
      fullmove: state.fullmove,
      lastMove: lastMove
    };
    state = nextState(state, move);
    lastMove = { from: { r: move.from.r, c: move.from.c }, to: { r: move.to.r, c: move.to.c } };
    posKeys.push(positionKey(state));
    var san = sanBase;
    var oppLegal = legalMoves(state);
    var oppCheck = inCheck(state.board, state.turn);
    if (oppLegal.length === 0 && oppCheck) san += '#';
    else if (oppCheck) san += '+';
    history.push({ prev: prev, san: san, move: move });
    selected = null;
    refreshPosition();
  }

  function restorePrev(){
    var entry = history.pop();
    var prev = entry.prev;
    state = { board: prev.board, turn: prev.turn, castling: prev.castling, ep: prev.ep, halfmove: prev.halfmove, fullmove: prev.fullmove };
    lastMove = prev.lastMove;
    posKeys.pop();
  }

  function canUndo(){
    if (pendingPromo) return true;
    if (!history.length) return false;
    if (!botMode()) return true;
    var hc = humanColor();
    for (var i = 0; i < history.length; i++){
      if (pieceColor(history[i].move.piece) === hc) return true;
    }
    return false;
  }

  function undo(){
    cancelBot();
    if (pendingPromo){ pendingPromo = null; render(); return; }
    if (!history.length) return;
    restorePrev();
    if (botMode() && state.turn !== humanColor() && history.length){
      restorePrev();
    }
    selected = null;
    refreshPosition();
  }

  /* ---------- Bots ---------- */

  function cancelBot(){
    if (botTimer){ clearTimeout(botTimer); botTimer = null; }
    botToken++;
    botThinking = false;
  }

  function maybeScheduleBot(){
    if (!botMode() || botTimer || botThinking) return;
    if (current.result || pendingPromo) return;
    if (state.turn !== botColor()) return;
    var token = ++botToken;
    botThinking = true;
    render();
    botTimer = setTimeout(function(){
      botTimer = null;
      if (token !== botToken) return;
      var move = null;
      try {
        move = CE.chooseMove(state, botLevel);
      } catch (err) {
        move = null;
      }
      if (token !== botToken) return;
      botThinking = false;
      if (!move && current.legal.length){
        move = current.legal[Math.floor(Math.random() * current.legal.length)];
      }
      if (move && !current.result && state.turn === botColor()){
        var legalMove = findLegalMatch(move);
        if (legalMove){ commitMove(legalMove); return; }
      }
      render();
    }, 150);
  }

  function findLegalMatch(move){
    for (var i = 0; i < current.legal.length; i++){
      var m = current.legal[i];
      if (m.from.r === move.from.r && m.from.c === move.from.c
          && m.to.r === move.to.r && m.to.c === move.to.c
          && (m.promotion || '') === (move.promotion || '')) return m;
    }
    return null;
  }

  /* ---------- Interaction ---------- */

  function onSquareClick(r, c){
    if (pendingPromo || current.result || botThinking) return;
    if (botMode() && state.turn !== humanColor()) return;
    var p = state.board[r][c];
    if (selected){
      var opts = [];
      for (var i = 0; i < current.legal.length; i++){
        var m = current.legal[i];
        if (m.from.r === selected.r && m.from.c === selected.c && m.to.r === r && m.to.c === c) opts.push(m);
      }
      if (opts.length){
        if (opts.length > 1 && opts[0].promotion){
          pendingPromo = { from: selected, to: { r: r, c: c }, moves: opts, color: state.turn };
          selected = null;
          render();
          return;
        }
        commitMove(opts[0]);
        return;
      }
      if (p && pieceColor(p) === state.turn && !(selected.r === r && selected.c === c)){
        selected = { r: r, c: c };
      } else {
        selected = null;
      }
      render();
      return;
    }
    if (p && pieceColor(p) === state.turn){
      selected = { r: r, c: c };
      render();
    }
  }

  /* ---------- Rendering ---------- */

  function render(){
    renderBoard();
    renderPanel();
    renderOverlays();
  }

  function renderBoard(){
    var targets = {};
    var i;
    if (selected){
      for (i = 0; i < current.legal.length; i++){
        var m = current.legal[i];
        if (m.from.r === selected.r && m.from.c === selected.c){
          targets[m.to.r * 8 + m.to.c] = { capture: !!m.captured };
        }
      }
    }
    var checkSq = current.check ? findKing(state.board, state.turn) : null;
    for (var r = 0; r < 8; r++){
      for (var c = 0; c < 8; c++){
        var sq = squares[r][c];
        var el = sq.el;
        var p = state.board[r][c];
        var gr = String((flipped ? 7 - r : r) + 1);
        var gc = String((flipped ? 7 - c : c) + 1);
        if (el.style.gridRow !== gr) el.style.gridRow = gr;
        if (el.style.gridColumn !== gc) el.style.gridColumn = gc;
        var cls = 'sq ' + ((r + c) % 2 === 0 ? 'light' : 'dark');
        if (selected && selected.r === r && selected.c === c) cls += ' selected';
        if (lastMove && ((lastMove.from.r === r && lastMove.from.c === c) || (lastMove.to.r === r && lastMove.to.c === c))) cls += ' last';
        if (checkSq && checkSq.r === r && checkSq.c === c) cls += ' check';
        var t = targets[r * 8 + c];
        if (t) cls += t.capture ? ' capture' : ' dot';
        if (el.className !== cls) el.className = cls;
        var rankDisp = (c === (flipped ? 7 : 0)) ? '' : 'none';
        var fileDisp = (r === (flipped ? 0 : 7)) ? '' : 'none';
        if (sq.rankEl.style.display !== rankDisp) sq.rankEl.style.display = rankDisp;
        if (sq.fileEl.style.display !== fileDisp) sq.fileEl.style.display = fileDisp;
        var key = p || '';
        if (sq.key !== key){
          sq.key = key;
          sq.host.innerHTML = '';
          if (p) sq.host.appendChild(makePieceSvg(p));
          var label = FILES[c] + (8 - r);
          if (p) label += ', ' + sideName(pieceColor(p)) + ' ' + NAMES[p.toLowerCase()];
          el.setAttribute('aria-label', label);
        }
      }
    }
  }

  function setSegmentStates(){
    var i, btns;
    btns = modeSeg.querySelectorAll('[data-mode]');
    for (i = 0; i < btns.length; i++) btns[i].classList.toggle('active', btns[i].dataset.mode === mode);
    btns = levelSeg.querySelectorAll('[data-level]');
    for (i = 0; i < btns.length; i++) btns[i].classList.toggle('active', Number(btns[i].dataset.level) === botLevel);
    levelBox.hidden = !botMode();
  }

  function renderPanel(){
    var res = current.result;
    var thinking = botMode() && botThinking && !res;
    turnDot.className = 'dot ' + state.turn + (thinking ? ' thinking' : '');
    if (res){
      var info = resultText(res);
      statusEl.textContent = info.title;
      substatusEl.textContent = info.text;
    } else if (botMode()){
      var cfg = botCfg();
      if (state.turn === botColor()){
        statusEl.textContent = cfg.name + ' is thinking...';
        substatusEl.textContent = 'You play ' + sideName(humanColor()) + '.';
      } else {
        statusEl.textContent = sideName(state.turn) + ' to move';
        substatusEl.textContent = current.check ? 'You are in check.' : 'You play ' + sideName(humanColor()) + ' vs ' + cfg.name + '.';
      }
    } else {
      statusEl.textContent = sideName(state.turn) + ' to move';
      substatusEl.textContent = current.check ? sideName(state.turn) + ' is in check.' : '';
    }
    substatusEl.classList.toggle('warn', !!current.check && !res);

    movesEl.innerHTML = '';
    for (var i = 0; i < history.length; i += 2){
      var li = document.createElement('li');
      var num = document.createElement('span');
      num.className = 'num';
      num.textContent = (i / 2 + 1) + '.';
      var w = document.createElement('span');
      w.className = 'mv' + (i === history.length - 1 ? ' current' : '');
      w.textContent = history[i].san;
      var b = document.createElement('span');
      b.className = 'mv' + (i + 1 === history.length - 1 ? ' current' : '');
      b.textContent = history[i + 1] ? history[i + 1].san : '';
      li.appendChild(num); li.appendChild(w); li.appendChild(b);
      movesEl.appendChild(li);
    }
    emptyMovesEl.hidden = history.length > 0;
    movesBox.scrollTop = movesBox.scrollHeight;
    undoBtn.disabled = !canUndo();

    if (botMode()){
      taglineEl.textContent = 'You play ' + sideName(humanColor()) + ' against ' + botCfg().name + '. Click a piece, then click a square.';
    } else {
      taglineEl.textContent = 'Two players on one screen. Click a piece, then click a square.';
    }
    setSegmentStates();
  }

  function renderOverlays(){
    var res = current.result;
    bannerEl.hidden = !res;
    if (res){
      var info = resultText(res);
      bannerTitle.textContent = info.title;
      bannerText.textContent = info.text;
    }
    promoEl.hidden = !pendingPromo;
    if (pendingPromo){
      promoRow.innerHTML = '';
      for (var i = 0; i < PROMOS.length; i++){
        var pr = PROMOS[i];
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'promo-btn';
        btn.dataset.promo = pr;
        btn.setAttribute('aria-label', 'Promote to ' + NAMES[pr]);
        btn.appendChild(makePieceSvg(pendingPromo.color === 'w' ? pr.toUpperCase() : pr));
        promoRow.appendChild(btn);
      }
    }
  }

  /* ---------- Events ---------- */

  promoRow.addEventListener('click', function(e){
    var btn = e.target.closest('[data-promo]');
    if (!btn || !pendingPromo) return;
    var wanted = btn.dataset.promo;
    var move = null;
    for (var i = 0; i < pendingPromo.moves.length; i++){
      if (pendingPromo.moves[i].promotion === wanted) move = pendingPromo.moves[i];
    }
    pendingPromo = null;
    if (move) commitMove(move); else render();
  });

  modeSeg.addEventListener('click', function(e){
    var btn = e.target.closest('[data-mode]');
    if (!btn || btn.dataset.mode === mode) return;
    mode = btn.dataset.mode;
    newGame();
  });

  levelSeg.addEventListener('click', function(e){
    var btn = e.target.closest('[data-level]');
    if (!btn) return;
    var lvl = Number(btn.dataset.level);
    if (lvl === botLevel) return;
    botLevel = lvl;
    newGame();
  });

  newBtn.addEventListener('click', newGame);
  bannerNew.addEventListener('click', newGame);
  undoBtn.addEventListener('click', undo);
  flipBtn.addEventListener('click', function(){ flipped = !flipped; render(); });

  document.addEventListener('keydown', function(e){
    if (e.key !== 'Escape') return;
    if (pendingPromo){ pendingPromo = null; render(); }
    else if (selected){ selected = null; render(); }
  });

  buildBoard();
  newGame();
})();
