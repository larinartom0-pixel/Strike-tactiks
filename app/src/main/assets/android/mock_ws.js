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
  var joiningP2PRoomId = null;
  var joiningP2PAt = 0;
  var presenceTracker = {};
  var subHostActive = false;
  var hostResumeFallbackTimer = null;
  var hasGameState = false;
  var pendingAllReady = false;
  var deliveredAllReady = false;
  var allReadyWaitTimer = null;
  var lateJoinStateSent = {}; // peerId -> true during current match
  var lateJoinReadySent = {}; // peerId -> true during current match
  var lobbyPresenceTimer = null;
  var lobbyPollFailCount = 0;
  var nextLobbyPollAt = 0;
  var td = typeof TextDecoder !== 'undefined' ? new TextDecoder('utf-8') : null;

  // Prevent ReferenceError before st16.js fd() initializes implicit Phaser keyboard globals
  (function initKeyboardStubs() {
    var keys = ['shiftKey', 'deleteKey', 'controlKey', 'tabKey', 'altKey', 'WKey', 'AKey', 'SKey', 'DKey'];
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      if (typeof window[k] === 'undefined') {
        window[k] = { isDown: false, isUp: true, onDown: { add: function () {} }, onUp: { add: function () {} } };
      }
    }
  })();

  function showOfflineBanner(show) {
    try {
      var id = 'st-offline-banner';
      var existing = document.getElementById(id);
      if (!show) {
        if (existing && existing.parentNode) existing.parentNode.removeChild(existing);
        return;
      }
      var text = (window.STI18N && window.STI18N.t)
        ? window.STI18N.t('Connection lost — game paused. Waiting to reconnect…')
        : 'Connection lost — game paused. Waiting to reconnect…';
      if (existing) {
        var sp = existing.querySelector('.st-offline-text');
        if (sp) sp.textContent = text;
        return;
      }
      var el = document.createElement('div');
      el.id = id;
      var dot = document.createElement('span');
      dot.className = 'st-offline-dot';
      var span = document.createElement('span');
      span.className = 'st-offline-text';
      span.textContent = text;
      el.appendChild(dot);
      el.appendChild(span);
      document.body.appendChild(el);
    } catch (e) {}
  }

  var lastSnapReqAt = 0;
  var peerSnapSentAt = {};

  function triggerKeyframeWindow(ms) {
    if (typeof window.__ST_triggerKeyframe === 'function') {
      window.__ST_triggerKeyframe(ms || 3000);
    } else {
      window.__ST_keyframeUntil = Date.now() + (ms || 3000);
    }
  }

  function ensureHostNetworkSync() {
    if (typeof window.__ST_ensureNetworkSync === 'function') {
      try { window.__ST_ensureNetworkSync(); } catch (e) {}
    }
  }

  window.__ST_onMissingUnit = function (uid) {
    if (!inMatch || !p2pActive() || p2pIsHost()) return;
    var now = Date.now();
    if (now - lastSnapReqAt < 3500) return;
    lastSnapReqAt = now;
    if (window.__STLog) window.__STLog('NET', 'Missing unit ' + uid + ' — requesting fresh snapshot');
    try {
      window.STP2P.sendToHost({
        st_c2s: true,
        n: 'st_request_snapshot',
        params: [uid]
      });
    } catch (e) {}
  };

  function sendSpectateSnapshotToPeer(peerId) {
    if (!peerId || !window.STP2P || !window.STEngine || typeof window.STEngine.exportBattleSnapshot !== 'function') return;
    try {
      ensureHostNetworkSync();
      triggerKeyframeWindow(3500);
      var snap = window.STEngine.exportBattleSnapshot();
      var unitCount = (snap && Array.isArray(snap.units)) ? snap.units.length : 0;
      if (window.__STLog) window.__STLog('NET', 'Sending spectate snapshot to ' + peerId + ' (' + unitCount + ' units)');
      window.STP2P.sendToPeer(peerId, {
        st_s2c: true,
        n: 'st_spectate_snapshot',
        params: [JSON.stringify(snap)]
      });
    } catch (e) {}
  }

  var observerStatsTimer = null;

  function broadcastObserverStatsTick() {
    if (!inMatch || !p2pActive() || !p2pIsHost()) return;
    if (!window.STP2P || typeof window.STP2P.sendToPeer !== 'function') return;
    if (!window.STEngine || typeof window.STEngine.exportObserverStats !== 'function') return;
    var r = rooms[getHostRoomIdx()];
    if (!r || !r.players) return;
    var obsPeerIds = [];
    Object.keys(r.players).forEach(function (k) {
      var p = r.players[k];
      if (p && typeof p === 'object' && p.peerId && (p.isObserver || Number(p.team) === 0)) {
        obsPeerIds.push(p.peerId);
      }
    });
    if (obsPeerIds.length === 0) return;
    var payload = window.STEngine.exportObserverStats();
    if (!payload) return;
    var json = JSON.stringify(payload);
    obsPeerIds.forEach(function (pid) {
      try {
        window.STP2P.sendToPeer(pid, {
          st_s2c: true,
          n: 'st_observer_stats',
          params: [json]
        });
      } catch (e) {}
    });
  }

  function ensureObserverStatsTimer() {
    if (observerStatsTimer) return;
    observerStatsTimer = setInterval(broadcastObserverStatsTick, 2500);
  }

  function deliverAllPlayersReadyWhenReady(attempt) {
    if (deliveredAllReady) return;
    var tries = attempt || 0;
    var readyNow = !!(window.STEngine && typeof window.STEngine.isInGame === 'function' && window.STEngine.isInGame());
    if (!readyNow && tries < 60) {
      if (allReadyWaitTimer) clearTimeout(allReadyWaitTimer);
      allReadyWaitTimer = setTimeout(function () {
        allReadyWaitTimer = null;
        deliverAllPlayersReadyWhenReady(tries + 1);
      }, 200);
      return;
    }
    if (allReadyWaitTimer) { clearTimeout(allReadyWaitTimer); allReadyWaitTimer = null; }
    deliveredAllReady = true;
    notifyAndroid('playing', 'all_players_ready');
    sendToMainClient('all_players_ready', []);
  }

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

  var readyMap = {};
  var readyFallbackTimer = null;
  var inMatch = false;
  var currentLocalRoomIdx = null;
  var remoteRoomIndexMap = {}; // remoteRoomId -> numeric index (>=3000)
  var indexToRemoteRoomId = {}; // numeric index -> remoteRoomId
  var nextRemoteIndex = 3000;
  var lobbyPollTimer = null;
  var lobbyPollInFlight = false;
  var disconnectAiTimers = {}; // playerKey -> timeoutId
  var AI_REPLACE_DELAY_MS = 10000;

  function p2pActive() {
    return !!(window.STP2P && typeof window.STP2P.isActive === 'function' && window.STP2P.isActive());
  }

  function p2pIsHost() {
    return !!(window.STP2P && typeof window.STP2P.isHost === 'function' && window.STP2P.isHost());
  }

  function getRemoteIdx(remoteId) {
    if (!remoteRoomIndexMap[remoteId]) {
      var assigned = nextRemoteIndex++;
      remoteRoomIndexMap[remoteId] = assigned;
      indexToRemoteRoomId[assigned] = remoteId;
    }
    return remoteRoomIndexMap[remoteId];
  }

  function broadcast(n, params, excludeSock, fromRemote, excludePeerId) {
    clients.forEach(function (_info, sock) {
      if (sock !== excludeSock && sock.readyState === 1) {
        deliver(sock, n, params);
      }
    });
    if (!fromRemote && p2pActive() && p2pIsHost()) {
      window.STP2P.broadcast({ st_s2c: true, n: n, params: params }, excludePeerId);
    }
  }

  function sendToMainClient(n, params) {
    var sent = false;
    clients.forEach(function (info, sock) {
      if (!info.isPing && sock.readyState === 1) {
        deliver(sock, n, params);
        sent = true;
      }
    });
    if (!sent) {
      clients.forEach(function (_info, sock) {
        if (sock.readyState === 1) deliver(sock, n, params);
      });
    }
  }

  function getHostRoomIdx() {
    if (currentLocalRoomIdx && rooms[currentLocalRoomIdx]) return currentLocalRoomIdx;
    var keys = Object.keys(rooms);
    for (var i = 0; i < keys.length; i++) {
      if (String(keys[i]) !== '0' && !rooms[keys[i]]._isRemoteListing) return keys[i];
    }
    return 2542;
  }

  function clearAiTimer(pKey) {
    if (disconnectAiTimers[pKey]) {
      clearTimeout(disconnectAiTimers[pKey]);
      delete disconnectAiTimers[pKey];
    }
  }

  function clearAllAiTimers() {
    Object.keys(disconnectAiTimers).forEach(clearAiTimer);
  }

  function replacePlayerWithMediumAi(pKey, reason) {
    clearAiTimer(pKey);
    var idx = getHostRoomIdx();
    var r = rooms[idx];
    if (!r || !r.players || !r.players[pKey]) return;
    var p = r.players[pKey];
    if (p.isAI || p.isObserver || Number(p.team) === 0) return;
    var oldName = p.playerName || pKey;
    var hostName = r.authority || oldName;
    p.isAI = true;
    p.difficulty = 'medium';
    p.auth = hostName;
    p.disconnected = true;
    delete p.peerId;
    if (oldName.indexOf('(AI)') === -1) {
      p.playerName = oldName + ' (AI)';
    }
    if (window.__STLog) {
      window.__STLog('NET', oldName + ' replaced by Medium AI (' + (reason || 'left') + ')');
    }
    broadcast('st_ai_takeover', [pKey, hostName, 'medium']);
    broadcast('chat message', [oldName + ' left — Medium AI took over.', true]);
    broadcast('game_rooms', [JSON.stringify(rooms)]);
  }

  function sendLobbyPresenceHeartbeat() {
    if (window.__ST_ASSET_DOWNLOADER_MODE) return;
    if (!window.STP2P || typeof window.STP2P.heartbeatLobbyPresence !== 'function') return;
    if (inMatch || p2pActive() || (currentLocalRoomIdx && rooms[currentLocalRoomIdx])) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    if (typeof document !== 'undefined' && document.hidden) return;
    window.STP2P.heartbeatLobbyPresence();
  }

  function pollRemoteLobbyRooms() {
    if (window.__ST_ASSET_DOWNLOADER_MODE) return;
    if (!window.STP2P || typeof window.STP2P.listRooms !== 'function') return;
    if (inMatch || p2pActive() || lobbyPollInFlight) return;
    if (currentLocalRoomIdx && rooms[currentLocalRoomIdx]) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      lobbyPollFailCount = Math.min(5, lobbyPollFailCount + 1);
      return;
    }
    var nowStart = Date.now();
    if (nextLobbyPollAt > nowStart) return;
    lobbyPollInFlight = true;
    var roomsPromise = window.STP2P.listRooms();
    var lobbyPresPromise = (typeof window.STP2P.readLobbyPresence === 'function')
      ? window.STP2P.readLobbyPresence()
      : Promise.resolve({});

    Promise.all([roomsPromise, lobbyPresPromise])
      .then(function (pair) {
        if (inMatch || p2pActive() || (currentLocalRoomIdx && rooms[currentLocalRoomIdx])) return;
        lobbyPollFailCount = 0;
        nextLobbyPollAt = 0;
        var list = pair && pair[0];
        var lobbyMap = (pair && pair[1]) || {};
        var items = Array.isArray(list) ? list : [];
        var checks = items.map(function (rm) {
          if (!rm || !rm.id || typeof window.STP2P.readRoomPresence !== 'function') {
            return Promise.resolve({ rm: rm, pres: null });
          }
          return window.STP2P.readRoomPresence(rm.id)
            .then(function (pres) { return { rm: rm, pres: pres }; })
            .catch(function () { return { rm: rm, pres: null }; });
        });
        return Promise.all(checks).then(function (results) {
          return { results: results, lobbyMap: lobbyMap };
        });
      })
      .then(function (bundle) {
        if (!bundle || inMatch || p2pActive() || (currentLocalRoomIdx && rooms[currentLocalRoomIdx])) return;
        var results = bundle.results;
        var lobbyMap = bundle.lobbyMap || {};
        var now = Date.now();
        var seen = {};
        var inRoomNames = {};
        if (!rooms[0]) rooms[0] = { index: 0, players: {}, gameType: 'Standard' };
        results.forEach(function (entry) {
          var rm = entry && entry.rm;
          var pres = entry && entry.pres;
          if (!rm || !rm.id) return;
          var meta = rm.meta || {};
          var isRunning = !!meta.running;
          if (pres && typeof pres.ts === 'number') {
            isRunning = !!pres.inMatch;
            var prev = presenceTracker[rm.id];
            if (!prev || prev.lastTs !== pres.ts) {
              presenceTracker[rm.id] = { lastTs: pres.ts, changedAt: now, inMatch: isRunning };
            } else {
              var timeoutMs = isRunning ? 30000 : 10000;
              if (now - prev.changedAt > timeoutMs) {
                // Host stopped sending heartbeats (closed or backgrounded >10s lobby / >30s match)
                return;
              }
            }
          }
          var numIdx = getRemoteIdx(rm.id);
          seen[String(numIdx)] = true;
          var fakePlayers = {};
          var hName = rm.hostName || 'Host';
          fakePlayers[hName] = { playerName: hName, player: 1, team: 1, isAI: false };
          inRoomNames[hName] = true;
          var count = Math.max(1, parseInt(rm.playerCount, 10) || 1);
          for (var i = 1; i < count; i++) {
            fakePlayers['__p_' + i] = { playerName: 'Player ' + (i + 1), player: i + 1, team: i + 1, isAI: false };
          }
          rooms[numIdx] = {
            index: numIdx,
            _isRemoteListing: true,
            _p2pRoomId: rm.id,
            players: fakePlayers,
            gameType: meta.gameType || 'Standard',
            url: meta.url || '/game_vx/js/data/maps/four_beaches.json',
            waiting: !isRunning,
            running: isRunning,
            ranked: false,
            ready: false,
            mapName: meta.mapName || rm.name || rm.id,
            mapTrueName: meta.mapName || rm.name || rm.id,
            maxPlayers: Math.max(2, parseInt(rm.maxPlayers, 10) || 4),
            authority: hName
          };
        });
        Object.keys(rooms).forEach(function (k) {
          if (k !== '0' && rooms[k] && rooms[k]._isRemoteListing && !seen[k]) {
            delete rooms[k];
          }
        });
        // Merge live lobby players (from 10s heartbeat file) into rooms[0] without duplicating self or in-room players
        var nextLobbyPlayers = {};
        var myP2PNick = getUnifiedLocalNick('');
        var myPid = (window.STP2P && typeof window.STP2P.getSnapshot === 'function')
          ? (window.STP2P.getSnapshot().playerId || '')
          : '';
        if (myP2PNick) {
          syncLocalPlayerName(myP2PNick);
          if (!inRoomNames[myP2PNick]) {
            nextLobbyPlayers[myP2PNick] = { playerName: myP2PNick };
          }
        }
        Object.keys(lobbyMap).forEach(function (pid) {
          if (myPid && pid === myPid) return;
          var ent = lobbyMap[pid];
          if (!ent || !ent.name || inRoomNames[ent.name]) return;
          if (myP2PNick && ent.name === myP2PNick) return;
          nextLobbyPlayers[ent.name] = { playerName: ent.name };
        });
        rooms[0].players = nextLobbyPlayers;
        sendToMainClient('game_rooms', [JSON.stringify(rooms)]);
      })
      .catch(function () {
        // Offline or server waking up — stay quiet and back off smoothly
        lobbyPollFailCount = Math.min(5, lobbyPollFailCount + 1);
        nextLobbyPollAt = Date.now() + Math.min(20000, 4000 * lobbyPollFailCount);
      })
      .finally(function () {
        lobbyPollInFlight = false;
      });
  }

  function startLobbyPolling() {
    if (!lobbyPollTimer) {
      setTimeout(pollRemoteLobbyRooms, 900);
      lobbyPollTimer = setInterval(pollRemoteLobbyRooms, 4000);
    }
    if (!lobbyPresenceTimer) {
      setTimeout(sendLobbyPresenceHeartbeat, 1200);
      lobbyPresenceTimer = setInterval(sendLobbyPresenceHeartbeat, 10000);
    }
  }

  window.addEventListener('online', function () {
    lobbyPollFailCount = 0;
    nextLobbyPollAt = 0;
    sendLobbyPresenceHeartbeat();
    pollRemoteLobbyRooms();
  });

  function resetToMainLobby(kickedMsg) {
    var wasActive = inMatch || !!currentLocalRoomIdx || p2pActive();
    clearAllAiTimers();
    if (hostResumeFallbackTimer) { clearTimeout(hostResumeFallbackTimer); hostResumeFallbackTimer = null; }
    window.__ST_obsRemoteStats = null;
    showOfflineBanner(false);
    subHostActive = false;
    inMatch = false;
    hasGameState = false;
    pendingAllReady = false;
    deliveredAllReady = false;
    if (allReadyWaitTimer) { clearTimeout(allReadyWaitTimer); allReadyWaitTimer = null; }
    lateJoinStateSent = {};
    lateJoinReadySent = {};
    currentLocalRoomIdx = null;
    joiningP2PRoomId = null;
    if (window.STP2P && typeof window.STP2P.setInMatch === 'function') {
      window.STP2P.setInMatch(false);
    }
    if (window.STP2P && p2pActive()) {
      window.STP2P.leaveRoom();
    }
    var lobbyPlayers = {};
    var myNick = getUnifiedLocalNick('');
    if (myNick) {
      syncLocalPlayerName(myNick);
      lobbyPlayers[myNick] = { playerName: myNick };
    }
    rooms = { 0: { index: 0, players: lobbyPlayers, gameType: 'Standard' } };
    sendToMainClient('game_rooms', [JSON.stringify(rooms)]);
    if (kickedMsg && window.__STLog) window.__STLog('WARN', kickedMsg);
    if (wasActive || kickedMsg) {
      notifyAndroid('lobby', kickedMsg ? 'kicked' : 'lobby');
    }
    setTimeout(pollRemoteLobbyRooms, 400);
  }

  window.__ST_resetToLobby = resetToMainLobby;

  function isGuestName(name) {
    return /^guest_\d+$/i.test(String(name || '').trim());
  }

  function getUnifiedLocalNick(fallback) {
    var p2pNick = (window.STP2P && typeof window.STP2P.getPlayerName === 'function')
      ? String(window.STP2P.getPlayerName() || '').trim()
      : '';
    if (p2pNick) return p2pNick;
    var fb = String(fallback || '').trim();
    return fb || '';
  }

  function syncLocalPlayerName(newName) {
    var clean = String(newName || '').trim();
    if (!clean) return;
    clients.forEach(function (ci) {
      if (ci && !ci.isPing) ci.playerName = clean;
    });
    if (window.STEngine && typeof window.STEngine.setEnginePlayerName === 'function') {
      window.STEngine.setEnginePlayerName(clean);
    }
  }

  window.__ST_onPlayerNameChanged = function (newName) {
    var clean = getUnifiedLocalNick(newName);
    if (!clean) return;
    var oldNames = {};
    clients.forEach(function (ci) {
      if (ci && !ci.isPing && ci.playerName) oldNames[ci.playerName] = true;
    });
    syncLocalPlayerName(clean);
    if (!inMatch && !p2pActive() && !(currentLocalRoomIdx && rooms[currentLocalRoomIdx])) {
      if (!rooms[0]) rooms[0] = { index: 0, players: {}, gameType: 'Standard' };
      var next = {};
      Object.keys(rooms[0].players || {}).forEach(function (k) {
        if (!isGuestName(k) && !oldNames[k]) next[k] = rooms[0].players[k];
      });
      next[clean] = { playerName: clean };
      rooms[0].players = next;
      sendToMainClient('game_rooms', [JSON.stringify(rooms)]);
      sendLobbyPresenceHeartbeat();
      pollRemoteLobbyRooms();
    }
  };

  function ensurePeerInHostRoom(peerId, peerName) {
    var idx = getHostRoomIdx();
    var r = rooms[idx];
    if (!r) return;
    sanitizePlayers(r);
    var pKey = peerName || ('peer_' + String(peerId).slice(-4));
    var isExisting = !!r.players[pKey];
    if (isExisting) {
      clearAiTimer(pKey);
      r.players[pKey].peerId = peerId;
      r.players[pKey].disconnected = false;
      if (!inMatch || !lateJoinStateSent[peerId]) {
        broadcast('game_rooms', [JSON.stringify(rooms)]);
      }
      return;
    }
    var activeKeys = Object.keys(r.players).filter(function (k) {
      var p = r.players[k];
      return p && !p.isObserver && Number(p.team) !== 0;
    });
    var maxP = r.maxPlayers || 4;
    var used = {};
    activeKeys.forEach(function (k) {
      var p = r.players[k];
      if (p && p.player > 0) used[p.player] = true;
    });
    var slot = 1;
    while (slot <= maxP && used[slot]) slot++;
    var isObs = slot > maxP || inMatch;
    r.players[pKey] = {
      isAI: false,
      isObserver: isObs,
      ready: false,
      resources: { ore: 100, carbon: 200, energy: 200 },
      dm: 1,
      dr: 1,
      peerId: peerId,
      playerKey: pKey,
      id: pKey,
      playerName: pKey,
      player: isObs ? 0 : slot,
      team: isObs ? 0 : slot
    };
    if (window.__STLog) window.__STLog('NET', 'P2P peer joined room: ' + pKey + (isObs ? ' (Observer)' : (' (Slot #' + slot + ')')));
    if (inMatch && isObs && window.STP2P && p2pIsHost()) {
      // Drop late-joining peer directly into the live match as a spectator (team 0) without duplicate game_rooms/all_players_ready
      r.running = true;
      r.waiting = false;
      ensureHostNetworkSync();
      triggerKeyframeWindow(3500);
      broadcast('game_rooms', [JSON.stringify(rooms)]);
      broadcast('chat message', [pKey + ' joined as spectator.', true]);
      if (!lateJoinStateSent[peerId]) {
        lateJoinStateSent[peerId] = true;
        try {
          window.STP2P.sendToPeer(peerId, {
            st_s2c: true,
            n: 'game_state',
            params: [0, JSON.stringify(r), false, 0]
          });
          // Wait for observer's player_ready after map loads; fallback after 6s for older clients
          setTimeout(function () {
            if (!inMatch || lateJoinReadySent[peerId]) return;
            lateJoinReadySent[peerId] = true;
            try {
              window.STP2P.sendToPeer(peerId, {
                st_s2c: true,
                n: 'all_players_ready',
                params: []
              });
            } catch (e) {}
            setTimeout(function () { sendSpectateSnapshotToPeer(peerId); }, 400);
          }, 6000);
        } catch (e) {}
      }
      return;
    }
    broadcast('game_rooms', [JSON.stringify(rooms)]);
  }

  function removePeerFromHostRoom(peerId) {
    var idx = getHostRoomIdx();
    var r = rooms[idx];
    if (!r || !r.players) return;
    var leftKey = null;
    Object.keys(r.players).forEach(function (k) {
      if (r.players[k] && r.players[k].peerId === peerId) {
        leftKey = k;
      }
    });
    if (!leftKey) return;
    var target = r.players[leftKey];
    if (inMatch && target && !target.isAI && !target.isObserver && !target.surrendered && Number(target.team) !== 0) {
      // Mid-battle disconnect: keep units alive and let a Medium AI take over after 10s
      target.disconnected = true;
      delete target.peerId;
      clearAiTimer(leftKey);
      broadcast('chat message', [(target.playerName || leftKey) + ' disconnected — Medium AI in 10s if they don\'t return.', true]);
      disconnectAiTimers[leftKey] = setTimeout(function () {
        replacePlayerWithMediumAi(leftKey, 'disconnected');
      }, AI_REPLACE_DELAY_MS);
      return;
    }
    delete r.players[leftKey];
    delete readyMap[leftKey];
    broadcast('game_rooms', [JSON.stringify(rooms)]);
    if (!inMatch) return;
  }

  function checkAllPlayersReady(room) {
    if (!room || !room.players) return true;
    var humans = Object.keys(room.players).filter(function (k) {
      var p = room.players[k];
      return p && typeof p === 'object' && !p.isAI && !p.isObserver && Number(p.team) !== 0;
    });
    if (humans.length === 0) return true;
    return humans.every(function (k) { return !!readyMap[k]; });
  }

  if (window.STP2P && typeof window.STP2P.setHandlers === 'function') {
    window.STP2P.setHandlers({
      onPeerJoin: function (peerId, peerName) {
        if (!p2pIsHost()) return;
        ensurePeerInHostRoom(peerId, peerName);
      },
      onPeerLeave: function (peerId) {
        if (!p2pIsHost()) return;
        removePeerFromHostRoom(peerId);
      },
      onHostConnectionChange: function (isOnline) {
        if (!inMatch) return;
        var hasRemote = !!(window.STP2P && typeof window.STP2P.hasRemotePeers === 'function' && window.STP2P.hasRemotePeers());
        if (!isOnline) {
          if (!hasRemote) return;
          showOfflineBanner(true);
          if (window.STEngine && typeof window.STEngine.setPaused === 'function') {
            window.STEngine.setPaused(true);
          }
        } else {
          if (!document.getElementById('st-offline-banner')) return;
          if (window.__STLog) window.__STLog('NET', 'Host back online — awaiting latest battle state');
          if (hostResumeFallbackTimer) clearTimeout(hostResumeFallbackTimer);
          hostResumeFallbackTimer = setTimeout(function () {
            hostResumeFallbackTimer = null;
            showOfflineBanner(false);
            if (window.STEngine && typeof window.STEngine.setPaused === 'function') {
              window.STEngine.setPaused(false);
            }
          }, 3500);
        }
      },
      onSubHostChange: function (electedId, electedName, isMe) {
        subHostActive = !!isMe;
        if (electedId) {
          var label = (window.STI18N && window.STI18N.t)
            ? window.STI18N.t('Temporarily hosting')
            : 'Temporarily hosting';
          sendToMainClient('chat message', [(electedName || electedId) + ' — ' + label, true]);
          if (window.__STLog) window.__STLog('NET', 'Temporary sub-host: ' + (electedName || electedId) + (isMe ? ' (me)' : ''));
        }
      },
      onHostRejoin: function (hostId, _hostName, wasSub) {
        if (!wasSub || !window.STP2P) return;
        var idx = getHostRoomIdx();
        var snap = (window.STEngine && typeof window.STEngine.exportBattleSnapshot === 'function')
          ? window.STEngine.exportBattleSnapshot()
          : null;
        window.STP2P.sendToPeer(hostId, {
          __st_host_resync: true,
          payload: { room: rooms[idx] || null, snapshot: snap }
        });
      },
      onHostResync: function (_fromId, payload) {
        if (hostResumeFallbackTimer) { clearTimeout(hostResumeFallbackTimer); hostResumeFallbackTimer = null; }
        if (payload && payload.room) {
          var idx = getHostRoomIdx();
          rooms[idx] = payload.room;
          broadcast('game_rooms', [JSON.stringify(rooms)]);
        }
        if (payload && payload.snapshot && window.STEngine && typeof window.STEngine.applyBattleSnapshot === 'function') {
          window.STEngine.applyBattleSnapshot(payload.snapshot);
        }
        showOfflineBanner(false);
        if (window.STEngine && typeof window.STEngine.setPaused === 'function') {
          window.STEngine.setPaused(false);
        }
        var okMsg = (window.STI18N && window.STI18N.t)
          ? window.STI18N.t('Connection restored — syncing latest battle state…')
          : 'Connection restored — syncing latest battle state…';
        broadcast('chat message', [okMsg, true]);
      },
      onMessage: function (fromId, fromName, msg) {
        if (!msg || typeof msg !== 'object') return;
        if (msg.st_s2c && !p2pIsHost()) {
          if (msg.n === 'st_kicked') {
            sendToMainClient('st_kicked', msg.params || ['Removed by host']);
            resetToMainLobby((msg.params && msg.params[0]) || 'Removed by host');
            return;
          }
          if (msg.n === 'game_rooms' && msg.params && msg.params[0]) {
            joiningP2PRoomId = null;
            try {
              var parsedRooms = JSON.parse(msg.params[0]);
              rooms = parsedRooms;
              var rk = Object.keys(parsedRooms).find(function (k) { return String(k) !== '0'; });
              if (rk) {
                currentLocalRoomIdx = Number(rk) || rk;
                var myP2PNick = (window.STP2P && window.STP2P.getPlayerName()) || '';
                if (myP2PNick && parsedRooms[rk].players && parsedRooms[rk].players[myP2PNick]) {
                  if (window.STEngine && typeof window.STEngine.setEnginePlayerName === 'function') {
                    window.STEngine.setEnginePlayerName(myP2PNick);
                  }
                  clients.forEach(function (ci) {
                    if (ci && !ci.isPing) ci.playerName = myP2PNick;
                  });
                }
                if (window.STEngine && typeof window.STEngine.ensureMapForRoom === 'function') {
                  window.STEngine.ensureMapForRoom(parsedRooms[rk], function () {
                    sendToMainClient('game_rooms', msg.params);
                  });
                  return;
                }
              }
            } catch (e) {}
          }
          if (msg.n === 'game_state') {
            inMatch = true;
            hasGameState = true;
            deliveredAllReady = false;
            if (window.STP2P && typeof window.STP2P.setInMatch === 'function') {
              window.STP2P.setInMatch(true);
            }
            var deliverGs = function () {
              sendToMainClient('game_state', msg.params || []);
              notifyAndroid('playing', 'game_state');
              if (pendingAllReady) {
                pendingAllReady = false;
                deliverAllPlayersReadyWhenReady(0);
              }
            };
            if (msg.params && msg.params[1] && window.STEngine && typeof window.STEngine.ensureMapForRoom === 'function') {
              try {
                var gsRoom = JSON.parse(msg.params[1]);
                window.STEngine.ensureMapForRoom(gsRoom, deliverGs);
                return;
              } catch (e) {}
            }
            deliverGs();
            return;
          }
          if (msg.n === 'all_players_ready') {
            if (!hasGameState) {
              pendingAllReady = true;
              return;
            }
            inMatch = true;
            if (window.STP2P && typeof window.STP2P.setInMatch === 'function') {
              window.STP2P.setInMatch(true);
            }
            deliverAllPlayersReadyWhenReady(0);
            return;
          }
          if (msg.n === 'st_spectate_snapshot') {
            try {
              var snapObj = JSON.parse((msg.params && msg.params[0]) || '{}');
              var uc = (snapObj && Array.isArray(snapObj.units)) ? snapObj.units.length : 0;
              if (window.__STLog) window.__STLog('NET', 'Received spectate snapshot (' + uc + ' units)');
            } catch (e) {}
            sendToMainClient(msg.n, msg.params || []);
            return;
          }
          if (msg.n === 'st_observer_stats') {
            try {
              var parsedObs = JSON.parse((msg.params && msg.params[0]) || '{}');
              if (parsedObs && parsedObs.players) {
                window.__ST_obsRemoteStats = parsedObs;
              }
            } catch (e) {}
            return;
          }
          if (msg.n === 'end_game_from_server') {
            inMatch = false;
            hasGameState = false;
            pendingAllReady = false;
            deliveredAllReady = false;
            if (allReadyWaitTimer) { clearTimeout(allReadyWaitTimer); allReadyWaitTimer = null; }
            subHostActive = false;
            if (window.STP2P && typeof window.STP2P.setInMatch === 'function') {
              window.STP2P.setInMatch(false);
            }
            sendToMainClient('end_game_from_server', ['unranked']);
            return;
          }
          if (msg.n === 'spawn_from_server' || msg.n === 'move_from_server' ||
              msg.n === 'death_from_server' || msg.n === 'finished_building_server' ||
              msg.n === 'level_up_from_server') {
            if (!window.STEngine || typeof window.STEngine.isInGame !== 'function' || !window.STEngine.isInGame()) {
              return;
            }
          }
          sendToMainClient(msg.n, msg.params || []);
          return;
        }
        if (msg.st_c2s && (p2pIsHost() || subHostActive)) {
          var fakeInfo = {
            playerName: msg.playerName || fromName || ('peer_' + String(fromId).slice(-4)),
            isPing: false,
            currentRoom: getHostRoomIdx(),
            _peerId: fromId
          };
          handleClientMessage(null, { n: msg.n, params: msg.params || [] }, fakeInfo);
        }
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

  function handleClientMessage(sock, msg, overrideInfo) {
    var info = overrideInfo || clients.get(sock);
    if (!info || !msg) return;
    var n = msg.n;
    var params = msg.params || [];
    var playerName = info.playerName;
    var isPing = info.isPing;

    if (n !== 'ping_from_client' && n !== '003' && n !== 'eco_stats' && window.__STLog) {
      window.__STLog('NET', '← ' + n + (isPing ? ' (ping)' : ''));
    }

    // Joined P2P peer forwards multiplayer actions to the authoritative host
    if (!overrideInfo && !isPing && p2pActive() && !p2pIsHost() &&
        n !== 'ping_from_client' && n !== 'finished_loading' && n !== 'request_new_room') {
      if (n === 'join_game') {
        var jIdx = params[0] != null ? params[0] : 0;
        if (String(jIdx) === '0') {
          if (joiningP2PRoomId && (Date.now() - joiningP2PAt) < 10000) {
            return;
          }
          resetToMainLobby(null);
        }
        // Never forward join_game to host — P2P onPeerJoin already registered our full player object
        return;
      }
      var myP2PName = (window.STP2P && window.STP2P.getPlayerName()) || playerName;
      if (n === '001' || n === '002' || n === '003' || n === '005' ||
          n === 'finished_building_client' || n === 'finished_tech') {
        var myRoom = rooms[info.currentRoom] || rooms[currentLocalRoomIdx];
        var myObj = myRoom && myRoom.players && (myRoom.players[myP2PName] || myRoom.players[playerName]);
        if (myObj && (myObj.isObserver || Number(myObj.team) === 0)) {
          return;
        }
      }
      window.STP2P.sendToHost({ st_c2s: true, n: n, params: params, playerName: myP2PName });
      return;
    }

    switch (n) {
      case 'ping_from_client':
        deliver(sock, 'ping_from_server', [params[0], isPing ? 1 : 2, isPing ? 0 : 1]);
        break;

      case 'finished_loading': {
        var myNickFl = getUnifiedLocalNick(playerName);
        if (!isPing && myNickFl) {
          info.playerName = myNickFl;
          playerName = myNickFl;
          syncLocalPlayerName(myNickFl);
        }
        if (!rooms[0]) rooms[0] = { index: 0, players: {}, gameType: 'Standard' };
        if (myNickFl) {
          rooms[0].players = {};
          rooms[0].players[myNickFl] = { playerName: myNickFl };
        }
        broadcast('game_rooms', [JSON.stringify(rooms)]);
        notifyAndroid('lobby', 'finished_loading');
        startLobbyPolling();
        break;
      }

      case 'join_game': {
        var idx = params[0] != null ? params[0] : 0;
        if (String(idx) === '0' && joiningP2PRoomId && (Date.now() - joiningP2PAt) < 10000) {
          // Ignore stray auto-leave while actively joining an online room
          break;
        }
        var targetRoom = rooms[idx];
        // Clicking a remote online room inside the native #games_list table joins via P2P!
        if (!overrideInfo && targetRoom && targetRoom._isRemoteListing && targetRoom._p2pRoomId && window.STP2P) {
          var rid = targetRoom._p2pRoomId;
          if (joiningP2PRoomId === rid && (Date.now() - joiningP2PAt) < 10000) {
            break;
          }
          joiningP2PRoomId = rid;
          joiningP2PAt = Date.now();
          if (window.__STLog) window.__STLog('NET', 'Joining online room ' + rid + '...');
          window.STP2P.joinRoom(rid)
            .then(function () {
              currentLocalRoomIdx = idx;
              if (window.__STLog) window.__STLog('NET', 'Connected to room ' + rid + ' — waiting for host state');
            })
            .catch(function (err) {
              joiningP2PRoomId = null;
              if (window.__STLog) window.__STLog('ERR', 'Failed to join room ' + rid + ': ' + (err && err.message ? err.message : err));
              pollRemoteLobbyRooms();
            });
          break;
        }
        // Ignore forwarded non-0 join_game from already-registered remote P2P peers so their slot is never wiped
        if (overrideInfo && overrideInfo._peerId && String(idx) !== '0') {
          break;
        }
        info.currentRoom = idx;
        if (String(idx) === '0') {
          resetToMainLobby(null);
          break;
        }
        if (!rooms[idx]) rooms[idx] = { index: idx, players: {}, gameType: 'Standard' };
        if (!rooms[idx].players[playerName] || typeof rooms[idx].players[playerName] !== 'object') {
          rooms[idx].players[playerName] = { playerName: playerName, player: 1, team: 1, isAI: false };
        }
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
        var unifiedPn = getUnifiedLocalNick(pn);
        if (unifiedPn && (isGuestName(pn) || !pn)) {
          pn = unifiedPn;
          info.playerName = pn;
          playerName = pn;
          syncLocalPlayerName(pn);
        }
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
        currentLocalRoomIdx = newIdx;
        inMatch = false;
        clearAllAiTimers();

        deliver(sock, 'game_info', [html || '']);
        broadcast('game_rooms', [JSON.stringify(rooms)]);
        notifyAndroid('lobby', isTutorial ? 'tutorial_room_created' : 'room_created');

        // Automatically publish every non-tutorial room to the online server so it appears in others' #games_list!
        if (!window.__ST_ASSET_DOWNLOADER_MODE && !isTutorial && window.STP2P && typeof window.STP2P.createRoom === 'function') {
          var pubName = mapSettings.name || (pn + "'s Room");
          var pubMeta = {
            url: urlObj.url || '',
            mapName: mapSettings.name || pubName,
            gameType: 'Standard',
            running: false
          };
          window.STP2P.createRoom(pubName, roomMaxPlayers, pubMeta)
            .then(function (rm) {
              if (window.__STLog) window.__STLog('NET', 'Room published online: ' + rm.id + ' (' + rm.name + ')');
            })
            .catch(function (err) {
              if (window.__STLog) window.__STLog('WARN', 'Online room publish skipped (offline): ' + (err && err.message ? err.message : err));
            });
        }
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
            // Host kicked a remote player — notify them immediately so they return cleanly to lobby
            if (!targetP.isAI && targetP.peerId && window.STP2P && p2pIsHost()) {
              try {
                window.STP2P.sendToPeer(targetP.peerId, {
                  st_s2c: true,
                  n: 'st_kicked',
                  params: ['You were kicked by the host.']
                });
              } catch (e) {}
            }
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
        readyMap = {};
        inMatch = true;
        hasGameState = true;
        pendingAllReady = false;
        deliveredAllReady = false;
        lateJoinStateSent = {};
        lateJoinReadySent = {};
        rStart.running = true;
        rStart.waiting = false;
        clearAllAiTimers();
        if (readyFallbackTimer) { clearTimeout(readyFallbackTimer); readyFallbackTimer = null; }
        if (window.STP2P && typeof window.STP2P.setInMatch === 'function') {
          window.STP2P.setInMatch(true);
        }
        // Guarantee every non-observer player has a unique positive player slot (1..N)
        // and explicitly stamp host authority on AI bots so peers never hijack them
        var usedSlots = {};
        Object.keys(rStart.players).sort().forEach(function (k) {
          var plObj = rStart.players[k];
          if (!plObj || typeof plObj !== 'object') return;
          if (plObj.isAI && !plObj.auth) {
            plObj.auth = playerName;
          }
          if (plObj.isObserver || Number(plObj.team) === 0) return;
          var sl = parseInt(plObj.player, 10);
          if (!sl || sl < 1 || usedSlots[sl]) {
            var nextSl = 1;
            while (usedSlots[nextSl]) nextSl++;
            plObj.player = nextSl;
            sl = nextSl;
          }
          usedSlots[sl] = true;
        });
        broadcast('game_rooms', [JSON.stringify(rooms)]);
        if (p2pActive() && p2pIsHost()) {
          // Deliver customized playerNum + isHost=true to host, and per-peer playerNum + isHost=false to each peer
          var hostObj = rStart.players[playerName];
          var hostSlot = (hostObj && hostObj.player != null) ? Number(hostObj.player) : 1;
          sendToMainClient('game_state', [hostSlot, JSON.stringify(rStart), true, hostSlot]);
          var peerSnap = window.STP2P.getSnapshot();
          (peerSnap.peers || []).forEach(function (pr) {
            var pObj = null;
            Object.keys(rStart.players).forEach(function (k) {
              if (rStart.players[k] && rStart.players[k].peerId === pr.id) pObj = rStart.players[k];
            });
            var pSlot = (pObj && pObj.player != null) ? Number(pObj.player) : 0;
            window.STP2P.sendToPeer(pr.id, {
              st_s2c: true,
              n: 'game_state',
              params: [pSlot, JSON.stringify(rStart), false, pSlot]
            });
          });
        } else {
          var localSlot = (rStart.players[playerName] && rStart.players[playerName].player != null)
            ? Number(rStart.players[playerName].player) : 1;
          broadcast('game_state', [localSlot, JSON.stringify(rStart), true, localSlot]);
        }
        notifyAndroid('playing', 'start_game');
        break;
      }

      case 'player_ready': {
        var rReady = rooms[info.currentRoom];
        if (rReady && rReady.players[playerName]) {
          rReady.players[playerName].ready = true;
        }
        readyMap[playerName] = true;
        if (inMatch && overrideInfo && overrideInfo._peerId && rReady && rReady.players[playerName] && rReady.players[playerName].isObserver) {
          // Late-joining observer finished loading the map — start their match HUD and push live snapshot
          var obsPid = overrideInfo._peerId;
          if (!lateJoinReadySent[obsPid]) {
            lateJoinReadySent[obsPid] = true;
            try {
              window.STP2P.sendToPeer(obsPid, {
                st_s2c: true,
                n: 'all_players_ready',
                params: []
              });
            } catch (e) {}
          }
          ensureHostNetworkSync();
          triggerKeyframeWindow(3500);
          setTimeout(function () { sendSpectateSnapshotToPeer(obsPid); }, 350);
          setTimeout(function () { sendSpectateSnapshotToPeer(obsPid); }, 2000);
          break;
        }
        if (p2pActive() && p2pIsHost() && rReady && !checkAllPlayersReady(rReady)) {
          if (!readyFallbackTimer) {
            readyFallbackTimer = setTimeout(function () {
              readyFallbackTimer = null;
              broadcast('all_players_ready', []);
              broadcast('game_rooms', [JSON.stringify(rooms)]);
              notifyAndroid('playing', 'all_players_ready');
            }, 9000);
          }
          broadcast('game_rooms', [JSON.stringify(rooms)]);
          break;
        }
        if (readyFallbackTimer) { clearTimeout(readyFallbackTimer); readyFallbackTimer = null; }
        broadcast('all_players_ready', []);
        broadcast('game_rooms', [JSON.stringify(rooms)]);
        notifyAndroid('playing', 'all_players_ready');
        break;
      }

      case '005': {
        var unitName = params[0];
        var teamParam = params[1];
        var position = params[2];
        var uid = params[3];
        var playerKey = params[4] || playerName;
        var isPlacement = params[5];
        var r005 = rooms[info.currentRoom];
        if (overrideInfo && overrideInfo._peerId && r005 && r005.players) {
          var sender005 = r005.players[overrideInfo.playerName];
          if (sender005 && (sender005.isObserver || Number(sender005.team) === 0)) break;
        }
        var pl005 = (r005 && r005.players && typeof r005.players[playerKey] === 'object') ? r005.players[playerKey] : null;
        if (overrideInfo && overrideInfo._peerId && pl005 && pl005.isAI && pl005.auth !== overrideInfo.playerName) {
          break;
        }
        // Client sends F.players[key].team as params[1], NOT the unique player slot number!
        // Always resolve true team & unique playerNum from the authoritative room player record.
        var trueTeam = (pl005 && pl005.team != null) ? Number(pl005.team) : Number(teamParam);
        var truePlayerNum = (pl005 && pl005.player != null) ? Number(pl005.player) : Number(teamParam);
        if (!isFinite(trueTeam)) trueTeam = 1;
        if (!isFinite(truePlayerNum)) truePlayerNum = 1;
        var unit = {
          unitName: unitName,
          position: position,
          XYVelocity: [0, 0],
          rotation: 0,
          uid: nextUid(),
          team: trueTeam,
          isBot: true,
          owner: uid,
          playerNum: truePlayerNum,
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
        if (overrideInfo && overrideInfo._peerId && rSpawn && rSpawn.players) {
          var sender002 = rSpawn.players[overrideInfo.playerName];
          if (sender002 && (sender002.isObserver || Number(sender002.team) === 0)) break;
        }
        var pl = rSpawn && rSpawn.players[pKey];
        if (!pl) break;
        if (overrideInfo && overrideInfo._peerId && pl.isAI && pl.auth !== overrideInfo.playerName) {
          break;
        }
        var spawnTeam = (pl.team != null) ? Number(pl.team) : Number(pl.player);
        var spawnPlayer = (pl.player != null) ? Number(pl.player) : 1;
        var spawned = {
          unitName: uName,
          XYVelocity: [0, 0],
          rotation: 0,
          uid: nextUid(),
          team: spawnTeam,
          isBot: true,
          owner: null,
          playerNum: spawnPlayer,
          playerKey: pKey
        };
        broadcast('spawn_from_server', [JSON.stringify(spawned)]);
        break;
      }

      case '001': {
        if (overrideInfo && overrideInfo._peerId) {
          var r001 = rooms[info.currentRoom];
          var sender001 = r001 && r001.players && r001.players[overrideInfo.playerName];
          if (sender001 && (sender001.isObserver || Number(sender001.team) === 0)) break;
        }
        broadcast('death_from_server', [params[0], params[1]]);
        break;
      }

      case '003':
        if (p2pActive() && p2pIsHost() && params[0]) {
          var r003 = rooms[info.currentRoom];
          var p003 = r003 && r003.players && r003.players[playerName];
          if (p003 && (p003.isObserver || Number(p003.team) === 0)) {
            break;
          }
          var senderPid003 = (overrideInfo && overrideInfo._peerId) ? overrideInfo._peerId : undefined;
          broadcast('move_from_server', [params[0]], sock, false, senderPid003);
        }
        break;

      case 'finished_building_client':
        if (p2pActive() && p2pIsHost()) {
          var senderPidFb = (overrideInfo && overrideInfo._peerId) ? overrideInfo._peerId : undefined;
          broadcast('finished_building_server', [params[0]], sock, false, senderPidFb);
        }
        break;

      case 'finished_tech':
        if (p2pActive() && p2pIsHost()) {
          var senderPidFt = (overrideInfo && overrideInfo._peerId) ? overrideInfo._peerId : undefined;
          broadcast('finished_tech_from_server', [params[0], params[1], playerName], sock, false, senderPidFt);
        }
        break;

      case 'eco_stats':
        if (p2pActive() && p2pIsHost() && params[0]) {
          var senderPidEs = (overrideInfo && overrideInfo._peerId) ? overrideInfo._peerId : undefined;
          broadcast('eco_stats_from_server', [params[0]], sock, false, senderPidEs);
        }
        break;

      case 'chat message':
        broadcast('chat message', params);
        break;

      case 'st_request_snapshot': {
        if (inMatch && p2pActive() && p2pIsHost() && overrideInfo && overrideInfo._peerId) {
          var reqPid = overrideInfo._peerId;
          var nowSnap = Date.now();
          ensureHostNetworkSync();
          triggerKeyframeWindow(3500);
          if (!peerSnapSentAt[reqPid] || nowSnap - peerSnapSentAt[reqPid] >= 1500) {
            peerSnapSentAt[reqPid] = nowSnap;
            sendSpectateSnapshotToPeer(reqPid);
          }
        }
        break;
      }

      case 'end_game':
      case 'surrender': {
        if (n === 'surrender' && p2pActive() && p2pIsHost() && overrideInfo && overrideInfo._peerId) {
          // Explicit surrender: do NOT spawn Medium AI. Let the peer's 001 death packets blow up their base/units.
          var sKey = overrideInfo.playerName;
          var sRoom = rooms[info.currentRoom];
          var activeRemaining = 0;
          if (sRoom && sRoom.players) {
            if (sRoom.players[sKey] && typeof sRoom.players[sKey] === 'object') {
              sRoom.players[sKey].surrendered = true;
            }
            Object.keys(sRoom.players).forEach(function (pk) {
              var pl = sRoom.players[pk];
              if (pl && typeof pl === 'object' && pl.team != 0 && !pl.surrendered) {
                activeRemaining++;
              }
            });
          }
          broadcast('chat message', [sKey + ' surrendered.', true]);
          if (activeRemaining <= 1) {
            inMatch = false;
            hasGameState = false;
            pendingAllReady = false;
            subHostActive = false;
            if (sRoom) { sRoom.running = false; sRoom.waiting = true; }
            clearAllAiTimers();
            if (window.STP2P && typeof window.STP2P.setInMatch === 'function') {
              window.STP2P.setInMatch(false);
            }
            broadcast('end_game_from_server', ['unranked']);
            broadcast('game_rooms', [JSON.stringify(rooms)]);
            notifyAndroid('lobby', n);
          }
          break;
        }
        inMatch = false;
        hasGameState = false;
        pendingAllReady = false;
        subHostActive = false;
        var eRoom = rooms[info.currentRoom];
        if (eRoom) { eRoom.running = false; eRoom.waiting = true; }
        clearAllAiTimers();
        if (window.STP2P && typeof window.STP2P.setInMatch === 'function') {
          window.STP2P.setInMatch(false);
        }
        if (p2pActive() && p2pIsHost()) {
          broadcast('end_game_from_server', ['unranked']);
          broadcast('game_rooms', [JSON.stringify(rooms)]);
        }
        notifyAndroid('lobby', n);
        break;
      }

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
    if (!isPing && (!playerName || isGuestName(playerName))) {
      var unifiedInit = getUnifiedLocalNick('');
      if (unifiedInit) {
        playerName = unifiedInit;
        if (window.STEngine && typeof window.STEngine.setEnginePlayerName === 'function') {
          window.STEngine.setEnginePlayerName(unifiedInit);
        }
      }
    }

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

  ensureObserverStatsTimer();
  window.WebSocket = ShimmedWebSocket;
  window.__STMockReady = true;
})();
