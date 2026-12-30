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
    var loc = (e.filename || '?') + ':' + (e.lineno || 0) + ':' + (e.colno || 0);
    var stk = '';
    try {
      if (e.error && e.error.stack) {
        stk = ' | ' + String(e.error.stack).split('\n').slice(1, 3).map(function (l) { return l.trim(); }).join(' <- ').slice(0, 140);
      }
    } catch (err) {}
    emitLog('ERR', (e.message || 'JS Error') + ' @ ' + loc + stk);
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
      var mmScale = (typeof window.__ST_getMinimapScale === 'function')
        ? window.__ST_getMinimapScale()
        : Math.max(0.38, Math.min(0.70, Math.max(0.42, Math.min(0.60, ((window.innerHeight || 380) * 0.255) / 180)) * Math.max(0.75, Math.min(1.25, clamped / 0.64))));
      document.documentElement.style.setProperty('--st-mm-scale', mmScale.toFixed(4));
    } catch (e) {}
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

  function syncMatchSetupLayout() {
    var parent = document.getElementById('game_room_browser_dialog_parent');
    if (!parent || !parent.classList.contains('not_lobby')) return;
    var left = document.getElementById('lobby_left');
    var right = document.getElementById('lobby_right');
    var currentRoom = document.getElementById('current_room');
    if (left && right && currentRoom && currentRoom.parentNode !== right) {
      right.insertBefore(currentRoom, right.firstChild);
    }
    var addAi = document.getElementById('add_ai');
    if (addAi && !addAi.textContent.trim()) {
      addAi.textContent = '+AI';
    }
    if (!currentRoom) return;

    var eng = engine();
    var room = (eng && typeof eng.getRoomState === 'function') ? eng.getRoomState() : null;
    if (!room || !room.index || room.index === 0) return;

    // Group +AI and Spectate side by side cleanly
    var actionsRow = document.getElementById('st-room-actions');
    if (!actionsRow && addAi && addAi.parentNode) {
      actionsRow = document.createElement('div');
      actionsRow.id = 'st-room-actions';
      actionsRow.className = 'st-room-actions';
      addAi.parentNode.insertBefore(actionsRow, addAi);
      actionsRow.appendChild(addAi);
    } else if (actionsRow && addAi && addAi.parentNode !== actionsRow) {
      actionsRow.insertBefore(addAi, actionsRow.firstChild);
    }

    var myPlayer = null;
    var observers = [];
    var usedSlots = {};
    room.players.forEach(function (p) {
      if (p.key === room.playerName) myPlayer = p;
      if (p.isObserver || p.team === 0) {
        observers.push(p);
      } else if (p.player > 0) {
        usedSlots[p.player] = true;
      }
    });
    var amObserver = !!(myPlayer && (myPlayer.isObserver || myPlayer.team === 0));

    var specBtn = document.getElementById('st-spectate-btn');
    if (actionsRow && !specBtn) {
      specBtn = document.createElement('button');
      specBtn.id = 'st-spectate-btn';
      specBtn.type = 'button';
      specBtn.className = 'gray st-spectate-btn';
      specBtn.textContent = 'Spectate';
      specBtn.addEventListener('click', function (ev) {
        ev.preventDefault();
        ev.stopPropagation();
        var e2 = engine();
        if (!e2 || typeof e2.getRoomState !== 'function' || typeof e2.emitRoomEvent !== 'function') return;
        var st = e2.getRoomState();
        if (!st) return;
        var me = null;
        for (var idx = 0; idx < st.players.length; idx++) {
          if (st.players[idx].key === st.playerName) { me = st.players[idx]; break; }
        }
        var obsNow = !!(me && (me.isObserver || me.team === 0));
        if (obsNow) {
          var u = {};
          st.players.forEach(function (p) {
            if (!p.isObserver && p.team !== 0 && p.player > 0) u[p.player] = true;
          });
          var firstFree = 1;
          while (firstFree <= st.maxPlayers && u[firstFree]) firstFree++;
          if (firstFree <= st.maxPlayers) {
            e2.emitRoomEvent('take_slot', firstFree);
            emitLog('INFO', 'Joined player slot #' + firstFree);
          }
        } else {
          e2.emitRoomEvent('change_team', st.playerName, 0);
          emitLog('INFO', 'Moved to Observers');
        }
      });
      actionsRow.appendChild(specBtn);
    }
    if (specBtn) {
      var _specTxt = amObserver ? 'Join Slot' : 'Spectate';
      specBtn.textContent = (window.STI18N && window.STI18N.t) ? window.STI18N.t(_specTxt) : _specTxt;
      specBtn.classList.toggle('active', amObserver);
    }

    // Build free slot list 1..maxPlayers and wire '+' buttons on Open rows
    var freeSlots = [];
    for (var sl = 1; sl <= room.maxPlayers; sl++) {
      if (!usedSlots[sl]) freeSlots.push(sl);
    }
    var table = currentRoom.querySelector('table.player_list');
    if (table) {
      var emptyRows = table.querySelectorAll('tr.empty_player');
      for (var ei = 0; ei < emptyRows.length; ei++) {
        var row = emptyRows[ei];
        var slotNum = freeSlots[ei] != null ? freeSlots[ei] : (ei + 1);
        row.setAttribute('data-slot', String(slotNum));
        var numEl = row.querySelector('.player_num');
        if (numEl) numEl.textContent = String(slotNum);
        var nameTd = row.querySelector('.player_name_td');
        if (nameTd) {
          var plusBtn = row.querySelector('.st-take-slot-btn');
          var targetTd = row.querySelector('td:last-child');
          if (amObserver) {
            if (!plusBtn && targetTd) {
              plusBtn = document.createElement('button');
              plusBtn.type = 'button';
              plusBtn.className = 'st-take-slot-btn';
              plusBtn.textContent = '+';
              plusBtn.title = 'Join slot';
              plusBtn.addEventListener('click', function (ev) {
                ev.preventDefault();
                ev.stopPropagation();
                var tr = this.closest('tr.empty_player');
                var sn = tr ? parseInt(tr.getAttribute('data-slot'), 10) : 0;
                var e2 = engine();
                if (e2 && sn > 0 && typeof e2.emitRoomEvent === 'function') {
                  e2.emitRoomEvent('take_slot', sn);
                  emitLog('INFO', 'Observer took slot #' + sn);
                }
              });
              targetTd.appendChild(plusBtn);
            }
          } else if (plusBtn && plusBtn.parentNode) {
            plusBtn.parentNode.removeChild(plusBtn);
          }
        }
      }
      var tbody = table.tBodies && table.tBodies[0] ? table.tBodies[0] : table;
      var allRows = Array.prototype.slice.call(tbody.children).filter(function (el) {
        return el.tagName === 'TR';
      });
      var sortedRows = allRows.slice().sort(function (a, b) {
        var sa = a.classList.contains('empty_player')
          ? parseInt(a.getAttribute('data-slot'), 10)
          : parseInt((a.querySelector('.player_num') || {}).textContent, 10);
        var sb = b.classList.contains('empty_player')
          ? parseInt(b.getAttribute('data-slot'), 10)
          : parseInt((b.querySelector('.player_num') || {}).textContent, 10);
        return (isNaN(sa) ? 999 : sa) - (isNaN(sb) ? 999 : sb);
      });
      var outOfOrder = false;
      for (var ri = 0; ri < allRows.length; ri++) {
        if (allRows[ri] !== sortedRows[ri]) { outOfOrder = true; break; }
      }
      if (outOfOrder) {
        for (var rj = 0; rj < sortedRows.length; rj++) {
          tbody.appendChild(sortedRows[rj]);
        }
      }
    }

    // Separate Observers section right below the active player table
    var obsBox = document.getElementById('st-observers-box');
    if (observers.length > 0) {
      if (!obsBox) {
        obsBox = document.createElement('div');
        obsBox.id = 'st-observers-box';
        obsBox.className = 'st-observers-box';
      }
      if (table && obsBox.previousSibling !== table) {
        if (table.nextSibling) {
          table.parentNode.insertBefore(obsBox, table.nextSibling);
        } else {
          table.parentNode.appendChild(obsBox);
        }
      }
      var sig = observers.map(function (o) { return o.key + ':' + o.playerName; }).join('|');
      if (obsBox.getAttribute('data-sig') !== sig) {
        obsBox.setAttribute('data-sig', sig);
        var chips = observers.map(function (o) {
          return '<span class="st-obs-chip">' + escapeHtml(o.playerName) + '</span>';
        }).join('');
        obsBox.innerHTML = '<span class="st-obs-label">Observers:</span><div class="st-obs-list">' + chips + '</div>';
      }
    } else if (obsBox && obsBox.parentNode) {
      obsBox.parentNode.removeChild(obsBox);
    }
  }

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
  var mode = 'idle'; // 'idle' | 'pan_or_tap' | 'panning' | 'box_select' | 'ed_pinch' | 'ed_paint'
  var systemGestureActive = false;
  var lastTouchActivity = 0;
  var startX = 0, startY = 0;
  var lastX = 0, lastY = 0;
  var totalMoved = 0;
  var boxX1 = 0, boxY1 = 0, boxX2 = 0, boxY2 = 0;
  var lastPlaceTapTime = 0;
  var lastPlaceTapX = 0, lastPlaceTapY = 0;
  var muted = false;

  // Mobile Map Editor state
  var editorInitialized = false;
  var editorDrawerOpen = false;
  var editorPanOnly = false;
  var edPinchDist = 0;

  function syncEditorUi(eng) {
    var inEd = !!(eng && typeof eng.isEditorMode === 'function' && eng.isEditorMode());
    document.body.classList.toggle('st-editor-mode', inEd);
    if (!inEd) {
      document.body.classList.remove('st-editor-drawer-open');
      return;
    }

    var acc = document.getElementById('accordion-resizer');
    if (acc && !editorInitialized) {
      editorInitialized = true;
      editorDrawerOpen = false;
      emitLog('INFO', 'Mobile Map Editor UI initialized');
    }
    document.body.classList.toggle('st-editor-drawer-open', editorDrawerOpen);

    var bar = document.getElementById('st-ed-bar');
    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'st-ed-bar';
      bar.className = 'st-ed-bar';
      var dlMode = !!window.__ST_ASSET_DOWNLOADER_MODE;
      bar.innerHTML =
        '<button type="button" id="st-ed-exit" class="st-ed-btn">' + (dlMode ? 'Reset' : 'Lobby') + '</button>' +
        (dlMode ? '<button type="button" id="st-ed-play" class="st-ed-btn st-ed-btn-primary">▶ Play</button>' : '') +
        '<button type="button" id="st-ed-tools" class="st-ed-btn st-ed-btn-primary">Tools</button>' +
        '<button type="button" id="st-ed-mode" class="st-ed-btn">Pan</button>' +
        '<button type="button" id="st-ed-brush-minus" class="st-ed-btn st-ed-brush-btn">-</button>' +
        '<button type="button" id="st-ed-brush-plus" class="st-ed-btn st-ed-brush-btn">+</button>' +
        '<button type="button" id="st-ed-cancel" class="st-ed-btn st-ed-btn-danger">Cancel</button>';
      document.body.appendChild(bar);

      ['touchstart', 'touchmove', 'touchend'].forEach(function (evName) {
        bar.addEventListener(evName, function (ev) { ev.stopPropagation(); }, { passive: true });
      });

      document.getElementById('st-ed-exit').addEventListener('click', function () {
        var e2 = engine();
        if (e2 && typeof e2.editorExitToLobby === 'function') e2.editorExitToLobby();
      });
      var playBtn = document.getElementById('st-ed-play');
      if (playBtn) {
        playBtn.addEventListener('click', function () {
          var e2 = engine();
          editorDrawerOpen = false;
          document.body.classList.remove('st-editor-drawer-open');
          if (e2 && typeof e2.editorTestMap === 'function') e2.editorTestMap();
        });
      }
      document.getElementById('st-ed-tools').addEventListener('click', function () {
        editorDrawerOpen = !editorDrawerOpen;
        document.body.classList.toggle('st-editor-drawer-open', editorDrawerOpen);
        this.classList.toggle('active', editorDrawerOpen);
      });
      document.getElementById('st-ed-mode').addEventListener('click', function () {
        editorPanOnly = !editorPanOnly;
        syncEditorUi(engine());
      });
      document.getElementById('st-ed-brush-minus').addEventListener('click', function () {
        var e2 = engine();
        if (e2 && typeof e2.editorAdjustBrush === 'function') e2.editorAdjustBrush(-0.2);
      });
      document.getElementById('st-ed-brush-plus').addEventListener('click', function () {
        var e2 = engine();
        if (e2 && typeof e2.editorAdjustBrush === 'function') e2.editorAdjustBrush(0.2);
      });
      document.getElementById('st-ed-cancel').addEventListener('click', function () {
        var e2 = engine();
        if (e2 && typeof e2.editorCancelTool === 'function') e2.editorCancelTool();
        editorPanOnly = false;
        syncEditorUi(e2);
      });

      // Auto-close the tools drawer after user taps a texture/unit/plant to place
      document.addEventListener('click', function (ev) {
        if (!document.body.classList.contains('st-editor-mode')) return;
        var tgt = ev.target;
        if (!tgt || typeof tgt.closest !== 'function') return;
        if (tgt.closest('#accordion-resizer .texture') || tgt.closest('#accordion-resizer .gameObjectTable tr')) {
          editorPanOnly = false;
          setTimeout(function () {
            editorDrawerOpen = false;
            document.body.classList.remove('st-editor-drawer-open');
            var tb = document.getElementById('st-ed-tools');
            if (tb) tb.classList.remove('active');
          }, 120);
        }
      }, true);
    }

    var tool = typeof eng.getEditorTool === 'function' ? eng.getEditorTool() : 'none';
    var hasTool = tool !== 'none';
    var modeBtn = document.getElementById('st-ed-mode');
    if (modeBtn) {
      var _mTxt = (!hasTool || editorPanOnly) ? 'Pan' : (tool === 'texture' ? 'Paint' : 'Place');
      modeBtn.textContent = (window.STI18N && window.STI18N.t) ? window.STI18N.t(_mTxt) : _mTxt;
      modeBtn.classList.toggle('active', hasTool && !editorPanOnly);
    }
    var cancelBtn = document.getElementById('st-ed-cancel');
    if (cancelBtn) cancelBtn.style.display = hasTool ? 'inline-flex' : 'none';
    var brushBtns = bar.querySelectorAll('.st-ed-brush-btn');
    for (var bi = 0; bi < brushBtns.length; bi++) {
      brushBtns[bi].style.display = tool === 'texture' ? 'inline-flex' : 'none';
    }
    var toolsBtn = document.getElementById('st-ed-tools');
    if (toolsBtn) toolsBtn.classList.toggle('active', editorDrawerOpen);
  }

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

  function safePreventDefault(e) {
    if (e && e.cancelable) e.preventDefault();
  }

  function abortGesture(clearSystemFlag) {
    hideBoxVisual();
    mode = 'idle';
    totalMoved = 0;
    lastTouchActivity = 0;
    edPinchDist = 0;
    if (clearSystemFlag) systemGestureActive = false;
  }

  function bindGameTouch() {
    var gameEl = document.getElementById('game');
    if (!gameEl || gameEl.__stTouchV2) return;
    gameEl.__stTouchV2 = true;
    emitLog('INFO', 'Touch bridge v2 bound to #game');

    gameEl.addEventListener('contextmenu', function (e) {
      safePreventDefault(e);
    }, false);

    gameEl.addEventListener('touchstart', function (e) {
      var eng = engine();
      if (!eng) return;
      var inEd = typeof eng.isEditorMode === 'function' && eng.isEditorMode();
      if (!eng.isInGame() && !inEd) return; // Let lobby handle natively
      eng.disableEdgeScroll();
      lastTouchActivity = Date.now();

      // 3+ fingers = OS gesture (e.g. Xiaomi 3-finger screenshot) -> abort selection cleanly
      if (e.touches.length >= 3) {
        systemGestureActive = true;
        abortGesture(false);
        return;
      }

      if (systemGestureActive) return;

      if (inEd) {
        if (e.touches.length === 2) {
          mode = 'ed_pinch';
          edPinchDist = Math.hypot(
            e.touches[0].clientX - e.touches[1].clientX,
            e.touches[0].clientY - e.touches[1].clientY
          );
          safePreventDefault(e);
          e.stopPropagation();
          return;
        }
        if (e.touches.length === 1) {
          var te = e.touches[0];
          startX = lastX = te.clientX;
          startY = lastY = te.clientY;
          totalMoved = 0;
          var tool = typeof eng.getEditorTool === 'function' ? eng.getEditorTool() : 'none';
          if (tool !== 'none' && !editorPanOnly) {
            mode = tool === 'texture' ? 'ed_paint' : 'pan_or_tap';
            eng.editorPreviewAt(te.clientX, te.clientY);
          } else {
            mode = 'pan_or_tap';
          }
          safePreventDefault(e);
          e.stopPropagation();
        }
        return;
      }

      if (e.touches.length === 2) {
        mode = 'box_select';
        boxX1 = e.touches[0].clientX;
        boxY1 = e.touches[0].clientY;
        boxX2 = e.touches[1].clientX;
        boxY2 = e.touches[1].clientY;
        updateBoxVisual(boxX1, boxY1, boxX2, boxY2);
        safePreventDefault(e);
        e.stopPropagation();
        return;
      }

      if (e.touches.length === 1) {
        hideBoxVisual();
        var t = e.touches[0];
        mode = 'pan_or_tap';
        startX = lastX = t.clientX;
        startY = lastY = t.clientY;
        totalMoved = 0;

        // Immediately show ghost preview while touching in placement mode
        if (eng.isPlacing()) {
          eng.previewPlaceAt(t.clientX, t.clientY);
        }

        safePreventDefault(e);
        e.stopPropagation();
      }
    }, { passive: false, capture: true });

    gameEl.addEventListener('touchmove', function (e) {
      var eng = engine();
      if (!eng) return;
      var inEd = typeof eng.isEditorMode === 'function' && eng.isEditorMode();
      if (!eng.isInGame() && !inEd) return;
      lastTouchActivity = Date.now();

      if (e.touches.length >= 3) {
        systemGestureActive = true;
        abortGesture(false);
        return;
      }

      if (systemGestureActive) return;

      if (inEd) {
        if (mode === 'ed_pinch' && e.touches.length === 2) {
          var newDist = Math.hypot(
            e.touches[0].clientX - e.touches[1].clientX,
            e.touches[0].clientY - e.touches[1].clientY
          );
          if (edPinchDist > 10 && newDist > 10 && typeof eng.setZoom === 'function') {
            var ratio = edPinchDist / newDist;
            eng.setZoom(eng.getZoom() * ratio);
          }
          edPinchDist = newDist;
          safePreventDefault(e);
          e.stopPropagation();
          return;
        }
        if (e.touches.length === 1) {
          var te = e.touches[0];
          var edx = te.clientX - lastX;
          var edy = te.clientY - lastY;
          lastX = te.clientX;
          lastY = te.clientY;
          totalMoved += Math.hypot(edx, edy);
          var edTool = typeof eng.getEditorTool === 'function' ? eng.getEditorTool() : 'none';
          if (mode === 'ed_paint' && edTool === 'texture') {
            eng.editorTapAt(te.clientX, te.clientY, true);
          } else if (edTool === 'gameObject' && !editorPanOnly) {
            eng.editorPreviewAt(te.clientX, te.clientY);
          } else if (totalMoved > 6) {
            mode = 'panning';
            eng.editorPanBy(edx, edy);
          }
          safePreventDefault(e);
          e.stopPropagation();
        }
        return;
      }

      if (mode === 'box_select' && e.touches.length === 2) {
        boxX1 = e.touches[0].clientX;
        boxY1 = e.touches[0].clientY;
        boxX2 = e.touches[1].clientX;
        boxY2 = e.touches[1].clientY;
        updateBoxVisual(boxX1, boxY1, boxX2, boxY2);
        safePreventDefault(e);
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
          safePreventDefault(e);
          e.stopPropagation();
          return;
        }

        if (totalMoved > 8) {
          mode = 'panning';
          eng.panBy(dx, dy);
        }

        safePreventDefault(e);
        e.stopPropagation();
      }
    }, { passive: false, capture: true });

    function onTouchCancel() {
      abortGesture(true);
    }

    function onTouchEnd(e) {
      var eng = engine();
      var inEd = !!(eng && typeof eng.isEditorMode === 'function' && eng.isEditorMode());
      if (!eng || (!eng.isInGame() && !inEd)) {
        abortGesture(true);
        return;
      }
      lastTouchActivity = Date.now();

      if (systemGestureActive) {
        hideBoxVisual();
        if (!e.touches || e.touches.length === 0) {
          abortGesture(true);
        }
        return;
      }

      if (inEd) {
        var edTool = typeof eng.getEditorTool === 'function' ? eng.getEditorTool() : 'none';
        if (mode === 'ed_paint' && edTool === 'texture') {
          eng.editorTapAt(startX, startY, false);
          showRipple(startX, startY, 'st-place-ripple');
        } else if (mode === 'pan_or_tap' && totalMoved <= 18 && edTool !== 'none' && !editorPanOnly) {
          eng.editorTapAt(startX, startY, false);
          showRipple(startX, startY, 'st-place-ripple');
        }
        if (e.touches.length === 0) abortGesture(true);
        safePreventDefault(e);
        e.stopPropagation();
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
        safePreventDefault(e);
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
          syncCancelBuildingButton(eng);
          if (result && result.indexOf('select:') === 0) {
            showRipple(startX, startY, 'st-select-ripple');
          } else if (result === 'order') {
            showRipple(startX, startY, 'st-order-ripple');
          }
        }
      }

      if (e.touches.length === 0) {
        abortGesture(true);
      }
      safePreventDefault(e);
      e.stopPropagation();
    }

    gameEl.addEventListener('touchend', onTouchEnd, { passive: false, capture: true });
    gameEl.addEventListener('touchcancel', onTouchCancel, { passive: true, capture: true });

    if (!window.__stGestureSafetyBound) {
      window.__stGestureSafetyBound = true;
      window.addEventListener('touchcancel', onTouchCancel, { passive: true, capture: true });
      window.addEventListener('blur', function () { abortGesture(true); });
      document.addEventListener('visibilitychange', function () { abortGesture(true); });
    }
  }

  // =========================================================================
  // 2-step mobile build/unit/upgrade menu:
  // 1st tap: highlight cell & show full PC tooltip info card above the menu
  // 2nd+ tap on the SAME highlighted cell: execute immediately (stays armed)
  // Switching cell / closing menu / changing unit type: clears highlight
  // =========================================================================
  var armedMenuCellKey = '';
  var armedMenuCellEl = null;
  var armedMenuUnitName = '';
  var buildTooltipEl = null;
  var suppressMenuClickUntil = 0;
  var lastGhostScrubMs = 0;

  function getTooltipHintText() {
    var lang = (window.STI18N && typeof window.STI18N.getLang === 'function')
      ? window.STI18N.getLang()
      : 'uk';
    if (lang === 'ru') return 'Нажмите ещё раз, чтобы выбрать';
    if (lang === 'en') return 'Tap again to build / research';
    return 'Натисніть ще раз, щоб вибрати';
  }

  function ensureBuildTooltip() {
    if (!buildTooltipEl) {
      buildTooltipEl = document.createElement('div');
      buildTooltipEl.id = 'st-build-tooltip';
      buildTooltipEl.className = 'st-build-tooltip';
      buildTooltipEl.style.display = 'none';
      ['touchstart', 'touchmove', 'touchend', 'mousedown', 'click'].forEach(function (evName) {
        buildTooltipEl.addEventListener(evName, function (ev) {
          ev.stopPropagation();
        }, false);
      });
      document.body.appendChild(buildTooltipEl);
    }
    return buildTooltipEl;
  }

  function positionBuildTooltip() {
    if (!buildTooltipEl || buildTooltipEl.style.display === 'none') return;
    var container = document.getElementById('command_window_container');
    var vw = window.innerWidth || 800;
    var vh = window.innerHeight || 400;
    if (container) {
      var rect = container.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        var right = Math.max(8, vw - rect.right);
        var bottom = Math.max(12, vh - rect.top + 8);
        buildTooltipEl.style.right = Math.round(right) + 'px';
        buildTooltipEl.style.bottom = Math.round(bottom) + 'px';
        buildTooltipEl.style.maxHeight = Math.max(110, Math.round(rect.top - 56)) + 'px';
        return;
      }
    }
    buildTooltipEl.style.right = '10px';
    buildTooltipEl.style.bottom = '74px';
    buildTooltipEl.style.maxHeight = Math.max(110, Math.round(vh - 130)) + 'px';
  }

  function clearMenuArm() {
    if (armedMenuCellEl && armedMenuCellEl.classList) {
      armedMenuCellEl.classList.remove('st-cell-armed');
    }
    var stray = document.querySelectorAll('#command_window_container .st-cell-armed');
    for (var i = 0; i < stray.length; i++) {
      stray[i].classList.remove('st-cell-armed');
    }
    armedMenuCellKey = '';
    armedMenuCellEl = null;
    armedMenuUnitName = '';
    if (buildTooltipEl) {
      buildTooltipEl.style.display = 'none';
      buildTooltipEl.innerHTML = '';
    }
  }

  window.__ST_clearMenuArm = clearMenuArm;

  function armMenuCell(cell, eng) {
    if (!cell || !eng) return;
    clearMenuArm();
    var menuEl = cell.closest ? cell.closest('.unit_menu') : null;
    var menuId = menuEl ? (menuEl.id || '') : '';
    var itemKey = cell.getAttribute('data-name') || cell.getAttribute('data-key') || '';
    if (!itemKey) return;
    var html = typeof eng.getBuildItemTooltipHtml === 'function'
      ? eng.getBuildItemTooltipHtml(itemKey)
      : '';
    cell.classList.add('st-cell-armed');
    armedMenuCellEl = cell;
    armedMenuCellKey = menuId + ':' + (cell.id || itemKey);
    var uk = typeof eng.getSelectedCommandUnitKey === 'function' ? eng.getSelectedCommandUnitKey() : '';
    armedMenuUnitName = uk ? uk.split(':')[0] : '';

    var tip = ensureBuildTooltip();
    if (html) {
      tip.innerHTML = html + '<div class="st-build-tooltip-hint">' + escapeHtml(getTooltipHintText()) + '</div>';
      tip.style.display = 'block';
      positionBuildTooltip();
    }
  }

  function bindBuildMenuTwoStep() {
    if (window.__stBuildTwoStepBound) return;
    window.__stBuildTwoStepBound = true;

    document.addEventListener('mousedown', function (e) {
      if (e.button === 2) return; // Keep right-click cancel intact if ever sent
      var eng = engine();
      if (!eng || !eng.isInGame()) return;
      var target = e.target;
      if (!target || typeof target.closest !== 'function') return;
      var cell = target.closest('#command_window_container .unit_menu .cell');
      if (!cell) return;
      var menuEl = cell.closest('.unit_menu');
      var menuId = menuEl ? (menuEl.id || '') : '';
      var itemKey = cell.getAttribute('data-name') || cell.getAttribute('data-key') || '';
      var key = menuId + ':' + (cell.id || itemKey);

      if (armedMenuCellKey === key && armedMenuCellEl === cell) {
        // Already highlighted & inspected -> execute normal game action immediately!
        // Keep armed so repeated taps build/train directly without re-prompting.
        emitLog('INPUT', 'Build menu execute: ' + itemKey);
        return;
      }

      // First tap on this item -> highlight & show PC info tooltip, do NOT execute yet
      e.preventDefault();
      e.stopPropagation();
      if (typeof e.stopImmediatePropagation === 'function') e.stopImmediatePropagation();
      suppressMenuClickUntil = Date.now() + 380;
      armMenuCell(cell, eng);
      emitLog('INPUT', 'Build menu preview: ' + itemKey);
    }, true);

    document.addEventListener('click', function (e) {
      if (Date.now() < suppressMenuClickUntil) {
        var target = e.target;
        if (target && typeof target.closest === 'function' && target.closest('#command_window_container .unit_menu .cell')) {
          e.preventDefault();
          e.stopPropagation();
          if (typeof e.stopImmediatePropagation === 'function') e.stopImmediatePropagation();
        }
      }
    }, true);
  }

  var lastMenuStyleCheckMs = 0;
  var lastInGameDomSyncMs = 0;
  var lastTelemetrySendMs = 0;

  function syncBuildMenuSafety(eng, inGame) {
    if (!inGame || !eng) {
      clearMenuArm();
      return;
    }
    var container = document.getElementById('command_window_container');
    var hasSel = eng.hasSelection();
    var placing = eng.isPlacing();
    var nowMs = Date.now();
    // Safety net against ghost build menu appearing when no unit/building is selected
    if (!hasSel && !placing) {
      var needDeepCheck = (nowMs - lastMenuStyleCheckMs) > 900;
      if (container) {
        if (container.style.visibility !== 'hidden' || (needDeepCheck && window.getComputedStyle(container).visibility !== 'hidden')) {
          container.style.visibility = 'hidden';
        }
      }
      if (needDeepCheck) {
        lastMenuStyleCheckMs = nowMs;
        var menus = document.querySelectorAll('#command_window_container .unit_menu');
        for (var mi = 0; mi < menus.length; mi++) {
          if (menus[mi].style.display !== 'none' || window.getComputedStyle(menus[mi]).display !== 'none') {
            menus[mi].style.display = 'none';
          }
        }
      }
      if (armedMenuCellKey) clearMenuArm();
      return;
    }
    if (armedMenuCellKey) {
      var menuHidden = !container || container.style.visibility === 'hidden' ||
        container.style.display === 'none' || window.getComputedStyle(container).visibility === 'hidden' ||
        window.getComputedStyle(container).display === 'none';
      var cellGone = !armedMenuCellEl || !armedMenuCellEl.isConnected;
      var parentMenu = armedMenuCellEl && armedMenuCellEl.closest ? armedMenuCellEl.closest('.unit_menu') : null;
      var parentHidden = !parentMenu || parentMenu.style.display === 'none' ||
        window.getComputedStyle(parentMenu).display === 'none' ||
        window.getComputedStyle(parentMenu).visibility === 'hidden';
      var curKey = typeof eng.getSelectedCommandUnitKey === 'function' ? eng.getSelectedCommandUnitKey() : '';
      var curName = curKey ? curKey.split(':')[0] : '';
      var unitChanged = armedMenuUnitName && curName && curName !== armedMenuUnitName;
      if (menuHidden || cellGone || parentHidden || unitChanged || placing) {
        clearMenuArm();
      } else {
        positionBuildTooltip();
      }
    }
  }

  function observeState() {
    var lastState = '';
    var lastSel = false;
    var lastPlace = false;
    var lastCount = -1;

    setInterval(function () {
      bindGameTouch();
      bindBuildMenuTwoStep();
      if ((mode === 'box_select' || systemGestureActive) && lastTouchActivity > 0 && Date.now() - lastTouchActivity > 1200) {
        abortGesture(true);
      }
      var eng = engine();
      var res = document.getElementById('resources');
      var load = document.getElementById('load_screen');
      var loadVisible = load && load.style.display !== 'none' && window.getComputedStyle(load).display !== 'none';
      var inGame = (eng && eng.isInGame()) || (res && res.style.display !== 'none' && window.getComputedStyle(res).display !== 'none');
      var inEd = !!(eng && typeof eng.isEditorMode === 'function' && eng.isEditorMode());
      var state = inGame ? 'playing' : (loadVisible ? 'loading' : (inEd ? 'editor' : 'lobby'));

      var now = Date.now();
      if (!inGame || (now - lastInGameDomSyncMs) > 2500) {
        lastInGameDomSyncMs = now;
        injectUiScaleOption();
        if (!inGame) syncMatchSetupLayout();
        if (window.STI18N) {
          if (typeof window.STI18N.injectLanguageSwitcher === 'function') window.STI18N.injectLanguageSwitcher();
          if (!inGame && typeof window.STI18N.applyDom === 'function') window.STI18N.applyDom();
        }
      }
      if (!inGame || document.body.classList.contains('st-editor-mode')) syncEditorUi(eng);
      syncP2PUi();
      syncInGameTabButton(eng);
      syncCancelBuildingButton(eng);

      syncBuildMenuSafety(eng, inGame);
      syncPauseAndMinimapGuard(eng, inGame);
      syncObserverHud(eng, inGame, now);
      if (inGame && eng && typeof eng.syncUnitTypeCounts === 'function' && (!window.__ST_lastUnitSyncMs || now - window.__ST_lastUnitSyncMs >= 1200)) {
        window.__ST_lastUnitSyncMs = now;
        eng.syncUnitTypeCounts();
      }

      if (inGame && eng && typeof eng.scrubGhostGrid === 'function' && now - lastGhostScrubMs > 10000) {
        lastGhostScrubMs = now;
        var clearedNodes = eng.scrubGhostGrid();
        if (clearedNodes > 0) {
          emitLog('INFO', 'Cleared ' + clearedNodes + ' stale invisible pathfinding tile(s)');
        }
      }

      var telInterval = inGame ? 2500 : 5000;
      if (eng && typeof eng.getPerfSnapshot === 'function' &&
          window.AndroidBridge && typeof window.AndroidBridge.onTelemetry === 'function' &&
          (now - lastTelemetrySendMs) >= telInterval) {
        lastTelemetrySendMs = now;
        try {
          var pSnap = eng.getPerfSnapshot();
          if (pSnap) {
            window.AndroidBridge.onTelemetry(JSON.stringify(pSnap));
          }
        } catch (te) {}
      }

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
          clearMenuArm();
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
      if (eng && typeof eng.isEditorMode === 'function' && eng.isEditorMode()) {
        eng.editorCancelTool();
        editorPanOnly = false;
        syncEditorUi(eng);
      } else if (eng) {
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
      abortGesture(true);
    }
  };

  var TUTORIAL_PROMPT_KEY = 'st_android_tutorial_prompted';
  var bypassNewGamePrompt = false;

  function showTutorialPrompt(triggerBtn) {
    if (document.getElementById('st-tutorial-prompt')) return;

    var copy = (window.STI18N && typeof window.STI18N.getTutorialPromptCopy === 'function')
      ? window.STI18N.getTutorialPromptCopy()
      : {
          title: 'PLAY TUTORIAL?',
          body: 'This is your first game. Would you like to launch the tutorial to learn touch controls, building, and unit production?',
          skip: 'NEW GAME',
          start: 'START TUTORIAL'
        };
    var overlay = document.createElement('div');
    overlay.id = 'st-tutorial-prompt';
    overlay.innerHTML =
      '<div class="st-tut-card">' +
      '<div class="st-tut-title">' + escapeHtml(copy.title) + '</div>' +
      '<div class="st-tut-body">' + escapeHtml(copy.body) + '</div>' +
      '<div class="st-tut-actions">' +
      '<button type="button" id="st-tut-skip" class="st-tut-btn st-tut-btn-secondary">' + escapeHtml(copy.skip) + '</button>' +
      '<button type="button" id="st-tut-start" class="st-tut-btn st-tut-btn-primary">' + escapeHtml(copy.start) + '</button>' +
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

  // =========================================================================
  // Offline Map Browser: real filtering & pagination across 157 bundled maps
  // =========================================================================
  var mapCatalog = null;
  var mapCatalogLoading = false;
  var mapPage = 0;
  var MAPS_PER_PAGE = 6;
  var mapFilters = {
    browse: 'All',   // 'All' | '1' (Official) | '2' (Community)
    gameType: '49',  // 'All' | '49' (Standard) | '50' (Survival) | '51' (Deathmatch)
    players: 'All',  // 'All' | '1' | '2' | '3' | '4'
    search: ''
  };

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function loadMapCatalog(cb) {
    if (mapCatalog) { cb(mapCatalog); return; }
    if (mapCatalogLoading) return;
    mapCatalogLoading = true;
    fetch('/android/maps_index.json')
      .then(function (r) { return r.json(); })
      .then(function (data) {
        mapCatalog = Array.isArray(data) ? data : [];
        mapCatalogLoading = false;
        emitLog('INFO', 'Loaded offline map index: ' + mapCatalog.length + ' maps');
        cb(mapCatalog);
      })
      .catch(function (err) {
        mapCatalogLoading = false;
        emitLog('ERR', 'Failed to load maps_index.json: ' + (err && err.message ? err.message : err));
      });
  }

  function getFilteredMaps() {
    if (!mapCatalog) return [];
    var q = (mapFilters.search || '').trim().toLowerCase();
    var gtName = mapFilters.gameType === '49' ? 'Standard'
      : (mapFilters.gameType === '50' ? 'Survival'
        : (mapFilters.gameType === '51' ? 'Deathmatch' : 'All'));
    return mapCatalog.filter(function (m) {
      if (mapFilters.browse === '1' && !m.o) return false;
      if (mapFilters.browse === '2' && m.o) return false;
      if (gtName !== 'All' && (!m.g || m.g.indexOf(gtName) === -1)) return false;
      if (mapFilters.players !== 'All' && String(m.p) !== String(mapFilters.players)) return false;
      if (q) {
        var hay = (m.t + ' ' + m.a + ' ' + m.s).toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    });
  }

  function buildPagerHtml(cur, totalPages) {
    if (totalPages <= 1) return '';
    var items = [];
    if (cur > 0) {
      items.push('<li class="pager-previous"><a href="#" data-st-page="' + (cur - 1) + '">&lsaquo; prev</a></li>');
    }
    var pages = [];
    var start = Math.max(0, cur - 2);
    var end = Math.min(totalPages - 1, start + 4);
    start = Math.max(0, end - 4);
    if (start > 0) {
      pages.push(0);
      if (start > 1) pages.push('...');
    }
    for (var p = start; p <= end; p++) pages.push(p);
    if (end < totalPages - 1) {
      if (end < totalPages - 2) pages.push('...');
      pages.push(totalPages - 1);
    }
    pages.forEach(function (p) {
      if (p === '...') {
        items.push('<li class="pager-ellipsis">&hellip;</li>');
      } else if (p === cur) {
        items.push('<li class="pager-current">' + (p + 1) + '</li>');
      } else {
        items.push('<li class="pager-item"><a href="#" data-st-page="' + p + '">' + (p + 1) + '</a></li>');
      }
    });
    if (cur < totalPages - 1) {
      items.push('<li class="pager-next"><a href="#" data-st-page="' + (cur + 1) + '">next &rsaquo;</a></li>');
    }
    return '<h2 class="element-invisible">Pages</h2><div class="item-list"><ul class="pager">' + items.join('') + '</ul></div>';
  }

  function renderOfflineMaps() {
    var root = document.getElementById('map_selection');
    if (!root || !mapCatalog) return;
    var view = root.querySelector('.view-maps');
    if (!view) return;

    var filtered = getFilteredMaps();
    var totalPages = Math.max(1, Math.ceil(filtered.length / MAPS_PER_PAGE));
    if (mapPage >= totalPages) mapPage = totalPages - 1;
    if (mapPage < 0) mapPage = 0;

    var slice = filtered.slice(mapPage * MAPS_PER_PAGE, (mapPage + 1) * MAPS_PER_PAGE);
    var content = view.querySelector('.view-content');
    if (!content) {
      content = document.createElement('div');
      content.className = 'view-content';
      view.appendChild(content);
    }

    if (slice.length === 0) {
      content.innerHTML =
        '<div class="st-maps-empty">' +
        '<div>No maps match these filters (' + filtered.length + ').</div>' +
        '<button type="button" class="st-maps-reset-btn" id="st-maps-reset">Reset filters</button>' +
        '</div>';
    } else {
      var rows = [];
      for (var r = 0; r < slice.length; r += 3) {
        var cols = [];
        for (var c = 0; c < 3; c++) {
          var m = slice[r + c];
          if (!m) {
            cols.push('<td class="col-' + (c + 1) + '"></td>');
            continue;
          }
          var gtLis = (m.g || []).map(function (gt) {
            return '<li class="gametype_li" data-gametype="' + escapeHtml(gt) + '">' + escapeHtml(gt) + '</li>';
          }).join('');
          var imgTag = m.i
            ? '<img typeof="foaf:Image" src="' + escapeHtml(m.i) + '" width="180" height="180" alt="' + escapeHtml(m.t) + '" />'
            : '<img typeof="foaf:Image" src="/game_vx/assets/branding/logo.png" width="180" height="180" alt="' + escapeHtml(m.t) + '" />';
          cols.push(
            '<td class="col-' + (c + 1) + (c === 0 ? ' col-first' : (c === 2 ? ' col-last' : '')) + '">' +
            '<div class="views-field views-field-field-thumb-map map_container">' +
            imgTag +
            '<div class="map_link">' + escapeHtml(m.u) + '</div>' +
            '<ul id="map_info">' +
            '<li>' + escapeHtml(m.t) + '</li>' +
            '<li>' + escapeHtml(m.s) + '</li>' +
            '<li>Players: ' + escapeHtml(m.p) + '</li>' +
            gtLis +
            '</ul>' +
            '</div>' +
            '<div class="views-field views-field-name">' +
            '<span class="views-label views-label-name">By</span> ' +
            '<span class="field-content">' + escapeHtml(m.a) + '</span>' +
            '</div>' +
            '</td>'
          );
        }
        rows.push('<tr class="row-' + (r / 3 + 1) + (r === 0 ? ' row-first' : '') + '">' + cols.join('') + '</tr>');
      }
      content.innerHTML = '<table class="views-view-grid cols-3"><tbody>' + rows.join('') + '</tbody></table>';
    }

    // Remove old pager & invis heading, then insert updated pager
    var oldItemList = view.querySelector('.item-list');
    if (oldItemList && oldItemList.parentNode) oldItemList.parentNode.removeChild(oldItemList);
    var oldH2 = view.querySelector('h2.element-invisible');
    if (oldH2 && oldH2.parentNode) oldH2.parentNode.removeChild(oldH2);

    var pagerHtml = buildPagerHtml(mapPage, totalPages);
    if (pagerHtml) {
      var tmp = document.createElement('div');
      tmp.innerHTML = pagerHtml;
      while (tmp.firstChild) view.appendChild(tmp.firstChild);
    }
    content.scrollTop = 0;
  }

  function syncFiltersFromDom() {
    var b = document.getElementById('edit-uid-1');
    var g = document.getElementById('edit-field-game-type-tid');
    var p = document.getElementById('edit-field-of-players-value');
    var s = document.getElementById('edit-title');
    if (b) mapFilters.browse = b.value;
    if (g) mapFilters.gameType = g.value;
    if (p) mapFilters.players = p.value;
    if (s) mapFilters.search = s.value;
  }

  function applyDomFromFilters() {
    var b = document.getElementById('edit-uid-1');
    var g = document.getElementById('edit-field-game-type-tid');
    var p = document.getElementById('edit-field-of-players-value');
    var s = document.getElementById('edit-title');
    if (b) b.value = mapFilters.browse;
    if (g) g.value = mapFilters.gameType;
    if (p) p.value = mapFilters.players;
    if (s) s.value = mapFilters.search;
  }

  function bindOfflineMapBrowser() {
    if (window.__stMapBrowserBound) return;
    window.__stMapBrowserBound = true;

    loadMapCatalog(function () {
      syncFiltersFromDom();
      renderOfflineMaps();
    });

    // Block Drupal's broken AJAX handler and handle page clicks & reset button directly
    document.addEventListener('click', function (e) {
      var target = e.target;
      if (!target || typeof target.closest !== 'function') return;

      if (target.closest('#st-maps-reset')) {
        e.preventDefault();
        e.stopPropagation();
        if (typeof e.stopImmediatePropagation === 'function') e.stopImmediatePropagation();
        mapFilters = { browse: 'All', gameType: 'All', players: 'All', search: '' };
        mapPage = 0;
        applyDomFromFilters();
        renderOfflineMaps();
        return;
      }

      var pagerLink = target.closest('#map_selection ul.pager a');
      if (pagerLink) {
        e.preventDefault();
        e.stopPropagation();
        if (typeof e.stopImmediatePropagation === 'function') e.stopImmediatePropagation();
        var dataPage = pagerLink.getAttribute('data-st-page');
        var nextPage = mapPage;
        if (dataPage !== null) {
          nextPage = parseInt(dataPage, 10) || 0;
        } else {
          var href = pagerLink.getAttribute('href') || '';
          var m = href.match(/[?&]page=(\d+)/);
          nextPage = m ? parseInt(m[1], 10) : 0;
        }
        mapPage = nextPage;
        loadMapCatalog(function () {
          syncFiltersFromDom();
          renderOfflineMaps();
        });
        emitLog('INFO', 'Map browser -> page ' + (mapPage + 1));
        return;
      }

      if (target.closest('#new_game')) {
        setTimeout(function () {
          loadMapCatalog(function () {
            syncFiltersFromDom();
            renderOfflineMaps();
          });
        }, 120);
      }
    }, true);

    document.addEventListener('change', function (e) {
      var t = e.target;
      if (!t || !t.closest || !t.closest('#views-exposed-form-maps-block')) return;
      e.stopPropagation();
      if (typeof e.stopImmediatePropagation === 'function') e.stopImmediatePropagation();
      syncFiltersFromDom();
      mapPage = 0;
      loadMapCatalog(function () { renderOfflineMaps(); });
      emitLog('INFO', 'Map filter: browse=' + mapFilters.browse + ' type=' + mapFilters.gameType + ' players=' + mapFilters.players + ' q=' + mapFilters.search);
    }, true);

    document.addEventListener('input', function (e) {
      var t = e.target;
      if (!t || t.id !== 'edit-title') return;
      syncFiltersFromDom();
      mapPage = 0;
      loadMapCatalog(function () { renderOfflineMaps(); });
    }, true);

    document.addEventListener('submit', function (e) {
      if (e.target && e.target.id === 'views-exposed-form-maps-block') {
        e.preventDefault();
        e.stopPropagation();
        if (typeof e.stopImmediatePropagation === 'function') e.stopImmediatePropagation();
        syncFiltersFromDom();
        mapPage = 0;
        loadMapCatalog(function () { renderOfflineMaps(); });
      }
    }, true);
  }

  // =========================================================================
  // Native Lobby Integration & In-Game TAB Button (no separate P2P button)
  // =========================================================================
  function syncP2PUi() {
    // Ensure old separate ONLINE P2P button & modal are never present
    var oldBtn = document.getElementById('st-p2p-lobby-btn');
    if (oldBtn && oldBtn.parentNode) oldBtn.parentNode.removeChild(oldBtn);
    var oldModal = document.getElementById('st-p2p-modal');
    if (oldModal && oldModal.parentNode) oldModal.parentNode.removeChild(oldModal);

    // Keep subtle online room code badge inside Match Setup (.not_lobby)
    var p2p = window.STP2P;
    var parent = document.getElementById('game_room_browser_dialog_parent');
    var titleEl = document.querySelector('#current_room h4.game_room_title');
    var existingBadge = document.getElementById('st-p2p-room-badge');
    if (p2p && parent && parent.classList.contains('not_lobby') && titleEl) {
      var snap = p2p.getSnapshot();
      if (snap.active && snap.room) {
        if (!existingBadge) {
          existingBadge = document.createElement('span');
          existingBadge.id = 'st-p2p-room-badge';
          existingBadge.className = 'st-p2p-room-badge';
          titleEl.appendChild(existingBadge);
        }
        var role = snap.isHost ? 'HOST' : 'PEER';
        existingBadge.textContent = snap.room.id + ' · ' + role + ' · ' + (snap.connectedCount + 1);
      } else if (existingBadge && existingBadge.parentNode) {
        existingBadge.parentNode.removeChild(existingBadge);
      }
    } else if (existingBadge && existingBadge.parentNode) {
      existingBadge.parentNode.removeChild(existingBadge);
    }
  }

  function syncInGameTabButton(eng) {
    var inGame = !!(eng && typeof eng.isInGame === 'function' && eng.isInGame());
    var btn = document.getElementById('st-tab-btn');
    if (!inGame) {
      if (btn && btn.parentNode) btn.parentNode.removeChild(btn);
      return;
    }
    if (!btn) {
      btn = document.createElement('button');
      btn.type = 'button';
      btn.id = 'st-tab-btn';
      btn.className = 'st-tab-btn';
      btn.textContent = 'TAB';
      btn.setAttribute('aria-label', 'Players list');
      btn.addEventListener('click', function (ev) {
        ev.preventDefault();
        ev.stopPropagation();
        var e2 = engine();
        if (e2 && typeof e2.togglePlayersTab === 'function') {
          e2.togglePlayersTab();
        }
      });
      ['touchstart', 'touchmove', 'touchend'].forEach(function (evName) {
        btn.addEventListener(evName, function (ev) { ev.stopPropagation(); }, { passive: true });
      });
      document.body.appendChild(btn);
    }
  }

  function syncCancelBuildingButton(eng) {
    var shouldShow = !!(eng && typeof eng.hasUnfinishedBuildingSelected === 'function' && eng.hasUnfinishedBuildingSelected());
    var btn = document.getElementById('st-cancel-build-btn');
    if (!shouldShow) {
      if (btn && btn.parentNode) btn.parentNode.removeChild(btn);
      return;
    }
    var label = (window.STI18N && typeof window.STI18N.t === 'function')
      ? window.STI18N.t('Cancel Building')
      : 'Cancel Building';
    if (!btn) {
      btn = document.createElement('button');
      btn.type = 'button';
      btn.id = 'st-cancel-build-btn';
      btn.className = 'st-cancel-build-btn';
      btn.setAttribute('aria-label', label);
      btn.innerHTML = '<span class="st-cancel-build-icon">&times;</span><span class="st-cancel-build-label"></span>';
      btn.addEventListener('click', function (ev) {
        ev.preventDefault();
        ev.stopPropagation();
        var e2 = engine();
        if (e2 && typeof e2.cancelSelectedBuilding === 'function') {
          e2.cancelSelectedBuilding();
        }
        syncCancelBuildingButton(e2);
      });
      ['touchstart', 'touchmove', 'touchend'].forEach(function (evName) {
        btn.addEventListener(evName, function (ev) { ev.stopPropagation(); }, { passive: true });
      });
      document.body.appendChild(btn);
    }
    var lblEl = btn.querySelector('.st-cancel-build-label');
    if (lblEl && lblEl.textContent !== label) lblEl.textContent = label;
    btn.setAttribute('aria-label', label);
  }

  var lastObsHudUpdateMs = 0;
  var obsHudCollapsed = false;

  function getObsLabels() {
    var lang = 'uk';
    try {
      if (window.STI18N && typeof window.STI18N.getLang === 'function') {
        lang = window.STI18N.getLang() || 'uk';
      }
    } catch (e) {}
    if (lang === 'en') {
      return {
        power: 'POWER',
        territory: 'TERRITORY',
        zones: 'Zones',
        zonesTitle: 'Toggle territory overlay',
        upg: 'Upg',
        ore: 'Ore',
        carb: 'Carb',
        strongest: 'Strongest',
        largest: 'Largest map control'
      };
    }
    if (lang === 'ru') {
      return {
        power: 'СИЛА',
        territory: 'ТЕРРИТОРИЯ',
        zones: 'Зоны',
        zonesTitle: 'Показать границы территорий',
        upg: 'Апг',
        ore: 'Руда',
        carb: 'Карб',
        strongest: 'Сильнейший',
        largest: 'Больше всего территории'
      };
    }
    return {
      power: 'СИЛА',
      territory: 'ТЕРИТОРІЯ',
      zones: 'Території',
      zonesTitle: 'Показати межі територій на карті',
      upg: 'Апг',
      ore: 'Руда',
      carb: 'Карб',
      strongest: 'Найсильніший',
      largest: 'Найбільший контроль карти'
    };
  }

  function isPauseMenuOpen() {
    var dlg = document.getElementById('main_menu_dialog');
    if (!dlg) return false;
    var parent = dlg.closest ? dlg.closest('.ui-dialog') : dlg.parentNode;
    var target = parent || dlg;
    var cs = window.getComputedStyle(target);
    return cs && cs.display !== 'none' && cs.visibility !== 'hidden';
  }

  function syncPauseAndMinimapGuard(eng, inGame) {
    if (!inGame) {
      document.body.classList.remove('st-menu-open');
      return;
    }
    var menuOpen = isPauseMenuOpen();
    if (menuOpen) {
      document.body.classList.add('st-menu-open');
      window.__ST_menuOpen = true;
    } else if (document.body.classList.contains('st-menu-open')) {
      document.body.classList.remove('st-menu-open');
      window.__ST_menuOpen = false;
      var mmEl = document.getElementById('mini_map_container');
      if (mmEl) mmEl.style.display = '';
    }
    if (eng && typeof eng.syncMinimapGuard === 'function') {
      eng.syncMinimapGuard(menuOpen);
    }
  }

  function syncTerritoryMinimapCanvas(eng, show) {
    var mmCanvas = document.getElementById('st-territory-mm-canvas');
    if (!show || !eng || typeof eng.getTerritoryCanvas !== 'function' || typeof eng.getMiniMapScreenRect !== 'function') {
      if (mmCanvas && mmCanvas.parentNode) mmCanvas.parentNode.removeChild(mmCanvas);
      return;
    }
    var src = eng.getTerritoryCanvas();
    var rect = eng.getMiniMapScreenRect();
    if (!src || !rect || rect.width < 20 || rect.height < 20) {
      if (mmCanvas) mmCanvas.style.display = 'none';
      return;
    }
    if (!mmCanvas) {
      mmCanvas = document.createElement('canvas');
      mmCanvas.id = 'st-territory-mm-canvas';
      mmCanvas.width = src.width || 32;
      mmCanvas.height = src.height || 32;
      document.body.appendChild(mmCanvas);
    }
    mmCanvas.style.display = 'block';
    mmCanvas.style.left = rect.left.toFixed(1) + 'px';
    mmCanvas.style.top = rect.top.toFixed(1) + 'px';
    mmCanvas.style.width = rect.width.toFixed(1) + 'px';
    mmCanvas.style.height = rect.height.toFixed(1) + 'px';
    var ctx = mmCanvas.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, mmCanvas.width, mmCanvas.height);
      ctx.drawImage(src, 0, 0, mmCanvas.width, mmCanvas.height);
    }
  }

  function removeObserverHud() {
    document.body.classList.remove('st-observer-mode');
    var hud = document.getElementById('st-obs-hud');
    if (hud && hud.parentNode) hud.parentNode.removeChild(hud);
    var mmCanvas = document.getElementById('st-territory-mm-canvas');
    if (mmCanvas && mmCanvas.parentNode) mmCanvas.parentNode.removeChild(mmCanvas);
  }

  function fmtRate(v) {
    var n = Number(v) || 0;
    if (n < 0.1) return '+0';
    return '+' + (n >= 10 ? Math.round(n) : n.toFixed(1));
  }

  function syncObserverHud(eng, inGame, now) {
    var isObs = !!(inGame && eng && typeof eng.isObserver === 'function' && eng.isObserver());
    if (!isObs) {
      removeObserverHud();
      if (eng && typeof eng.clearTerritoryOverlay === 'function' && !inGame) {
        eng.clearTerritoryOverlay();
      }
      return;
    }
    document.body.classList.add('st-observer-mode');

    var hud = document.getElementById('st-obs-hud');
    var labels = getObsLabels();
    if (!hud) {
      hud = document.createElement('div');
      hud.id = 'st-obs-hud';
      hud.innerHTML =
        '<div class="st-obs-top">' +
          '<span class="st-obs-timer" id="st-obs-timer">0:00</span>' +
          '<div class="st-obs-bars">' +
            '<div class="st-obs-bar-wrap">' +
              '<div class="st-obs-bar-label"><span id="st-obs-pwr-lbl"></span><span id="st-obs-pwr-lead"></span></div>' +
              '<div class="st-obs-bar" id="st-obs-pwr-bar"></div>' +
            '</div>' +
            '<div class="st-obs-bar-wrap">' +
              '<div class="st-obs-bar-label"><span id="st-obs-ter-lbl"></span><span id="st-obs-ter-val"></span></div>' +
              '<div class="st-obs-bar" id="st-obs-ter-bar"></div>' +
            '</div>' +
          '</div>' +
          '<button type="button" class="st-obs-btn" id="st-obs-ter-toggle"></button>' +
          '<button type="button" class="st-obs-btn" id="st-obs-fold-btn">&#9652;</button>' +
        '</div>' +
        '<div class="st-obs-players" id="st-obs-players"></div>';

      ['touchstart', 'touchmove', 'touchend', 'click'].forEach(function (evName) {
        hud.addEventListener(evName, function (ev) { ev.stopPropagation(); }, { passive: evName !== 'click' });
      });
      document.body.appendChild(hud);

      var terBtn = document.getElementById('st-obs-ter-toggle');
      if (terBtn) {
        terBtn.addEventListener('click', function (ev) {
          ev.preventDefault();
          ev.stopPropagation();
          var e2 = engine();
          if (e2 && typeof e2.toggleTerritoryOverlay === 'function') {
            var on = e2.toggleTerritoryOverlay();
            terBtn.classList.toggle('active', !!on);
            lastObsHudUpdateMs = 0;
            syncObserverHud(e2, true, Date.now());
          }
        });
      }
      var foldBtn = document.getElementById('st-obs-fold-btn');
      if (foldBtn) {
        foldBtn.addEventListener('click', function (ev) {
          ev.preventDefault();
          ev.stopPropagation();
          obsHudCollapsed = !obsHudCollapsed;
          hud.classList.toggle('collapsed', obsHudCollapsed);
          foldBtn.innerHTML = obsHudCollapsed ? '&#9662;' : '&#9652;';
        });
      }
    }

    var menuOpen = document.body.classList.contains('st-menu-open');
    var overlayOn = !!(eng && typeof eng.isTerritoryOverlayEnabled === 'function' && eng.isTerritoryOverlayEnabled());
    if (now - lastObsHudUpdateMs < 950 && lastObsHudUpdateMs > 0) {
      syncTerritoryMinimapCanvas(eng, overlayOn && !menuOpen);
      return;
    }
    lastObsHudUpdateMs = now;

    var data = (eng && typeof eng.getObserverStats === 'function') ? eng.getObserverStats() : null;
    if (!data || !Array.isArray(data.players) || data.players.length === 0) return;

    var timerEl = document.getElementById('st-obs-timer');
    if (timerEl) timerEl.textContent = data.timer || '0:00';
    var pwrLbl = document.getElementById('st-obs-pwr-lbl');
    if (pwrLbl) pwrLbl.textContent = labels.power;
    var terLbl = document.getElementById('st-obs-ter-lbl');
    if (terLbl) terLbl.textContent = labels.territory;
    var terBtnEl = document.getElementById('st-obs-ter-toggle');
    if (terBtnEl) {
      terBtnEl.textContent = labels.zones;
      terBtnEl.title = labels.zonesTitle;
      terBtnEl.classList.toggle('active', !!data.overlayEnabled);
    }

    var pwrBar = document.getElementById('st-obs-pwr-bar');
    var terBar = document.getElementById('st-obs-ter-bar');
    var pwrLead = document.getElementById('st-obs-pwr-lead');
    var terVal = document.getElementById('st-obs-ter-val');
    var playersWrap = document.getElementById('st-obs-players');

    var pwrSegs = '';
    var terSegs = '';
    var chipsHtml = '';
    var strongest = null;
    var biggest = null;

    for (var i = 0; i < data.players.length; i++) {
      var p = data.players[i];
      if (p.isStrongest) strongest = p;
      if (p.isBiggestTerritory) biggest = p;
      pwrSegs += '<div class="st-obs-bar-seg" style="width:' + p.powerSharePct + '%;background:' + p.color + '"></div>';
      terSegs += '<div class="st-obs-bar-seg" style="width:' + p.territoryPct + '%;background:' + p.color + '"></div>';

      var badges = '';
      if (p.isStrongest) badges += '<span title="' + labels.strongest + '">&#9876;</span>';
      if (p.isBiggestTerritory) badges += '<span title="' + labels.largest + '">&#9873;</span>';

      var oreStr = p.hasLiveEco ? String(p.ore) : '—';
      var carbStr = p.hasLiveEco ? String(p.carbon) : '—';
      chipsHtml +=
        '<div class="st-obs-chip' + (p.isStrongest ? ' leader' : '') + '" style="border-left-color:' + p.color + '">' +
          '<div class="st-obs-chip-head">' +
            '<span class="st-obs-name" style="color:' + p.color + '">' + escapeHtml(p.name) + '</span>' +
            '<span class="st-obs-badges">' + badges + ' ' + Math.round(p.powerSharePct) + '%</span>' +
          '</div>' +
          '<div class="st-obs-row">' +
            '<span class="st-obs-ore">' + oreStr + ' <span class="st-obs-rate">' + fmtRate(p.oreRate) + '/s</span></span>' +
            '<span class="st-obs-carb">' + carbStr + ' <span class="st-obs-rate">' + fmtRate(p.carbonRate) + '/s</span></span>' +
          '</div>' +
          '<div class="st-obs-row st-obs-meta">' +
            '<span>' + labels.upg + ': ' + p.wpnLv + '/' + p.armLv + '</span>' +
            '<span>&#9632; ' + p.territoryPct + '%</span>' +
          '</div>' +
        '</div>';
    }

    if (pwrBar) pwrBar.innerHTML = pwrSegs;
    if (terBar) terBar.innerHTML = terSegs;
    if (pwrLead) pwrLead.textContent = strongest ? (Math.round(strongest.powerSharePct) + '%') : '';
    if (terVal) terVal.textContent = biggest ? (biggest.territoryPct + '%') : (data.totalClaimedPct + '%');
    if (playersWrap) playersWrap.innerHTML = chipsHtml;

    syncTerritoryMinimapCanvas(eng, !!data.overlayEnabled && !menuOpen);
  }

  function bindGamesListSingleTap() {
    if (window.__stGamesListTapBound) return;
    window.__stGamesListTapBound = true;
    var lastTapTime = 0;
    var lastTapNum = '';
    document.addEventListener('click', function (e) {
      var target = e.target;
      if (!target || typeof target.closest !== 'function') return;
      var row = target.closest('#games_list tbody tr[data-num]');
      if (!row) return;
      var num = row.getAttribute('data-num');
      if (!num || num === '0') return;
      var now = Date.now();
      if (num === lastTapNum && now - lastTapTime < 1500) {
        return;
      }
      lastTapTime = now;
      lastTapNum = num;
      // Trigger the game's original dblclick join handler on a single mobile tap
      var evt = document.createEvent('MouseEvents');
      evt.initEvent('dblclick', true, true);
      row.dispatchEvent(evt);
    }, false);
  }

  window.__ST_onKicked = function (msg) {
    emitLog('WARN', String(msg || 'Removed by host'));
    var toast = document.createElement('div');
    toast.className = 'st-kick-toast';
    toast.textContent = String(msg || 'You were kicked by the host.');
    document.body.appendChild(toast);
    setTimeout(function () {
      if (toast.parentNode) toast.parentNode.removeChild(toast);
    }, 3200);
    if (typeof window.__ST_resetToLobby === 'function') {
      window.__ST_resetToLobby(null);
    }
    setTimeout(function () {
      window.location.href = '/play';
    }, 900);
  };

  bindGamesListSingleTap();

  if (window.STP2P && typeof window.STP2P.onChange === 'function') {
    window.STP2P.onChange(function () {
      syncP2PUi();
    });
  }

  emitLog('INFO', 'Strike Tactics Android bridge initialized (UI scale ' + Math.round(currentUiScale * 100) + '%)');
  bindNewGameTutorialPrompt();
  bindSettingsUiScale();
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () {
      applyUiScale(currentUiScale, false);
      bindOfflineMapBrowser();
      bindGameTouch();
      observeState();
    });
  } else {
    applyUiScale(currentUiScale, false);
    bindOfflineMapBrowser();
    bindGameTouch();
    observeState();
  }
})();
