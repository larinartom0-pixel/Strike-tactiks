/**
 * Offline in-page WebSocket emulator for Strike Tactics.
 * Mirrors strike-mock/mock_server.js directly inside WebView so the game
 * runs 100% offline with zero Node.js server or open ports.
 */
(function () {
  'use strict';

  var NativeWebSocket = window.WebSocket;
  var rooms = {};
  var clients = new Map();
  var uidCounter = 100000;
  var td = typeof TextDecoder !== 'undefined' ? new TextDecoder('utf-8') : null;

  function nextUid() {
    return uidCounter++;
  }

  function pad(params) {
    var out = (params || []).slice(0, 10);
    while (out.length < 10) out.push(null);
    return out;
  }

  function notifyAndroid(type, payload) {
    try {
      if (window.AndroidBridge && typeof window.AndroidBridge.onGameEvent === 'function') {
        window.AndroidBridge.onGameEvent(String(type), String(payload || ''));
      }
    } catch (e) {}
  }

  function encodePacket(n, params) {
    var json = JSON.stringify({ n: n, params: pad(params) });
    if (window.pako && typeof window.pako.deflate === 'function') {
      var deflated = window.pako.deflate(json);
      return new Blob([deflated], { type: 'application/octet-stream' });
    }
    return new Blob([json], { type: 'application/octet-stream' });
  }

  function decodePacket(data, cb) {
    function handleBytes(uint8) {
      try {
        if (window.pako && typeof window.pako.inflate === 'function') {
          var str = window.pako.inflate(uint8, { to: 'string' });
          return cb(JSON.parse(str));
        }
      } catch (e1) {}
      try {
        var text = td ? td.decode(uint8) : String.fromCharCode.apply(null, uint8);
        return cb(JSON.parse(text));
      } catch (e2) {
        console.warn('[MockWS] decode failed:', e2);
      }
    }

    if (typeof data === 'string') {
      try { cb(JSON.parse(data)); } catch (e) {}
      return;
    }
    if (data instanceof Uint8Array) {
      handleBytes(data);
      return;
    }
    if (data instanceof ArrayBuffer) {
      handleBytes(new Uint8Array(data));
      return;
    }
    if (typeof Blob !== 'undefined' && data instanceof Blob) {
      var reader = new FileReader();
      reader.onload = function () {
        handleBytes(new Uint8Array(reader.result));
      };
      reader.readAsArrayBuffer(data);
      return;
    }
    if (ArrayBuffer.isView(data)) {
      handleBytes(new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
    }
  }

  function deliver(sock, n, params) {
    if (!sock || sock.readyState !== 1) return;
    var blob = encodePacket(n, params);
    setTimeout(function () {
      if (sock.readyState !== 1) return;
      var evt = { data: blob, type: 'message', target: sock };
      if (typeof sock.onmessage === 'function') {
        try { sock.onmessage(evt); } catch (e) { console.error('[MockWS] onmessage err', e); }
      }
      sock._dispatch('message', evt);
    }, 1);
  }

  function broadcast(n, params, excludeSock) {
    clients.forEach(function (_info, sock) {
      if (sock !== excludeSock && sock.readyState === 1) {
        deliver(sock, n, params);
      }
    });
  }

  function sanitizePlayers(room) {
    if (!room || !room.players || typeof room.players !== 'object') return;
    Object.keys(room.players).forEach(function (k) {
      var p = room.players[k];
      if (!p || typeof p !== 'object' || Array.isArray(p)) {
        delete room.players[k];
      }
    });
  }

  function handleClientMessage(sock, msg) {
    var info = clients.get(sock);
    if (!info || !msg) return;
    var n = msg.n;
    var params = msg.params || [];
    var playerName = info.playerName;
    var isPing = info.isPing;

    if (n !== 'ping_from_client' && window.__STLog) {
      window.__STLog('NET', '← ' + n + (isPing ? ' (ping)' : ''));
    }

    switch (n) {
      case 'ping_from_client':
        deliver(sock, 'ping_from_server', [params[0], isPing ? 1 : 2, isPing ? 0 : 1]);
        break;

      case 'finished_loading': {
        if (!rooms[0]) rooms[0] = { index: 0, players: {}, gameType: 'Standard' };
        rooms[0].players[playerName] = { playerName: playerName };
        broadcast('game_rooms', [JSON.stringify(rooms)]);
        notifyAndroid('lobby', 'finished_loading');
        break;
      }

      case 'join_game': {
        var idx = params[0] != null ? params[0] : 0;
        info.currentRoom = idx;
        if (!rooms[idx]) rooms[idx] = { index: idx, players: {}, gameType: 'Standard' };
        rooms[idx].players[playerName] = { playerName: playerName };
        broadcast('game_rooms', [JSON.stringify(rooms)]);
        break;
      }

      case 'request_new_room': {
        var now = Date.now();
        if (now - info._lastRequestNewRoom < 500) break;
        info._lastRequestNewRoom = now;

        var urlObj = params[0] || {};
        var mapSettingsJson = params[1];
        var html = params[2];
        var pn = params[4] || playerName;
        var isTutorial = params[5] === true;

        var mapSettings = {};
        try { mapSettings = JSON.parse(mapSettingsJson); } catch (e) {}

        Object.keys(rooms).forEach(function (k) { delete rooms[k]; });

        var totalBases = 0;
        if (mapSettings && Array.isArray(mapSettings.start_positions)) {
          mapSettings.start_positions.forEach(function (grp) {
            totalBases += Array.isArray(grp) ? grp.length : 1;
          });
        }
        var roomMaxPlayers = isTutorial ? 2 : Math.max(4, Math.min(32, totalBases || 4));

        var newIdx = 2542;
        rooms[newIdx] = {
          index: newIdx,
          players: {},
          gameType: 'Standard',
          url: urlObj.url || '',
          waiting: false,
          ranked: !isTutorial,
          ready: false,
          isTutorial: isTutorial,
          mapSettings: mapSettings,
          mapName: mapSettings.name || '',
          mapTrueName: mapSettings.trueName || '',
          maxPlayers: roomMaxPlayers,
          authority: pn
        };
        rooms[newIdx].players[pn] = {
          isAI: false,
          ready: isTutorial,
          resources: { ore: 100, carbon: 200, energy: 200 },
          dm: 1,
          dr: 1,
          playerKey: pn,
          id: pn,
          playerName: pn,
          player: 1,
          team: 1
        };
        if (isTutorial) {
          var aiKey = 'ai_tutorial';
          rooms[newIdx].players[aiKey] = {
            isAI: true,
            ready: true,
            difficulty: 'easy',
            auth: pn,
            dm: 1,
            dr: 1,
            playerKey: aiKey,
            id: pn,
            playerName: 'Computer',
            player: 2,
            team: 2
          };
        }
        info.currentRoom = newIdx;

        deliver(sock, 'game_info', [html || '']);
        broadcast('game_rooms', [JSON.stringify(rooms)]);
        notifyAndroid('lobby', isTutorial ? 'tutorial_room_created' : 'room_created');
        break;
      }

      case 'add_ai': {
        var aiName = params[1];
        var room = rooms[info.currentRoom];
        if (!room) break;
        sanitizePlayers(room);
        var currentKeys = Object.keys(room.players);
        var activeKeys = currentKeys.filter(function (k) {
          var p = room.players[k];
          return p && !p.isObserver && Number(p.team) !== 0;
        });
        var maxP = room.maxPlayers || 4;
        if (!aiName || room.players[aiName] || activeKeys.length >= maxP) {
          if (activeKeys.length >= maxP && window.__STLog) {
            window.__STLog('INFO', 'Room full (max ' + maxP + ' players)');
          }
          broadcast('game_rooms', [JSON.stringify(rooms)]);
          break;
        }

        var usedNums = {};
        activeKeys.forEach(function (k) {
          var p = room.players[k];
          if (p && typeof p.player === 'number' && p.player > 0) usedNums[p.player] = true;
        });
        var num = 1;
        while (num <= maxP && usedNums[num]) num++;
        if (num > maxP) num = activeKeys.length + 1;

        room.players[aiName] = {
          isAI: true,
          isObserver: false,
          ready: true,
          difficulty: 'medium',
          auth: playerName,
          dm: 1,
          dr: 1,
          playerKey: aiName,
          id: playerName,
          playerName: 'Computer',
          player: num,
          team: num
        };
        broadcast('game_rooms', [JSON.stringify(rooms)]);
        break;
      }

      case '004': {
        var rDel = rooms[info.currentRoom];
        var pkDel = params[0];
        if (!rDel || !pkDel) break;
        sanitizePlayers(rDel);
        var targetP = rDel.players[pkDel];
        if (targetP) {
          if (!targetP.isAI && pkDel === playerName) {
            targetP.isObserver = true;
            targetP.team = 0;
            targetP.player = 0;
          } else {
            delete rDel.players[pkDel];
          }
        }
        broadcast('game_rooms', [JSON.stringify(rooms)]);
        break;
      }

      case 'take_slot': {
        var rTake = rooms[info.currentRoom];
        var reqSlot = parseInt(params[0], 10);
        if (!rTake || isNaN(reqSlot) || reqSlot < 1) break;
        sanitizePlayers(rTake);
        var maxSlot = rTake.maxPlayers || 4;
        if (reqSlot > maxSlot) break;
        var me = rTake.players[playerName];
        if (!me) {
          me = {
            isAI: false,
            isObserver: false,
            ready: false,
            resources: { ore: 100, carbon: 200, energy: 200 },
            dm: 1,
            dr: 1,
            playerKey: playerName,
            id: playerName,
            playerName: playerName,
            player: reqSlot,
            team: reqSlot
          };
          rTake.players[playerName] = me;
        }
        var taken = Object.keys(rTake.players).some(function (k) {
          if (k === playerName) return false;
          var op = rTake.players[k];
          return op && !op.isObserver && Number(op.team) !== 0 && Number(op.player) === reqSlot;
        });
        if (!taken) {
          me.isObserver = false;
          me.player = reqSlot;
          me.team = reqSlot;
        }
        broadcast('game_rooms', [JSON.stringify(rooms)]);
        break;
      }

      case 'change_ai_difficulty': {
        var rDiff = rooms[info.currentRoom];
        var pkDiff = params[0];
        var diff = params[1];
        if (rDiff && rDiff.players[pkDiff]) {
          rDiff.players[pkDiff].difficulty = diff;
          broadcast('game_rooms', [JSON.stringify(rooms)]);
        }
        break;
      }

      case 'change_team': {
        var rTeam = rooms[info.currentRoom];
        var pkTeam = params[0];
        var teamVal = parseInt(params[1], 10);
        if (rTeam && rTeam.players[pkTeam] && !isNaN(teamVal)) {
          sanitizePlayers(rTeam);
          var pt = rTeam.players[pkTeam];
          if (teamVal === 0 && !pt.isAI) {
            pt.isObserver = true;
            pt.team = 0;
            pt.player = 0;
          } else if (teamVal > 0) {
            if (pt.isObserver || !pt.player || pt.player < 1) {
              var mP = rTeam.maxPlayers || 4;
              var uNums = {};
              Object.keys(rTeam.players).forEach(function (k) {
                if (k === pkTeam) return;
                var op = rTeam.players[k];
                if (op && !op.isObserver && Number(op.team) !== 0 && op.player > 0) {
                  uNums[op.player] = true;
                }
              });
              var freeSlot = 1;
              while (freeSlot <= mP && uNums[freeSlot]) freeSlot++;
              if (freeSlot <= mP) {
                pt.isObserver = false;
                pt.player = freeSlot;
                pt.team = teamVal;
              }
            } else {
              pt.isObserver = false;
              pt.team = teamVal;
            }
          }
          broadcast('game_rooms', [JSON.stringify(rooms)]);
        }
        break;
      }

      case 'change_game_type': {
        var rType = rooms[info.currentRoom];
        if (rType && params[0]) {
          rType.gameType = params[0];
          broadcast('game_rooms', [JSON.stringify(rooms)]);
        }
        break;
      }

      case 'change_ranked': {
        var rRank = rooms[info.currentRoom];
        if (rRank) {
          rRank.ranked = !!params[0];
          broadcast('game_rooms', [JSON.stringify(rooms)]);
        }
        break;
      }

      case 'start_game': {
        var rStart = rooms[info.currentRoom];
        if (!rStart) break;
        sanitizePlayers(rStart);
        broadcast('game_state', [1, JSON.stringify(rStart), true, 1]);
        notifyAndroid('playing', 'start_game');
        break;
      }

      case 'player_ready': {
        var rReady = rooms[info.currentRoom];
        if (rReady && rReady.players[playerName]) {
          rReady.players[playerName].ready = true;
        }
        broadcast('all_players_ready', []);
        broadcast('game_rooms', [JSON.stringify(rooms)]);
        notifyAndroid('playing', 'all_players_ready');
        break;
      }

      case '005': {
        var unitName = params[0];
        var playerNum = params[1];
        var position = params[2];
        var uid = params[3];
        var playerKey = params[4];
        var isPlacement = params[5];
        var unit = {
          unitName: unitName,
          position: position,
          XYVelocity: [0, 0],
          rotation: 0,
          uid: nextUid(),
          team: playerNum,
          isBot: true,
          owner: uid,
          playerNum: playerNum,
          playerKey: playerKey,
          autoBuild: isPlacement === true ? true : null
        };
        broadcast('spawn_from_server', [JSON.stringify(unit)]);
        break;
      }

      case '002': {
        var uName = params[0];
        var pKey = params[1];
        var rSpawn = rooms[info.currentRoom];
        var pl = rSpawn && rSpawn.players[pKey];
        if (!pl) break;
        var spawned = {
          unitName: uName,
          XYVelocity: [0, 0],
          rotation: 0,
          uid: nextUid(),
          team: pl.player,
          isBot: true,
          owner: null,
          playerNum: pl.player,
          playerKey: pKey
        };
        broadcast('spawn_from_server', [JSON.stringify(spawned)]);
        break;
      }

      case '001':
        broadcast('death_from_server', [params[0]]);
        break;

      case 'chat message':
        broadcast('chat message', params);
        break;

      case 'end_game':
      case 'surrender':
        notifyAndroid('lobby', n);
        break;

      default:
        break;
    }
  }

  function MockWebSocket(url) {
    this.url = String(url || '');
    this.readyState = 0; // CONNECTING
    this.binaryType = 'blob';
    this.bufferedAmount = 0;
    this.extensions = '';
    this.protocol = '';
    this.onopen = null;
    this.onmessage = null;
    this.onerror = null;
    this.onclose = null;
    this._listeners = {};

    var playerName = 'guest';
    var isPing = false;
    try {
      var parsed = new URL(this.url.replace(/^ws:/, 'http:').replace(/^wss:/, 'https:'));
      playerName = parsed.searchParams.get('playerName') || 'guest';
      isPing = parsed.searchParams.get('isPing') === 'true';
    } catch (e) {}

    clients.set(this, {
      playerName: playerName,
      isPing: isPing,
      currentRoom: null,
      _lastRequestNewRoom: 0
    });

    var self = this;
    setTimeout(function () {
      if (self.readyState !== 0) return;
      self.readyState = 1; // OPEN
      var evt = { type: 'open', target: self };
      if (typeof self.onopen === 'function') {
        try { self.onopen(evt); } catch (e) { console.error('[MockWS] onopen err', e); }
      }
      self._dispatch('open', evt);
    }, 12);
  }

  MockWebSocket.CONNECTING = 0;
  MockWebSocket.OPEN = 1;
  MockWebSocket.CLOSING = 2;
  MockWebSocket.CLOSED = 3;

  MockWebSocket.prototype.addEventListener = function (type, fn) {
    if (!this._listeners[type]) this._listeners[type] = [];
    this._listeners[type].push(fn);
  };

  MockWebSocket.prototype.removeEventListener = function (type, fn) {
    if (!this._listeners[type]) return;
    this._listeners[type] = this._listeners[type].filter(function (f) { return f !== fn; });
  };

  MockWebSocket.prototype._dispatch = function (type, evt) {
    var list = this._listeners[type];
    if (!list) return;
    list.slice().forEach(function (fn) {
      try { fn(evt); } catch (e) {}
    });
  };

  MockWebSocket.prototype.send = function (data) {
    if (this.readyState !== 1) return;
    var self = this;
    decodePacket(data, function (msg) {
      handleClientMessage(self, msg);
    });
  };

  MockWebSocket.prototype.close = function (code, reason) {
    if (this.readyState >= 2) return;
    this.readyState = 3; // CLOSED
    clients.delete(this);
    var evt = { type: 'close', code: code || 1000, reason: reason || '', wasClean: true, target: this };
    if (typeof this.onclose === 'function') {
      try { this.onclose(evt); } catch (e) {}
    }
    this._dispatch('close', evt);
  };

  function ShimmedWebSocket(url, protocols) {
    var u = String(url || '');
    if (u.indexOf('ws://localhost') === 0 || u.indexOf('ws://127.0.0.1') === 0) {
      return new MockWebSocket(u);
    }
    if (NativeWebSocket) {
      return protocols !== undefined ? new NativeWebSocket(url, protocols) : new NativeWebSocket(url);
    }
    return new MockWebSocket(u);
  }
  ShimmedWebSocket.CONNECTING = 0;
  ShimmedWebSocket.OPEN = 1;
  ShimmedWebSocket.CLOSING = 2;
  ShimmedWebSocket.CLOSED = 3;

  window.WebSocket = ShimmedWebSocket;
  window.__STMockReady = true;
})();
