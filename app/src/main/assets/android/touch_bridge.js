/**
 * Native-grade mobile RTS touch bridge & live logger for Strike Tactics.
 *
 * Gesture scheme (direct STEngine integration):
 * - 1-finger drag: smooth 1:1 camera panning
 * - 2-finger touch: live selection rectangle from finger 1 to finger 2
 * - 1-finger tap:
 *     - In building placement mode: 1st tap previews ghost, double-tap constructs building
 *     - On friendly unit/building: selects it (opens build menu for workers/factories)
 *     - Otherwise with selection active: move / attack / gather / repair (right-click order)
 * - Left zoom slider (Compose): drag down = zoom in, drag up = zoom out
 * - Right cancel button (Compose): cancels placement or clears selection
 */
(function () {
  'use strict';

  function emitLog(level, msg) {
    try {
      if (window.AndroidBridge && typeof window.AndroidBridge.onLog === 'function') {
        window.AndroidBridge.onLog(String(level || 'INFO'), String(msg));
      }
    } catch (e) {}
  }

  window.__STLog = emitLog;

  // Always keep Show Tutorial false at page load so the main menu opens cleanly;
  // the original tutorial is offered once when the user first taps New Game.
  try {
    var rawSettings = localStorage.getItem('st_player_settings');
    var parsedSettings = rawSettings ? JSON.parse(rawSettings) : {};
    if (parsedSettings['Show Tutorial'] !== false) {
      parsedSettings['Show Tutorial'] = false;
      localStorage.setItem('st_player_settings', JSON.stringify(parsedSettings));
      emitLog('INFO', 'Set st_player_settings Show Tutorial = false for lobby boot');
    }
  } catch (e) {
    emitLog('WARN', 'localStorage init skipped: ' + (e && e.message ? e.message : e));
  }

  // Hook console.* and uncaught runtime errors for the in-app Logger dialog
  ['log', 'warn', 'error'].forEach(function (method) {
    var orig = console[method];
    console[method] = function () {
      try {
        var text = Array.prototype.slice.call(arguments).map(function (a) {
          if (a === null || a === undefined) return String(a);
          if (typeof a === 'object') {
            try { return a.message || JSON.stringify(a).slice(0, 220); } catch (e) { return String(a); }
          }
          return String(a);
        }).join(' ');
        var lvl = method === 'error' ? 'ERR' : (method === 'warn' ? 'WARN' : 'INFO');
        if (text && text.length > 0) emitLog(lvl, text.slice(0, 320));
      } catch (e) {}
      if (orig) return orig.apply(console, arguments);
    };
  });

  window.addEventListener('error', function (e) {
    emitLog('ERR', (e.message || 'JS Error') + ' @ ' + (e.filename || '?') + ':' + (e.lineno || 0));
  });

  window.addEventListener('unhandledrejection', function (e) {
    var reason = e.reason ? (e.reason.message || String(e.reason)) : 'Promise rejected';
    emitLog('ERR', 'Unhandled: ' + reason);
  });

  var selectBoxEl = null;
  function ensureSelectBox() {
    if (!selectBoxEl) {
      selectBoxEl = document.createElement('div');
      selectBoxEl.className = 'st-select-box';
      document.body.appendChild(selectBoxEl);
    }
    return selectBoxEl;
  }

  // UI Scale management (default 0.64 on mobile landscape, configurable 40%-115% in Options)
  var UI_SCALE_KEY = 'st_android_ui_scale';
  var DEFAULT_UI_SCALE = 0.64;

  function loadUiScale() {
    try {
      var saved = parseFloat(localStorage.getItem(UI_SCALE_KEY));
      if (isFinite(saved) && saved >= 0.4 && saved <= 1.15) return saved;
    } catch (e) {}
    return DEFAULT_UI_SCALE;
  }

  function applyUiScale(scale, persist) {
    var clamped = Math.max(0.4, Math.min(1.15, Number(scale) || DEFAULT_UI_SCALE));
    document.documentElement.style.setProperty('--st-ui-scale', clamped.toFixed(2));
    var valEl = document.getElementById('st-ui-scale-val');
    if (valEl) valEl.textContent = Math.round(clamped * 100) + '%';
    var sliderEl = document.getElementById('st-ui-scale-slider');
    if (sliderEl && Math.abs(parseFloat(sliderEl.value) - clamped * 100) > 1) {
      sliderEl.value = String(Math.round(clamped * 100));
    }
    if (persist) {
      try { localStorage.setItem(UI_SCALE_KEY, clamped.toFixed(2)); } catch (e) {}
    }
    try {
      if (window.STEngine && typeof window.STEngine.refreshMinimap === 'function') {
        window.STEngine.refreshMinimap();
      }
    } catch (e) {}
    try {
      if (window.AndroidBridge && typeof window.AndroidBridge.onUiScaleChanged === 'function') {
        window.AndroidBridge.onUiScaleChanged(clamped);
      }
    } catch (e) {}
    return clamped;
  }

  var currentUiScale = applyUiScale(loadUiScale(), false);

  function injectUiScaleOption() {
    var list = document.getElementById('game_options_list');
    if (!list || document.getElementById('st-ui-scale-row')) return;
    var li = document.createElement('li');
    li.id = 'st-ui-scale-row';
    li.innerHTML =
      '<div class="st-ui-scale-header">' +
      '<span class="slider_label">UI Scale:</span>' +
      '<strong id="st-ui-scale-val">' + Math.round(currentUiScale * 100) + '%</strong>' +
      '</div>' +
      '<input type="range" id="st-ui-scale-slider" min="40" max="115" step="2" value="' + Math.round(currentUiScale * 100) + '" />';
    list.insertBefore(li, list.firstChild);

    var slider = document.getElementById('st-ui-scale-slider');
    slider.addEventListener('input', function () {
      currentUiScale = applyUiScale(parseFloat(slider.value) / 100, true);
    });
    slider.addEventListener('change', function () {
      currentUiScale = applyUiScale(parseFloat(slider.value) / 100, true);
      emitLog('INFO', 'UI Scale set to ' + Math.round(currentUiScale * 100) + '%');
    });
    ['touchstart', 'touchmove', 'touchend'].forEach(function (evName) {
      slider.addEventListener(evName, function (ev) {
        ev.stopPropagation();
      }, { passive: true });
    });
  }

  function bindSettingsUiScale() {
    if (window.__stUiScaleBound) return;
    window.__stUiScaleBound = true;
    document.addEventListener('click', function (e) {
      var target = e.target;
      if (!target || typeof target.closest !== 'function') return;
      if (target.closest('#options_button') || target.closest('#ham_menu')) {
        setTimeout(injectUiScaleOption, 60);
        setTimeout(injectUiScaleOption, 220);
      } else if (target.closest('#menu_reset_button')) {
        setTimeout(function () {
          currentUiScale = applyUiScale(DEFAULT_UI_SCALE, true);
          emitLog('INFO', 'UI Scale reset to default ' + Math.round(DEFAULT_UI_SCALE * 100) + '%');
        }, 80);
      }
    }, true);
  }

  function showRipple(x, y, cls) {
    var el = document.createElement('div');
    el.className = cls;
    el.style.left = x + 'px';
    el.style.top = y + 'px';
    document.body.appendChild(el);
    setTimeout(function () {
      if (el.parentNode) el.parentNode.removeChild(el);
    }, 390);
  }

  function engine() {
    return window.STEngine && window.STEngine.isReady() ? window.STEngine : null;
  }

  // Gesture tracking state
  var mode = 'idle'; // 'idle' | 'pan_or_tap' | 'panning' | 'box_select'
  var startX = 0, startY = 0;
  var lastX = 0, lastY = 0;
  var totalMoved = 0;
  var boxX1 = 0, boxY1 = 0, boxX2 = 0, boxY2 = 0;
  var lastPlaceTapTime = 0;
  var lastPlaceTapX = 0, lastPlaceTapY = 0;
  var muted = false;

  function updateBoxVisual(x1, y1, x2, y2) {
    var el = ensureSelectBox();
    var left = Math.min(x1, x2);
    var top = Math.min(y1, y2);
    var w = Math.abs(x2 - x1);
    var h = Math.abs(y2 - y1);
    el.style.display = 'block';
    el.style.left = left + 'px';
    el.style.top = top + 'px';
    el.style.width = w + 'px';
    el.style.height = h + 'px';
  }

  function hideBoxVisual() {
    if (selectBoxEl) selectBoxEl.style.display = 'none';
  }

  function bindGameTouch() {
    var gameEl = document.getElementById('game');
    if (!gameEl || gameEl.__stTouchV2) return;
    gameEl.__stTouchV2 = true;
    emitLog('INFO', 'Touch bridge v2 bound to #game');

    gameEl.addEventListener('contextmenu', function (e) {
      e.preventDefault();
    }, false);

    gameEl.addEventListener('touchstart', function (e) {
      var eng = engine();
      if (!eng || !eng.isInGame()) return; // Let lobby / editor handle natively
      eng.disableEdgeScroll();

      if (e.touches.length >= 2) {
        mode = 'box_select';
        boxX1 = e.touches[0].clientX;
        boxY1 = e.touches[0].clientY;
        boxX2 = e.touches[1].clientX;
        boxY2 = e.touches[1].clientY;
        updateBoxVisual(boxX1, boxY1, boxX2, boxY2);
        e.preventDefault();
        e.stopPropagation();
        return;
      }

      if (e.touches.length === 1) {
        var t = e.touches[0];
        mode = 'pan_or_tap';
        startX = lastX = t.clientX;
        startY = lastY = t.clientY;
        totalMoved = 0;

        // Immediately show ghost preview while touching in placement mode
        if (eng.isPlacing()) {
          eng.previewPlaceAt(t.clientX, t.clientY);
        }

        e.preventDefault();
        e.stopPropagation();
      }
    }, { passive: false, capture: true });

    gameEl.addEventListener('touchmove', function (e) {
      var eng = engine();
      if (!eng || !eng.isInGame()) return;

      if (mode === 'box_select' && e.touches.length >= 2) {
        boxX1 = e.touches[0].clientX;
        boxY1 = e.touches[0].clientY;
        boxX2 = e.touches[1].clientX;
        boxY2 = e.touches[1].clientY;
        updateBoxVisual(boxX1, boxY1, boxX2, boxY2);
        e.preventDefault();
        e.stopPropagation();
        return;
      }

      if (e.touches.length === 1 && (mode === 'pan_or_tap' || mode === 'panning')) {
        var t = e.touches[0];
        var dx = t.clientX - lastX;
        var dy = t.clientY - lastY;
        lastX = t.clientX;
        lastY = t.clientY;
        totalMoved += Math.hypot(dx, dy);

        if (eng.isPlacing()) {
          // Glide the building ghost smoothly under the finger
          eng.previewPlaceAt(t.clientX, t.clientY);
          e.preventDefault();
          e.stopPropagation();
          return;
        }

        if (totalMoved > 8) {
          mode = 'panning';
          eng.panBy(dx, dy);
        }

        e.preventDefault();
        e.stopPropagation();
      }
    }, { passive: false, capture: true });

    function onTouchEnd(e) {
      var eng = engine();
      if (!eng || !eng.isInGame()) {
        hideBoxVisual();
        mode = 'idle';
        return;
      }

      if (mode === 'box_select') {
        if (e.touches.length < 2) {
          hideBoxVisual();
          var bw = Math.abs(boxX2 - boxX1);
          var bh = Math.abs(boxY2 - boxY1);
          if (bw > 10 || bh > 10) {
            var count = eng.selectInScreenRect(boxX1, boxY1, boxX2, boxY2);
            showRipple((boxX1 + boxX2) / 2, (boxY1 + boxY2) / 2, count > 0 ? 'st-select-ripple' : 'st-order-ripple');
          }
          mode = 'idle';
        }
        e.preventDefault();
        e.stopPropagation();
        return;
      }

      if (mode === 'pan_or_tap' && totalMoved <= 18) {
        if (eng.isPlacing()) {
          var now = Date.now();
          var dist = Math.hypot(startX - lastPlaceTapX, startY - lastPlaceTapY);
          if (now - lastPlaceTapTime < 600 && dist < 90) {
            // Double-tap confirms building placement!
            lastPlaceTapTime = 0;
            var status = eng.confirmPlaceAt(startX, startY);
            if (status === 'placed') {
              showRipple(startX, startY, 'st-place-ripple');
              emitLog('INPUT', 'Build placed @ ' + Math.round(startX) + ',' + Math.round(startY));
            } else {
              showRipple(startX, startY, 'st-blocked-ripple');
              emitLog('WARN', 'Build blocked (' + status + ') @ ' + Math.round(startX) + ',' + Math.round(startY));
            }
          } else {
            // First tap moves ghost preview so user sees exact spot & red/white validity
            lastPlaceTapTime = now;
            lastPlaceTapX = startX;
            lastPlaceTapY = startY;
            showRipple(startX, startY, 'st-select-ripple');
            emitLog('INPUT', 'Build preview @ ' + Math.round(startX) + ',' + Math.round(startY));
            eng.previewPlaceAt(startX, startY);
          }
        } else {
          var result = eng.handleSingleTap(startX, startY);
          if (result && result.indexOf('select:') === 0) {
            showRipple(startX, startY, 'st-select-ripple');
          } else if (result === 'order') {
            showRipple(startX, startY, 'st-order-ripple');
          }
        }
      }

      if (e.touches.length === 0) {
        mode = 'idle';
      }
      e.preventDefault();
      e.stopPropagation();
    }

    gameEl.addEventListener('touchend', onTouchEnd, { passive: false, capture: true });
    gameEl.addEventListener('touchcancel', onTouchEnd, { passive: false, capture: true });
  }

  function observeState() {
    var lastState = '';
    var lastSel = false;
    var lastPlace = false;
    var lastCount = -1;

    setInterval(function () {
      bindGameTouch();
      injectUiScaleOption();
      var eng = engine();
      var res = document.getElementById('resources');
      var load = document.getElementById('load_screen');
      var loadVisible = load && window.getComputedStyle(load).display !== 'none';
      var inGame = (eng && eng.isInGame()) || (res && window.getComputedStyle(res).display !== 'none');
      var state = inGame ? 'playing' : (loadVisible ? 'loading' : 'lobby');

      if (state !== lastState) {
        lastState = state;
        emitLog('INFO', 'State -> ' + state);
        if (state === 'playing') {
          applyUiScale(currentUiScale, false);
          if (eng && typeof eng.refreshMinimap === 'function') {
            setTimeout(function () { eng.refreshMinimap(); }, 250);
            setTimeout(function () { eng.refreshMinimap(); }, 900);
          }
        }
        try {
          if (window.AndroidBridge && typeof window.AndroidBridge.onGameStateChanged === 'function') {
            window.AndroidBridge.onGameStateChanged(state);
          }
        } catch (e) {}
      }

      if (eng && inGame) {
        var sel = eng.hasSelection();
        var plc = eng.isPlacing();
        var cnt = eng.getSelectionCount();
        // When entering building placement mode from the build menu, show ghost immediately at screen center
        if (plc && !lastPlace) {
          lastPlaceTapTime = 0;
          eng.previewPlaceCenter();
          emitLog('INFO', 'Entered build placement mode (ghost shown at center)');
        }
        if (sel !== lastSel || plc !== lastPlace || cnt !== lastCount) {
          lastSel = sel;
          lastPlace = plc;
          lastCount = cnt;
          try {
            if (window.AndroidBridge && typeof window.AndroidBridge.onHudStateChanged === 'function') {
              window.AndroidBridge.onHudStateChanged(sel, plc, cnt);
            }
          } catch (e) {}
        }
      }
    }, 180);
  }

  window.STTouch = {
    setZoomNormalized: function (value) {
      // value in [0..1]: 0 = TOP (zoomed OUT, n=2.35), 1 = BOTTOM (zoomed IN, n=0.60)
      var eng = engine();
      if (!eng) return;
      var v = Math.max(0, Math.min(1, Number(value)));
      var targetN = 2.35 - v * (2.35 - 0.60);
      eng.setZoom(targetN);
    },
    setUiScale: function (scale) {
      currentUiScale = applyUiScale(scale, true);
      return currentUiScale;
    },
    cancelOrDeselect: function () {
      var eng = engine();
      if (eng) {
        eng.cancelOrDeselect();
      } else {
        var evt = new KeyboardEvent('keydown', { key: 'Escape', keyCode: 27, which: 27, bubbles: true });
        window.dispatchEvent(evt);
      }
    },
    pressEsc: function () {
      if (engine() && engine().isPlacing()) {
        engine().cancelOrDeselect();
        return;
      }
      var evt = new KeyboardEvent('keydown', { key: 'Escape', keyCode: 27, which: 27, bubbles: true });
      try {
        Object.defineProperty(evt, 'keyCode', { get: function () { return 27; } });
        Object.defineProperty(evt, 'which', { get: function () { return 27; } });
      } catch (e) {}
      window.dispatchEvent(evt);
      document.dispatchEvent(evt);
    },
    toggleMute: function () {
      var muteBtn = document.getElementById('mute');
      if (muteBtn) muteBtn.click();
      muted = !muted;
      emitLog('INFO', 'Audio muted = ' + muted);
      return muted;
    },
    releaseAll: function () {
      hideBoxVisual();
      mode = 'idle';
    }
  };

  var TUTORIAL_PROMPT_KEY = 'st_android_tutorial_prompted';
  var bypassNewGamePrompt = false;

  function showTutorialPrompt(triggerBtn) {
    if (document.getElementById('st-tutorial-prompt')) return;

    var overlay = document.createElement('div');
    overlay.id = 'st-tutorial-prompt';
    overlay.innerHTML =
      '<div class="st-tut-card">' +
      '<div class="st-tut-title">PLAY TUTORIAL?</div>' +
      '<div class="st-tut-body">This is your first game. Would you like to launch the built-in Strike Tactics tutorial first to learn building, harvesting, and unit production?</div>' +
      '<div class="st-tut-actions">' +
      '<button type="button" id="st-tut-skip" class="st-tut-btn st-tut-btn-secondary">NEW GAME</button>' +
      '<button type="button" id="st-tut-start" class="st-tut-btn st-tut-btn-primary">START TUTORIAL</button>' +
      '</div>' +
      '</div>';
    document.body.appendChild(overlay);

    function markPrompted() {
      try { localStorage.setItem(TUTORIAL_PROMPT_KEY, '1'); } catch (e) {}
    }

    function closePrompt() {
      if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
    }

    document.getElementById('st-tut-start').addEventListener('click', function () {
      markPrompted();
      closePrompt();
      if (window.STEngine && typeof window.STEngine.startTutorial === 'function') {
        var ok = window.STEngine.startTutorial();
        emitLog(ok ? 'INFO' : 'ERR', 'Tutorial prompt -> startTutorial() = ' + ok);
      } else {
        emitLog('ERR', 'Tutorial prompt: STEngine.startTutorial unavailable');
      }
    });

    document.getElementById('st-tut-skip').addEventListener('click', function () {
      markPrompted();
      closePrompt();
      emitLog('INFO', 'Tutorial prompt -> skipped to New Game');
      bypassNewGamePrompt = true;
      try {
        if (triggerBtn && typeof triggerBtn.click === 'function') {
          triggerBtn.click();
        }
      } finally {
        bypassNewGamePrompt = false;
      }
    });
  }

  function bindNewGameTutorialPrompt() {
    if (window.__stNewGameHooked) return;
    window.__stNewGameHooked = true;
    document.addEventListener('click', function (e) {
      if (bypassNewGamePrompt) return;
      var target = e.target;
      if (!target || typeof target.closest !== 'function') return;
      var btn = target.closest('#new_game');
      if (!btn) return;
      var prompted = false;
      try { prompted = !!localStorage.getItem(TUTORIAL_PROMPT_KEY); } catch (err) {}
      if (prompted) return;
      e.preventDefault();
      e.stopPropagation();
      if (typeof e.stopImmediatePropagation === 'function') e.stopImmediatePropagation();
      emitLog('INFO', 'First New Game tap -> showing tutorial prompt');
      showTutorialPrompt(btn);
    }, true);
  }

  emitLog('INFO', 'Strike Tactics Android bridge initialized (UI scale ' + Math.round(currentUiScale * 100) + '%)');
  bindNewGameTutorialPrompt();
  bindSettingsUiScale();
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () {
      applyUiScale(currentUiScale, false);
      bindGameTouch();
      observeState();
    });
  } else {
    applyUiScale(currentUiScale, false);
    bindGameTouch();
    observeState();
  }
})();
