(function(){
  'use strict';

  var FILES = 'abcdefgh';
  var KNIGHT = [[-2,-1],[-2,1],[-1,-2],[-1,2],[1,-2],[1,2],[2,-1],[2,1]];
  var DIAG = [[-1,-1],[-1,1],[1,-1],[1,1]];
  var ORTHO = [[-1,0],[1,0],[0,-1],[0,1]];
  var ALL8 = DIAG.concat(ORTHO);
  var PROMOS = ['q','r','b','n'];
  var NAMES = { k:'king', q:'queen', r:'rook', b:'bishop', n:'knight', p:'pawn' };
  var VALUES = { p:100, n:320, b:330, r:500, q:900, k:0 };
  var MATE = 100000;
  var BOTS = {
    1: { name:'Pawn Bot', level:'Easy', depth:1, timeMs:0, margin:45 },
    2: { name:'Knight Bot', level:'Medium', depth:2, timeMs:500, margin:20 },
    3: { name:'Queen Bot', level:'Hard', depth:4, timeMs:1200, margin:0 }
  };

  function enemy(c){ return c === 'w' ? 'b' : 'w'; }
  function pieceColor(p){ return p === p.toUpperCase() ? 'w' : 'b'; }
  function inside(r, c){ return r >= 0 && r < 8 && c >= 0 && c < 8; }
  function cloneBoard(b){ return b.map(function(row){ return row.slice(); }); }

  /* ---------- Attacks ---------- */

  function isAttacked(board, r, c, by){
    var pDir = by === 'w' ? 1 : -1;
    var dc, pr, pc, p, i, rr, cc;
    for (dc = -1; dc <= 1; dc += 2){
      pr = r + pDir; pc = c + dc;
      if (inside(pr, pc) && board[pr][pc] === (by === 'w' ? 'P' : 'p')) return true;
    }
    for (i = 0; i < KNIGHT.length; i++){
      rr = r + KNIGHT[i][0]; cc = c + KNIGHT[i][1];
      if (inside(rr, cc) && board[rr][cc] === (by === 'w' ? 'N' : 'n')) return true;
    }
    for (i = 0; i < ALL8.length; i++){
      rr = r + ALL8[i][0]; cc = c + ALL8[i][1];
      if (inside(rr, cc) && board[rr][cc] === (by === 'w' ? 'K' : 'k')) return true;
    }
    var sliderSets = [
      { dirs: DIAG, pieces: by === 'w' ? ['B','Q'] : ['b','q'] },
      { dirs: ORTHO, pieces: by === 'w' ? ['R','Q'] : ['r','q'] }
    ];
    for (var s = 0; s < sliderSets.length; s++){
      var dirs = sliderSets[s].dirs;
      var set = sliderSets[s].pieces;
      for (i = 0; i < dirs.length; i++){
        rr = r + dirs[i][0]; cc = c + dirs[i][1];
        while (inside(rr, cc)){
          p = board[rr][cc];
          if (p){
            if (set.indexOf(p) !== -1) return true;
            break;
          }
          rr += dirs[i][0]; cc += dirs[i][1];
        }
      }
    }
    return false;
  }

  function findKing(board, color){
    var k = color === 'w' ? 'K' : 'k';
    for (var r = 0; r < 8; r++) for (var c = 0; c < 8; c++){
      if (board[r][c] === k) return { r: r, c: c };
    }
    return null;
  }

  function inCheck(board, color){
    var k = findKing(board, color);
    return !!k && isAttacked(board, k.r, k.c, enemy(color));
  }

  /* ---------- Move generation ---------- */

  function genPseudo(board, turn, castling, ep){
    var moves = [];
    function add(from, to, extra){
      var m = { from: from, to: to, piece: board[from.r][from.c], captured: board[to.r][to.c] || null };
      if (extra) for (var key in extra) m[key] = extra[key];
      moves.push(m);
    }
    for (var r = 0; r < 8; r++) for (var c = 0; c < 8; c++){
      var p = board[r][c];
      if (!p || pieceColor(p) !== turn) continue;
      var lower = p.toLowerCase();
      var from = { r: r, c: c };
      var i, tr, tc, t, offs, dirs;
      if (lower === 'p'){
        var dir = turn === 'w' ? -1 : 1;
        var startRow = turn === 'w' ? 6 : 1;
        var promoRow = turn === 'w' ? 0 : 7;
        var oneR = r + dir;
        if (inside(oneR, c) && !board[oneR][c]){
          if (oneR === promoRow){
            for (i = 0; i < PROMOS.length; i++) add(from, { r: oneR, c: c }, { promotion: PROMOS[i] });
          } else {
            add(from, { r: oneR, c: c });
            var twoR = r + 2 * dir;
            if (r === startRow && !board[twoR][c]) add(from, { r: twoR, c: c }, { "double": true });
          }
        }
        for (i = -1; i <= 1; i += 2){
          tr = oneR; tc = c + i;
          if (!inside(tr, tc)) continue;
          t = board[tr][tc];
          if (t && pieceColor(t) !== turn){
            if (tr === promoRow){
              for (var j = 0; j < PROMOS.length; j++) add(from, { r: tr, c: tc }, { promotion: PROMOS[j] });
            } else {
              add(from, { r: tr, c: tc });
            }
          } else if (!t && ep && ep.r === tr && ep.c === tc){
            moves.push({ from: from, to: { r: tr, c: tc }, piece: p, captured: turn === 'w' ? 'p' : 'P', ep: true });
          }
        }
      } else if (lower === 'n' || lower === 'k'){
        offs = lower === 'n' ? KNIGHT : ALL8;
        for (i = 0; i < offs.length; i++){
          tr = r + offs[i][0]; tc = c + offs[i][1];
          if (!inside(tr, tc)) continue;
          t = board[tr][tc];
          if (t && pieceColor(t) === turn) continue;
          add(from, { r: tr, c: tc });
        }
        if (lower === 'k'){
          var homeRow = turn === 'w' ? 7 : 0;
          if (r === homeRow && c === 4){
            var opp = enemy(turn);
            var kSide = turn === 'w' ? castling.K : castling.k;
            var qSide = turn === 'w' ? castling.Q : castling.q;
            var rook = turn === 'w' ? 'R' : 'r';
            if (kSide && board[homeRow][7] === rook && !board[homeRow][5] && !board[homeRow][6]
                && !isAttacked(board, homeRow, 4, opp) && !isAttacked(board, homeRow, 5, opp) && !isAttacked(board, homeRow, 6, opp)){
              add(from, { r: homeRow, c: 6 }, { castle: 'K' });
            }
            if (qSide && board[homeRow][0] === rook && !board[homeRow][1] && !board[homeRow][2] && !board[homeRow][3]
                && !isAttacked(board, homeRow, 4, opp) && !isAttacked(board, homeRow, 3, opp) && !isAttacked(board, homeRow, 2, opp)){
              add(from, { r: homeRow, c: 2 }, { castle: 'Q' });
            }
          }
        }
      } else {
        dirs = lower === 'b' ? DIAG : lower === 'r' ? ORTHO : ALL8;
        for (i = 0; i < dirs.length; i++){
          tr = r + dirs[i][0]; tc = c + dirs[i][1];
          while (inside(tr, tc)){
            t = board[tr][tc];
            if (!t){ add(from, { r: tr, c: tc }); }
            else { if (pieceColor(t) !== turn) add(from, { r: tr, c: tc }); break; }
            tr += dirs[i][0]; tc += dirs[i][1];
          }
        }
      }
    }
    return moves;
  }

  function applyMove(board, m){
    var p = board[m.from.r][m.from.c];
    board[m.from.r][m.from.c] = null;
    if (m.ep) board[m.from.r][m.to.c] = null;
    board[m.to.r][m.to.c] = m.promotion
      ? (pieceColor(p) === 'w' ? m.promotion.toUpperCase() : m.promotion)
      : p;
    if (m.castle === 'K'){
      board[m.from.r][5] = board[m.from.r][7];
      board[m.from.r][7] = null;
    } else if (m.castle === 'Q'){
      board[m.from.r][3] = board[m.from.r][0];
      board[m.from.r][0] = null;
    }
  }

  function leavesKingSafe(board, m, color){
    var b = cloneBoard(board);
    applyMove(b, m);
    var k = findKing(b, color);
    return !!k && !isAttacked(b, k.r, k.c, enemy(color));
  }

  function legalMoves(st){
    var pseudo = genPseudo(st.board, st.turn, st.castling, st.ep);
    var out = [];
    for (var i = 0; i < pseudo.length; i++){
      if (leavesKingSafe(st.board, pseudo[i], st.turn)) out.push(pseudo[i]);
    }
    return out;
  }

  /* ---------- State transition ---------- */

  function nextState(st, move){
    var p = move.piece;
    var color = pieceColor(p);
    var lower = p.toLowerCase();
    var ns = {
      board: cloneBoard(st.board),
      turn: enemy(color),
      castling: { K: st.castling.K, Q: st.castling.Q, k: st.castling.k, q: st.castling.q },
      ep: null,
      halfmove: (lower === 'p' || move.captured) ? 0 : (st.halfmove || 0) + 1,
      fullmove: (st.fullmove || 1) + (color === 'b' ? 1 : 0)
    };
    applyMove(ns.board, move);
    if (lower === 'k'){
      if (color === 'w'){ ns.castling.K = false; ns.castling.Q = false; }
      else { ns.castling.k = false; ns.castling.q = false; }
    }
    function clearRook(r, c){
      if (r === 7 && c === 0) ns.castling.Q = false;
      else if (r === 7 && c === 7) ns.castling.K = false;
      else if (r === 0 && c === 0) ns.castling.q = false;
      else if (r === 0 && c === 7) ns.castling.k = false;
    }
    if (lower === 'r') clearRook(move.from.r, move.from.c);
    if (move.captured && move.captured.toLowerCase() === 'r' && !move.ep) clearRook(move.to.r, move.to.c);
    if (move["double"]) ns.ep = { r: (move.from.r + move.to.r) / 2, c: move.from.c };
    return ns;
  }

  /* ---------- Evaluation ---------- */

  var PST = {
    p: [
       0,  0,  0,  0,  0,  0,  0,  0,
      50, 50, 50, 50, 50, 50, 50, 50,
      10, 10, 20, 30, 30, 20, 10, 10,
       5,  5, 10, 25, 25, 10,  5,  5,
       0,  0,  0, 20, 20,  0,  0,  0,
       5, -5,-10,  0,  0,-10, -5,  5,
       5, 10, 10,-20,-20, 10, 10,  5,
       0,  0,  0,  0,  0,  0,  0,  0
    ],
    n: [
     -50,-40,-30,-30,-30,-30,-40,-50,
     -40,-20,  0,  0,  0,  0,-20,-40,
     -30,  0, 10, 15, 15, 10,  0,-30,
     -30,  5, 15, 20, 20, 15,  5,-30,
     -30,  0, 15, 20, 20, 15,  0,-30,
     -30,  5, 10, 15, 15, 10,  5,-30,
     -40,-20,  0,  5,  5,  0,-20,-40,
     -50,-40,-30,-30,-30,-30,-40,-50
    ],
    b: [
     -20,-10,-10,-10,-10,-10,-10,-20,
     -10,  0,  0,  0,  0,  0,  0,-10,
     -10,  0,  5, 10, 10,  5,  0,-10,
     -10,  5,  5, 10, 10,  5,  5,-10,
     -10,  0, 10, 10, 10, 10,  0,-10,
     -10, 10, 10, 10, 10, 10, 10,-10,
     -10,  5,  0,  0,  0,  0,  5,-10,
     -20,-10,-10,-10,-10,-10,-10,-20
    ],
    r: [
       0,  0,  0,  0,  0,  0,  0,  0,
       5, 10, 10, 10, 10, 10, 10,  5,
      -5,  0,  0,  0,  0,  0,  0, -5,
      -5,  0,  0,  0,  0,  0,  0, -5,
      -5,  0,  0,  0,  0,  0,  0, -5,
      -5,  0,  0,  0,  0,  0,  0, -5,
      -5,  0,  0,  0,  0,  0,  0, -5,
       0,  0,  0,  5,  5,  0,  0,  0
    ],
    q: [
     -20,-10,-10, -5, -5,-10,-10,-20,
     -10,  0,  0,  0,  0,  0,  0,-10,
     -10,  0,  5,  5,  5,  5,  0,-10,
      -5,  0,  5,  5,  5,  5,  0, -5,
       0,  0,  5,  5,  5,  5,  0, -5,
     -10,  5,  5,  5,  5,  5,  0,-10,
     -10,  0,  5,  0,  0,  0,  0,-10,
     -20,-10,-10, -5, -5,-10,-10,-20
    ],
    k: [
     -30,-40,-40,-50,-50,-40,-40,-30,
     -30,-40,-40,-50,-50,-40,-40,-30,
     -30,-40,-40,-50,-50,-40,-40,-30,
     -30,-40,-40,-50,-50,-40,-40,-30,
     -20,-30,-30,-40,-40,-30,-30,-20,
     -10,-20,-20,-20,-20,-20,-20,-10,
      20, 20,  0,  0,  0,  0, 20, 20,
      20, 30, 10,  0,  0, 10, 30, 20
    ]
  };

  function evaluate(st){
    var score = 0;
    var b = st.board;
    for (var r = 0; r < 8; r++){
      for (var c = 0; c < 8; c++){
        var p = b[r][c];
        if (!p) continue;
        var l = p.toLowerCase();
        if (pieceColor(p) === 'w') score += VALUES[l] + PST[l][r * 8 + c];
        else score -= VALUES[l] + PST[l][(7 - r) * 8 + c];
      }
    }
    return score;
  }

  /* ---------- Search ---------- */

  var nodes = 0, searchDeadline = 0, searchAbort = false;

  function orderMoves(moves){
    for (var i = 0; i < moves.length; i++){
      var m = moves[i];
      var s = 0;
      if (m.captured) s += 10000 + 10 * VALUES[m.captured.toLowerCase()] - VALUES[m.piece.toLowerCase()];
      if (m.promotion) s += 8000 + VALUES[m.promotion];
      if (m.castle) s += 60;
      m._order = s;
    }
    moves.sort(function(a, b){ return b._order - a._order; });
  }

  function quiesce(st, alpha, beta, ply, qdepth){
    if ((nodes & 255) === 0 && Date.now() > searchDeadline) searchAbort = true;
    if (searchAbort) return 0;
    nodes++;
    var sideMul = st.turn === 'w' ? 1 : -1;
    var stand = sideMul * evaluate(st);
    var check = inCheck(st.board, st.turn);
    var legal;
    if (check){
      if (qdepth >= 4) return stand;
      legal = legalMoves(st);
      if (!legal.length) return -MATE + ply;
    } else {
      if (stand >= beta) return beta;
      if (stand > alpha) alpha = stand;
      if (qdepth >= 3) return alpha;
      var all = legalMoves(st);
      legal = [];
      for (var i = 0; i < all.length; i++){
        if (all[i].captured || all[i].promotion) legal.push(all[i]);
      }
      if (!legal.length) return alpha;
    }
    orderMoves(legal);
    for (var j = 0; j < legal.length; j++){
      var mv = legal[j];
      if (!check && qdepth >= 1 && !mv.promotion && mv.captured){
        if (stand + VALUES[mv.captured.toLowerCase()] + 200 < alpha) continue;
      }
      var ns = nextState(st, mv);
      var score = -quiesce(ns, -beta, -alpha, ply + 1, qdepth + 1);
      if (searchAbort) return 0;
      if (score >= beta) return beta;
      if (score > alpha) alpha = score;
    }
    return alpha;
  }

  function negamax(st, depth, alpha, beta, ply){
    if ((nodes & 255) === 0 && Date.now() > searchDeadline) searchAbort = true;
    if (searchAbort) return 0;
    nodes++;
    if (depth <= 0) return quiesce(st, alpha, beta, ply, 0);
    var legal = legalMoves(st);
    if (!legal.length){
      return inCheck(st.board, st.turn) ? -MATE + ply : 0;
    }
    orderMoves(legal);
    var best = -Infinity;
    for (var i = 0; i < legal.length; i++){
      var ns = nextState(st, legal[i]);
      var score = -negamax(ns, depth - 1, -beta, -alpha, ply + 1);
      if (searchAbort) return 0;
      if (score > best) best = score;
      if (score > alpha) alpha = score;
      if (alpha >= beta) break;
    }
    return best;
  }

  function rootSearch(st, maxDepth, timeMs, fullWindow){
    var legal = legalMoves(st);
    if (!legal.length) return [];
    orderMoves(legal);
    var ordered = [];
    for (var i = 0; i < legal.length; i++) ordered.push({ move: legal[i], score: 0 });
    nodes = 0;
    searchAbort = false;
    searchDeadline = Date.now() + Math.max(60, timeMs);
    for (var depth = 1; depth <= maxDepth; depth++){
      if (depth > 1) ordered.sort(function(a, b){ return b.score - a.score; });
      searchAbort = false;
      var alpha = -Infinity;
      var iter = [];
      var aborted = false;
      for (var k = 0; k < ordered.length; k++){
        var m = ordered[k].move;
        var ns = nextState(st, m);
        var score;
        if (fullWindow || k === 0){
          score = -negamax(ns, depth - 1, -Infinity, Infinity, 1);
        } else {
          score = -negamax(ns, depth - 1, -Infinity, -alpha, 1);
        }
        if (searchAbort){ aborted = true; break; }
        if (score > alpha) alpha = score;
        iter.push({ move: m, score: score });
        if (nodes > 250000){ aborted = true; break; }
      }
      if (aborted) break;
      ordered = iter;
    }
    return ordered;
  }

  function chooseMove(st, level){
    var cfg = BOTS[level] || BOTS[2];
    var legal = legalMoves(st);
    if (!legal.length) return null;
    if (level === 1){
      var bestMove = null, bestScore = -Infinity;
      var sideMul = st.turn === 'w' ? 1 : -1;
      for (var i = 0; i < legal.length; i++){
        var ns = nextState(st, legal[i]);
        var replies = legalMoves(ns);
        var sc;
        if (!replies.length){
          sc = inCheck(ns.board, ns.turn) ? 90000 : 0;
        } else {
          sc = sideMul * evaluate(ns) + (Math.random() * 2 - 1) * cfg.margin;
        }
        if (sc > bestScore){ bestScore = sc; bestMove = legal[i]; }
      }
      return bestMove;
    }
    var scores = rootSearch(st, cfg.depth, cfg.timeMs, level === 2);
    if (!scores.length) return legal[0];
    var top = -Infinity, j;
    for (j = 0; j < scores.length; j++) if (scores[j].score > top) top = scores[j].score;
    var margin = top > 80000 ? 0 : cfg.margin;
    var pool = [];
    for (j = 0; j < scores.length; j++) if (scores[j].score >= top - margin) pool.push(scores[j].move);
    return pool[Math.floor(Math.random() * pool.length)] || legal[0];
  }

  window.CE = {
    FILES: FILES, NAMES: NAMES, PROMOS: PROMOS, BOTS: BOTS,
    enemy: enemy, pieceColor: pieceColor, inside: inside, cloneBoard: cloneBoard,
    isAttacked: isAttacked, findKing: findKing, inCheck: inCheck, genPseudo: genPseudo,
    applyMove: applyMove, leavesKingSafe: leavesKingSafe, legalMoves: legalMoves,
    nextState: nextState, evaluate: evaluate, chooseMove: chooseMove
  };
})();
