/*
 * Neon Loop
 * Based on "Lazer Car" by Mateusz Misztoft for js13kGames 2017 (MIT License).
 * Rebuilt for PewPlay: resolution-independent rendering, full-screen responsive
 * layout, crisp high-DPI drawing, pointer/touch controls and pause support.
 */
(function () {
  'use strict';

  // ---------------------------------------------------------------------------
  // Constants
  // ---------------------------------------------------------------------------

  var STORAGE_KEY = 'neon-loop:best';

  // The shorter side of the screen always maps to WORLD logical units, so the
  // gameplay (ring radius, obstacle speed, sizes) is identical on every device.
  var WORLD = 720;
  var CAR_SCALE = 9; // car sprite is 20 x 12 units
  var PLAYER_DISTANCE = (WORLD - CAR_SCALE * 20) / 2; // ring radius used for collisions
  var CAR_OFFSET_Y = WORLD / 2 - CAR_SCALE * 12 - 20;
  var OBSTACLE_SPEED = 200; // logical units per second
  var OBSTACLE_GROWTH = 4; // scale units per second
  var OBSTACLE_MAX_SCALE = 35;
  var HIT_ANGLE = 20; // degrees on each side of the car
  var START_SPEED = 50; // degrees per second
  var SPEED_STEP = 5; // added on every direction change
  var RESTART_DELAY = 0.7; // seconds before a game over can be dismissed

  var PINK = '#f061a3';
  var LABEL_BG = 'rgba(240, 97, 163, .9)';

  // ---------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------

  function random(min, max) {
    return Math.floor(Math.random() * (max - min + 1)) + min;
  }

  function drawLine(c, points) {
    for (var p = 0; p < points.length; p++) {
      c.lineTo(points[p][0], points[p][1]);
    }
  }

  function colorStop(gradient, stops) {
    for (var s = 0; s < stops.length; s++) {
      gradient.addColorStop(stops[s][0], stops[s][1]);
    }
  }

  function clamp(v, min, max) {
    return Math.max(min, Math.min(max, v));
  }

  function loadBest() {
    try {
      return parseInt(localStorage.getItem(STORAGE_KEY), 10) || 0;
    } catch (e) {
      return 0;
    }
  }

  function saveBest(value) {
    try {
      localStorage.setItem(STORAGE_KEY, String(value));
    } catch (e) {
      /* storage unavailable: ignore */
    }
  }

  // ---------------------------------------------------------------------------
  // Canvas & view
  // ---------------------------------------------------------------------------

  var canvas = document.getElementById('game');
  var ctx = canvas.getContext('2d');
  var safeEl = document.getElementById('safe-area');
  var bgCanvas = document.createElement('canvas');
  var bgCtx = bgCanvas.getContext('2d');

  var view = {
    cssW: 1, cssH: 1, // CSS pixels
    dpr: 1,
    k: 1, // CSS pixels per logical unit
    w: WORLD, h: WORLD, // logical size
    cx: WORLD / 2, cy: WORLD / 2,
    maxSize: WORLD,
    u: 1, // scale for HUD text (CSS pixels)
    safe: { t: 0, r: 0, b: 0, l: 0 }
  };

  var stars = [];
  var circles = [];

  function readSafeArea() {
    var cs = getComputedStyle(safeEl);
    view.safe.t = parseFloat(cs.paddingTop) || 0;
    view.safe.r = parseFloat(cs.paddingRight) || 0;
    view.safe.b = parseFloat(cs.paddingBottom) || 0;
    view.safe.l = parseFloat(cs.paddingLeft) || 0;
  }

  function resize() {
    var w = Math.max(1, canvas.clientWidth || window.innerWidth);
    var h = Math.max(1, canvas.clientHeight || window.innerHeight);
    var dpr = clamp(window.devicePixelRatio || 1, 1, 3);

    view.cssW = w;
    view.cssH = h;
    view.dpr = dpr;
    view.k = Math.min(w, h) / WORLD;
    view.w = w / view.k;
    view.h = h / view.k;
    view.cx = view.w / 2;
    view.cy = view.h / 2;
    view.maxSize = Math.max(view.w, view.h);
    view.u = clamp(Math.min(w, h) / WORLD, 0.8, 1.6);
    readSafeArea();

    canvas.width = bgCanvas.width = Math.round(w * dpr);
    canvas.height = bgCanvas.height = Math.round(h * dpr);

    setupBackground();
    renderBackground();
    draw();
  }

  function worldTransform(c) {
    var s = view.dpr * view.k;
    c.setTransform(s, 0, 0, s, 0, 0);
  }

  function uiTransform(c) {
    c.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
  }

  // ---------------------------------------------------------------------------
  // Background (static: pre-rendered once per resize)
  // ---------------------------------------------------------------------------

  function setupBackground() {
    var gridGapWidth = 3;
    var gridGap = Math.floor(view.maxSize / gridGapWidth);

    circles = [];
    for (var c = 0; c < gridGap + 1; c++) {
      if (gridGapWidth * (c * c) * 2 < view.maxSize + 100) {
        circles.push(gridGapWidth * c * c);
      }
    }

    stars = [];
    for (var s = 0; s < view.maxSize / 10; s++) {
      stars.push({
        x: random(0, Math.round(view.w)),
        y: random(0, Math.round(view.h)),
        r: random(1, 3),
        o: random(1, 10) / 10
      });
    }
  }

  function renderBackground() {
    var c = bgCtx;
    var cx = view.cx;
    var cy = view.cy;
    var maxSize = view.maxSize;

    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, bgCanvas.width, bgCanvas.height);
    worldTransform(c);

    // sky / floor with the neon horizon
    var gradient = c.createLinearGradient(0, 0, 0, view.h);
    colorStop(gradient, [
      [0, '#441541'],
      [0.48, '#441541'],
      [0.499, '#f742a3'],
      [0.5, '#fa71b9'],
      [0.501, '#f742a3'],
      [0.52, '#271126'],
      [1, '#271126']
    ]);
    c.fillStyle = gradient;
    c.fillRect(0, 0, view.w, view.h);

    // stars
    for (var s = 0; s < stars.length; s++) {
      c.beginPath();
      c.arc(stars[s].x, stars[s].y, stars[s].r / 2, 0, 2 * Math.PI);
      c.fillStyle = 'rgba(255, 255, 255, ' + stars[s].o + ')';
      c.fill();
    }

    // central glow
    var radial = c.createRadialGradient(cx, cy, 1, cx, cy, maxSize / 2);
    colorStop(radial, [
      [0, 'rgba(255, 255, 255, 1)'],
      [0.01, 'rgba(255, 255, 255, .7)'],
      [0.07, 'rgba(247, 66, 163, .5)'],
      [0.2, 'rgba(247, 66, 163, .3)'],
      [0.5, 'rgba(247, 66, 163, .1)'],
      [1, 'rgba(247, 66, 163, 0)']
    ]);
    c.beginPath();
    c.arc(cx, cy, maxSize / 2, 0, 2 * Math.PI);
    c.fillStyle = radial;
    c.fill();

    // tunnel rings
    for (var i = 0; i < circles.length; i++) {
      var alpha = i / circles.length;
      c.beginPath();
      c.arc(cx, cy, circles[i], 0, 2 * Math.PI);
      c.lineWidth = 2;
      c.strokeStyle = 'rgba(195, 135, 255, ' + alpha + ')';
      c.stroke();
      c.beginPath();
      c.arc(cx, cy, circles[i], 0, 2 * Math.PI);
      c.lineWidth = 4;
      c.strokeStyle = 'rgba(78, 176, 237, ' + alpha / 5 + ')';
      c.stroke();
    }

    // tunnel spokes
    var lineGradient = c.createRadialGradient(cx, cy, 1, cx, cy, maxSize);
    colorStop(lineGradient, [
      [0, 'rgba(50, 106, 222, 0)'],
      [0.2, 'rgba(195, 135, 255, 1)'],
      [1, '#c387ff']
    ]);
    c.lineWidth = 2;
    c.strokeStyle = lineGradient;
    for (var l = 0; l < 12; l++) {
      var a = (30 * l * Math.PI) / 180;
      c.beginPath();
      c.moveTo(cx, cy);
      c.lineTo(cx + Math.cos(a) * maxSize, cy + Math.sin(a) * maxSize);
      c.stroke();
    }
  }

  // ---------------------------------------------------------------------------
  // Sprites (vector, drawn in their own unit space)
  // ---------------------------------------------------------------------------

  function drawCarSprite(c) {
    c.beginPath();
    c.moveTo(5, 3);
    drawLine(c, [[8, 3], [8, 4], [4, 4], [5, 3]]);
    c.moveTo(12, 3);
    drawLine(c, [[15, 3], [16, 4], [12, 4], [12, 3]]);
    c.moveTo(4, 10);
    drawLine(c, [[16, 10], [15, 11], [5, 11], [4, 10]]);
    c.rect(0, 6, 1, 2);
    c.rect(5, 6, 10, 2);
    c.rect(19, 6, 1, 2);
    c.rect(1, 11, 3, 1);
    c.rect(16, 11, 3, 1);
    c.lineWidth = 2 / CAR_SCALE;
    c.strokeStyle = '#000';
    c.stroke();
    c.fillStyle = 'rgba(0, 0, 0, .7)';
    c.fill();

    c.beginPath();
    c.fillStyle = 'rgba(255, 255, 255, .7)';
    c.rect(4, 6, 1, 1);
    c.rect(15, 6, 1, 1);
    c.fill();

    // tail lights
    c.beginPath();
    c.fillStyle = 'rgba(255, 0, 0, .5)';
    c.moveTo(1, 6);
    drawLine(c, [[4, 6], [4, 7], [5, 7], [5, 8], [1, 8], [1, 6]]);
    c.moveTo(16, 6);
    drawLine(c, [[19, 6], [19, 8], [15, 8], [15, 7], [16, 7], [16, 6]]);
    c.fill();

    // body
    c.beginPath();
    c.fillStyle = 'rgba(78, 96, 170, .7)';
    c.moveTo(5, 0);
    drawLine(c, [
      [15, 0], [17, 3], [19, 4], [20, 5], [20, 6], [0, 6], [0, 5], [1, 4], [3, 3],
      [5, 0], [5, 1], [5, 3], [4, 4], [8, 4], [8, 3], [12, 3], [12, 4], [16, 4],
      [15, 3], [15, 1], [5, 1], [5, 0]
    ]);
    c.moveTo(0, 8);
    drawLine(c, [
      [20, 8], [20, 9], [19, 11], [15, 11], [16, 10], [4, 10], [5, 11], [1, 11],
      [0, 9], [0, 8]
    ]);
    c.fill();

    // outline
    c.beginPath();
    c.moveTo(5, 0);
    drawLine(c, [
      [15, 0], [17, 3], [19, 4], [20, 5], [20, 9], [19, 11], [1, 11], [0, 9],
      [0, 5], [1, 4], [3, 3], [5, 0]
    ]);
    c.moveTo(0, 5);
    c.lineTo(20, 5);
    c.moveTo(0, 9);
    c.lineTo(20, 9);
    c.rect(5, 1, 10, 2);
    c.rect(8, 3, 4, 1);
    c.rect(1, 6, 4, 2);
    c.rect(4, 6, 1, 1);
    c.rect(15, 6, 4, 2);
    c.rect(15, 6, 1, 1);
    c.lineWidth = 2 / 14;
    c.strokeStyle = '#4e60aa';
    c.stroke();
  }

  var ROCK_OUTLINE = [[8, 3], [8, 12], [5, 14], [2, 13], [0, 11], [1, 5], [3, 2], [5, 0]];

  function drawRockSprite(c, scale) {
    c.beginPath();
    c.moveTo(5, 0);
    drawLine(c, ROCK_OUTLINE);
    c.fillStyle = 'rgba(240, 97, 163, .5)';
    c.fill();

    var gradient = c.createLinearGradient(10, 0, 0, 10);
    colorStop(gradient, [
      [0, '#4e60aa'],
      [0.5, '#f061a3'],
      [1, '#f97862']
    ]);

    c.beginPath();
    c.moveTo(5, 0);
    drawLine(c, ROCK_OUTLINE);
    c.lineTo(5, 14);
    c.moveTo(3, 2);
    drawLine(c, [[5, 4], [8, 3]]);
    c.moveTo(3, 2);
    drawLine(c, [[3, 6], [5, 14]]);
    c.moveTo(1, 5);
    drawLine(c, [[3, 6], [2, 13]]);
    c.moveTo(5, 4);
    c.lineTo(8, 12);
    c.lineWidth = 2 / scale;
    c.strokeStyle = gradient;
    c.stroke();
  }

  // ---------------------------------------------------------------------------
  // Game state
  // ---------------------------------------------------------------------------

  var state = 'menu'; // 'menu' | 'play' | 'over'
  var paused = false;
  var clock = 0; // seconds of unpaused time
  var inputMode = window.matchMedia && window.matchMedia('(pointer: coarse)').matches ? 'touch' : 'key';

  var run = {
    points: 0,
    pointsAcc: 0,
    spawnIn: 1,
    speed: START_SPEED,
    rotate: 90,
    clockwise: true,
    back: [],
    front: [],
    time: 0,
    overAt: 0,
    flash: 0,
    newBest: false
  };
  var best = loadBest();

  function createObstacle() {
    var side = random(0, 1000) > 499 ? -1 : 1;
    var endX, endY;
    if (random(0, 999) > 499) {
      endX = view.w * side * 2;
      endY = random(0, Math.round(view.h));
    } else {
      endX = random(0, Math.round(view.w));
      endY = view.h * side * 2;
    }
    var dx = endX - view.cx;
    var dy = endY - view.cy;
    var d = Math.sqrt(dx * dx + dy * dy) || 1;
    return {
      x: 0, // offset from the screen centre
      y: 0,
      dirX: dx / d,
      dirY: dy / d,
      scale: 1,
      rotate: random(0, 3),
      dist: 0,
      alive: true
    };
  }

  function updateObstacle(o, dt) {
    if (o.scale < OBSTACLE_MAX_SCALE) o.scale += dt * OBSTACLE_GROWTH;
    o.x += o.dirX * OBSTACLE_SPEED * dt;
    o.y += o.dirY * OBSTACLE_SPEED * dt;
    var c = obstacleCentre(o);
    o.cx = c[0];
    o.cy = c[1];
    o.dist = Math.sqrt(c[0] * c[0] + c[1] * c[1]);
    if (o.dist > view.maxSize + 600) o.alive = false;
  }

  // Visual centre of a rock (relative to the screen centre): the sprite is
  // 8 x 14 units, drawn rotated in 90 degree steps around a small offset.
  function obstacleCentre(o) {
    var upright = o.rotate === 0 || o.rotate === 2;
    var lx = 4 * o.scale;
    var ly = 7 * o.scale;
    var rx = [lx, -ly, -lx, ly][o.rotate];
    var ry = [ly, lx, -ly, -lx][o.rotate];
    return [o.x + (upright ? 12 : 6) + rx, o.y + (upright ? 6 : 12) + ry];
  }

  function drawObstacle(o) {
    var upright = o.rotate === 0 || o.rotate === 2;
    ctx.save();
    ctx.translate(view.cx + o.x + (upright ? 12 : 6), view.cy + o.y + (upright ? 6 : 12));
    ctx.scale(o.scale, o.scale);
    ctx.rotate((o.rotate * Math.PI) / 2);
    drawRockSprite(ctx, o.scale);
    ctx.restore();
  }

  function drawCar() {
    ctx.save();
    ctx.translate(view.cx, view.cy);
    ctx.rotate(((run.rotate - 90) * Math.PI) / 180);
    ctx.translate(-10 * CAR_SCALE, CAR_OFFSET_Y);
    ctx.scale(CAR_SCALE, CAR_SCALE);
    drawCarSprite(ctx);
    ctx.restore();
  }

  function collides(o) {
    var angle = (Math.atan2(o.cy, o.cx) * 180) / Math.PI;
    var diff = Math.abs(((run.rotate - angle) % 360 + 540) % 360 - 180);
    return diff < HIT_ANGLE;
  }

  function startRun() {
    state = 'play';
    paused = false;
    run.points = 0;
    run.pointsAcc = 0;
    run.spawnIn = 1;
    run.speed = START_SPEED;
    run.rotate = 90;
    run.clockwise = true;
    run.back = [];
    run.front = [];
    run.time = 0;
    run.flash = 0;
    run.newBest = false;
  }

  function changeDirection() {
    run.clockwise = !run.clockwise;
    run.speed += SPEED_STEP;
  }

  function gameOver() {
    state = 'over';
    run.overAt = clock;
    run.flash = 1;
    if (run.points > best) {
      best = run.points;
      run.newBest = true;
      saveBest(best);
    }
  }

  function press() {
    if (paused) {
      paused = false;
      return;
    }
    if (state === 'menu') {
      startRun();
    } else if (state === 'play') {
      changeDirection();
    } else if (state === 'over' && clock - run.overAt >= RESTART_DELAY) {
      startRun();
    }
  }

  function update(dt) {
    if (run.flash > 0) run.flash = Math.max(0, run.flash - dt * 2.5);
    if (state !== 'play' || paused) return;

    run.time += dt;
    run.pointsAcc += dt;
    while (run.pointsAcc >= 0.1) {
      run.points++;
      run.pointsAcc -= 0.1;
    }

    run.spawnIn -= dt;
    if (run.spawnIn <= 0) {
      run.back.push(createObstacle());
      run.spawnIn = random(1000, 3000) / 1000;
    }

    // Rocks behind the car: once they reach the car's ring they either hit it
    // or pass in front of it.
    for (var i = run.back.length - 1; i >= 0; i--) {
      var o = run.back[i];
      updateObstacle(o, dt);
      if (o.dist >= PLAYER_DISTANCE) {
        run.back.splice(i, 1);
        run.front.push(o);
        if (collides(o)) {
          gameOver();
          return;
        }
      }
    }

    run.rotate += (run.clockwise ? 1 : -1) * run.speed * dt;
    run.rotate = ((run.rotate % 360) + 360) % 360;

    for (var j = run.front.length - 1; j >= 0; j--) {
      updateObstacle(run.front[j], dt);
      if (!run.front[j].alive) run.front.splice(j, 1);
    }
  }

  // ---------------------------------------------------------------------------
  // Drawing
  // ---------------------------------------------------------------------------

  function polygon(c, points) {
    c.moveTo(points[0][0], points[0][1]);
    drawLine(c, points.slice(1));
    c.closePath();
  }

  // Title "NEON" in the original chrome style (block letters, 5 units tall).
  var TITLE_X = -186;

  function drawTitle() {
    var c = ctx;
    var gradient = c.createLinearGradient(0, 0, 0, 5);
    colorStop(gradient, [
      [0, '#251031'],
      [0.2, '#7244cb'],
      [0.4, '#b0b4fb'],
      [0.5, '#fcfcfc'],
      [0.51, '#040404'],
      [0.7, '#720b81'],
      [1, '#c9c0db']
    ]);

    var N = [[0, 5], [0, 0], [1.5, 0], [2.5, 2.2], [2.5, 0], [4, 0], [4, 5], [2.5, 5], [1.5, 2.8], [1.5, 5]];
    var E = [
      [5, 0], [8, 0], [8, 1.5], [7, 1.5], [7, 2], [8, 2], [8, 3.5], [7, 3.5], [7, 4],
      [8, 4], [8, 5], [5, 5]
    ];
    var O = [[10, 0], [12, 0], [13, 1], [13, 4], [12, 5], [10, 5], [9, 4], [9, 1]];
    var OHole = [[10.5, 1.5], [10.5, 3.5], [11.5, 3.5], [11.5, 1.5]];
    var N2 = N.map(function (pt) { return [pt[0] + 14, pt[1]]; });

    c.save();
    c.translate(view.cx + TITLE_X, view.cy / 2);
    c.scale(16, 16);
    c.beginPath();
    polygon(c, N);
    polygon(c, E);
    polygon(c, O);
    polygon(c, OHole);
    polygon(c, N2);
    c.fillStyle = gradient;
    c.fill('evenodd');
    c.strokeStyle = '#000293';
    c.lineWidth = 0.15;
    c.stroke();
    c.restore();
  }

  // Subtitle "LOOP" in the original pink brush style (9 units tall).
  function drawSubtitle() {
    var c = ctx;
    var gradient = c.createLinearGradient(0, 0, 0, 5);
    colorStop(gradient, [
      [0, '#fb6cfa'],
      [1, '#f216f4']
    ]);
    c.save();
    c.translate(view.cx + TITLE_X + 150, view.cy / 2 + 64);
    c.scale(8, 8);
    c.fillStyle = gradient;

    function glyph(outer, hole, dx) {
      c.beginPath();
      polygon(c, outer.map(function (pt) { return [pt[0] + dx, pt[1]]; }));
      if (hole) polygon(c, hole.map(function (pt) { return [pt[0] + dx, pt[1]]; }));
      c.fill('evenodd');
    }

    var L = [[0, 1], [2, 0], [2, 7], [6, 6], [4, 9], [0, 8]];
    var O = [[1, 1], [3, 0], [5, 1], [6, 5], [5, 8], [2, 9], [0, 7], [0, 2]];
    var OHole = [[2, 3], [2, 7], [4, 6.5], [4, 3]];
    var P = [[0, 1], [2, 0], [6, 1], [7, 3], [6, 5], [2, 6], [2, 9], [0, 8]];
    var PHole = [[2, 2], [2, 4], [5, 3.4], [5, 2.3]];

    glyph(L, null, 0);
    glyph(O, OHole, 7);
    glyph(O, OHole, 14);
    glyph(P, PHole, 21);
    // speed streak, like the one on the original logo
    glyph([[9, 0], [10, 0], [30, 1], [10, 1]], null, 0);
    c.restore();
  }

  // Text with the original pink label box. (x, y) is the baseline anchor;
  // align: 'left' | 'center' | 'right'. Works in UI (CSS pixel) space.
  function label(text, x, y, size, align, bg, color) {
    ctx.font = size + 'px Arial, Helvetica, sans-serif';
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';
    var w = ctx.measureText(text).width;
    var pad = size * 0.2;
    var left = align === 'center' ? x - w / 2 : align === 'right' ? x - w : x;
    if (bg) {
      ctx.fillStyle = bg;
      ctx.fillRect(left - pad, y - size, w + pad * 2, size * 1.28);
    }
    ctx.fillStyle = color || '#fff';
    ctx.fillText(text, left, y);
  }

  function prompt(action) {
    var verb = inputMode === 'touch' ? 'TAP' : inputMode === 'mouse' ? 'CLICK' : 'PRESS SPACE';
    return verb + ' TO ' + action;
  }

  function drawHud() {
    var u = view.u;
    var s = view.safe;
    var size = Math.round(22 * u);
    var top = s.t + 18 * u + size;
    label('POINTS: ' + run.points, s.l + 20 * u, top, size, 'left', LABEL_BG);
    label('SPEED: ' + run.speed, view.cssW - s.r - 20 * u, top, size, 'right', LABEL_BG);
  }

  function drawMenuUi() {
    var u = view.u;
    var cssCx = view.cssW / 2;
    var cssCy = view.cssH / 2;
    label(prompt('START'), cssCx, cssCy + 10 * u, Math.round(28 * u), 'center', LABEL_BG);
    var small = Math.round(18 * u);
    label('REVERSE DIRECTION TO DODGE THE ROCKS', cssCx, cssCy + 70 * u, small, 'center', null, 'rgba(255, 255, 255, .85)');
    if (best > 0) {
      label('BEST: ' + best, cssCx, cssCy + 108 * u, small, 'center', null, PINK);
    }
  }

  function drawHint() {
    if (run.time > 4) return;
    var alpha = run.time < 3 ? 1 : 4 - run.time;
    var u = view.u;
    ctx.save();
    ctx.globalAlpha = alpha;
    label(
      (inputMode === 'touch' ? 'TAP' : inputMode === 'mouse' ? 'CLICK' : 'SPACE') + ' = REVERSE DIRECTION',
      view.cssW / 2,
      view.cssH - view.safe.b - 28 * u,
      Math.round(20 * u),
      'center',
      'rgba(39, 17, 38, .75)'
    );
    ctx.restore();
  }

  function drawGameOver() {
    var u = view.u;
    var cx = view.cssW / 2;
    var cy = view.cssH / 2;

    ctx.fillStyle = 'rgba(0, 0, 0, .75)';
    ctx.fillRect(0, 0, view.cssW, view.cssH);

    label('GAME OVER', cx, cy - 100 * u, Math.round(48 * u), 'center', null, PINK);
    label('BEST: ' + best, cx, cy - 20 * u, Math.round(32 * u), 'center');
    label('SCORE: ' + run.points, cx, cy + 30 * u, Math.round(32 * u), 'center');
    if (run.newBest) {
      label('NEW BEST!', cx, cy + 72 * u, Math.round(22 * u), 'center', null, '#fa71b9');
    }
    var ready = clamp((clock - run.overAt - RESTART_DELAY + 0.3) / 0.3, 0, 1);
    ctx.save();
    ctx.globalAlpha = ready;
    label(prompt('RESTART'), cx, cy + 140 * u, Math.round(28 * u), 'center', LABEL_BG);
    ctx.restore();
  }

  function drawPaused() {
    var u = view.u;
    var cx = view.cssW / 2;
    var cy = view.cssH / 2;
    ctx.fillStyle = 'rgba(0, 0, 0, .6)';
    ctx.fillRect(0, 0, view.cssW, view.cssH);
    label('PAUSED', cx, cy - 30 * u, Math.round(48 * u), 'center', null, PINK);
    label(prompt('RESUME'), cx, cy + 50 * u, Math.round(28 * u), 'center', LABEL_BG);
  }

  function draw() {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(bgCanvas, 0, 0);

    worldTransform(ctx);
    if (state === 'menu') {
      drawTitle();
      drawSubtitle();
    } else {
      for (var i = 0; i < run.back.length; i++) drawObstacle(run.back[i]);
      drawCar();
      for (var j = 0; j < run.front.length; j++) drawObstacle(run.front[j]);
    }

    uiTransform(ctx);
    if (run.flash > 0) {
      ctx.fillStyle = 'rgba(250, 113, 185, ' + run.flash * 0.6 + ')';
      ctx.fillRect(0, 0, view.cssW, view.cssH);
    }
    if (state === 'menu') {
      drawMenuUi();
    } else {
      drawHud();
      if (state === 'play') drawHint();
      if (state === 'over') drawGameOver();
    }
    if (paused) drawPaused();
  }

  // ---------------------------------------------------------------------------
  // Loop
  // ---------------------------------------------------------------------------

  var lastTime = performance.now();

  function loop(now) {
    var dt = Math.min(0.05, Math.max(0, (now - lastTime) / 1000));
    lastTime = now;
    if (!paused) clock += dt;
    update(dt);
    draw();
    requestAnimationFrame(loop);
  }

  // ---------------------------------------------------------------------------
  // Input
  // ---------------------------------------------------------------------------

  canvas.addEventListener('pointerdown', function (e) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    inputMode = e.pointerType === 'mouse' ? 'mouse' : 'touch';
    press();
  });

  document.addEventListener('keydown', function (e) {
    if (e.code === 'Space' || e.key === ' ' || e.code === 'Enter' || e.code === 'NumpadEnter') {
      e.preventDefault();
      if (e.repeat) return;
      inputMode = 'key';
      press();
    } else if (e.code === 'Escape' || e.code === 'KeyP') {
      if (state === 'play') {
        inputMode = 'key';
        paused = !paused;
      }
    }
  });

  canvas.addEventListener('contextmenu', function (e) {
    e.preventDefault();
  });

  document.addEventListener('visibilitychange', function () {
    if (document.hidden && state === 'play') paused = true;
    lastTime = performance.now();
  });

  window.addEventListener('blur', function () {
    if (state === 'play') paused = true;
  });

  window.addEventListener('resize', resize);
  window.addEventListener('orientationchange', resize);
  if (window.visualViewport) window.visualViewport.addEventListener('resize', resize);

  // Debug/testing hook (read-only snapshot of the current state).
  window.neonLoop = {
    get state() { return state; },
    get run() { return run; },
    get view() { return view; }
  };

  resize();
  requestAnimationFrame(function (t) {
    lastTime = t;
    loop(t);
  });
})();
