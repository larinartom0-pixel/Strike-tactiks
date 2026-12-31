/**
 * WebRTC P2P & Room Signaling client for Strike Tactics.
 * Connects to Universal Multi-Game WebRTC P2P & Storage Server (v2.1.0):
 *   https://larinarten.pythonanywhere.com
 * Game ID: "strike-tactics"
 *
 * Protocol:
 * - Joining peer sends SDP offers to existing peers returned in /join.
 * - Existing peers answer incoming offers.
 * - Ordered RTCDataChannel('st-game') carries JSON Strike Tactics packets.
 * - Automatic fallback relay via /signal/send (type: "st_relay") while DC connects.
 */
(function () {
  'use strict';

  var SERVER_URL = 'https://larinarten.pythonanywhere.com';
  var GAME_ID = 'strike-tactics';
  var CLIENT_VERSION = '1.0.0';
  var ICE_CONFIG = {
    iceTransportPolicy: 'all',
    iceCandidatePoolSize: 2,
    iceServers: [
      { urls: 'stun:stun.relay.metered.ca:80' },
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'stun:stun.cloudflare.com:3478' },
      {
        urls: 'turn:global.relay.metered.ca:80',
        username: 'f88a3cdb07868c06b5c55a90',
        credential: 'HBkySFXjaWEq6NYz'
      },
      {
        urls: 'turn:global.relay.metered.ca:80?transport=tcp',
        username: 'f88a3cdb07868c06b5c55a90',
        credential: 'HBkySFXjaWEq6NYz'
      },
      {
        urls: 'turn:global.relay.metered.ca:443',
        username: 'f88a3cdb07868c06b5c55a90',
        credential: 'HBkySFXjaWEq6NYz'
      },
      {
        urls: 'turns:global.relay.metered.ca:443?transport=tcp',
        username: 'f88a3cdb07868c06b5c55a90',
        credential: 'HBkySFXjaWEq6NYz'
      }
    ]
  };

  var ID_KEY = 'st_p2p_player_id';
  var NAME_KEY = 'st_p2p_player_name';

  function emitLog(lvl, msg) {
    try {
      if (window.__STLog) window.__STLog(lvl, '[P2P] ' + msg);
    } catch (e) {}
  }

  function makeId() {
    var rnd = Math.random().toString(36).slice(2, 8);
    return 'p_' + Date.now().toString(36) + '_' + rnd;
  }

  function getOrCreatePlayerId() {
    try {
      var id = localStorage.getItem(ID_KEY);
      if (id && id.length >= 4) return id;
      id = makeId();
      localStorage.setItem(ID_KEY, id);
      return id;
    } catch (e) {
      return makeId();
    }
  }

  function getPlayerName() {
    try {
      var saved = (localStorage.getItem(NAME_KEY) || '').trim();
      if (saved) return saved.slice(0, 20);
    } catch (e) {}
    return 'Player_' + getOrCreatePlayerId().slice(-4).toUpperCase();
  }

  function setPlayerName(name) {
    var clean = String(name || '').replace(/[<>"'&\r\n\t]/g, '').trim().slice(0, 20);
    if (!clean) clean = 'Player_' + getOrCreatePlayerId().slice(-4).toUpperCase();
    try { localStorage.setItem(NAME_KEY, clean); } catch (e) {}
    playerName = clean;
    notifyListeners();
    return clean;
  }

  var playerId = getOrCreatePlayerId();
  var playerName = getPlayerName();

  // Room & WebRTC state
  var activeRoom = null; // { id, name, hostId, maxPlayers, meta }
  var isHostFlag = false;
  var peers = {}; // peerId -> { id, name, meta, pc, dc, connected, pendingIce: [] }
  var pollTimer = null;
  var heartbeatTimer = null;
  var listeners = [];
  var messageHandler = null;
  var peerJoinHandler = null;
  var peerLeaveHandler = null;
  var serverOnline = null;
  var statusText = 'Idle';
  var pollInFlight = false;
  var joiningRoomId = null;
  var joiningPromise = null;
  var inMatchFlag = false;
  var presenceTimer = null;
  var pingTimer = null;
  var sweepTimer = null;
  var bgLeaveTimer = null;
  var lastHostSeenAt = Date.now();
  var lastPollOkAt = Date.now();
  var pollFailCount = 0;
  var hostOfflineFlag = false;
  var subHostId = null;
  var hostEpoch = 1;
  var hostConnHandler = null;
  var subHostHandler = null;
  var hostRejoinHandler = null;
  var hostResyncHandler = null;
  var lastWarnAt = {};
  var LOBBY_TIMEOUT_MS = 10000;
  var MATCH_TIMEOUT_MS = 30000;
  var LOBBY_PRESENCE_FILE = 'lobby_presence.json';
  var LOBBY_PRESENCE_TTL_MS = 25000;

  function isDeviceOffline() {
    return typeof navigator !== 'undefined' && navigator.onLine === false;
  }

  function hasRemotePeers() {
    return Object.keys(peers).length > 0;
  }

  function emitThrottledWarn(key, msg, minIntervalMs) {
    if (isDeviceOffline()) return;
    var now = Date.now();
    var interval = minIntervalMs || 15000;
    if (lastWarnAt[key] && (now - lastWarnAt[key]) < interval) return;
    lastWarnAt[key] = now;
    emitLog('WARN', msg);
  }

  function presenceFileName(rid) {
    return 'hb_' + String(rid || '').replace(/[^a-zA-Z0-9_-]/g, '') + '.json';
  }

  function hashStr(str) {
    var h = 2166136261;
    var s = String(str || '');
    for (var i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return Math.abs(h);
  }

  function notifyListeners() {
    var snap = getSnapshot();
    listeners.slice().forEach(function (fn) {
      try { fn(snap); } catch (e) {}
    });
  }

  function getSnapshot() {
    var peerList = Object.keys(peers).map(function (id) {
      var p = peers[id];
      return { id: p.id, name: p.name, connected: !!p.connected, dcOpen: !!(p.dc && p.dc.readyState === 'open') };
    });
    return {
      active: !!activeRoom,
      isHost: isHostFlag,
      playerId: playerId,
      playerName: playerName,
      room: activeRoom ? {
        id: activeRoom.id,
        name: activeRoom.name,
        hostId: activeRoom.hostId,
        maxPlayers: activeRoom.maxPlayers
      } : null,
      peers: peerList,
      connectedCount: peerList.filter(function (p) { return p.connected || p.dcOpen; }).length,
      serverOnline: serverOnline,
      statusText: statusText
    };
  }

  function apiGet(path) {
    if (isDeviceOffline()) {
      var offErr = new Error('Offline');
      offErr.offline = true;
      return Promise.reject(offErr);
    }
    var sep = path.indexOf('?') === -1 ? '?' : '&';
    var url = SERVER_URL + path + sep + 'gameId=' + encodeURIComponent(GAME_ID);
    return fetch(url, { method: 'GET', cache: 'no-store', credentials: 'omit' }).then(function (r) {
      return r.json().then(function (data) {
        if (!r.ok) throw new Error((data && data.error) || ('HTTP ' + r.status));
        return data;
      });
    });
  }

  function apiPost(path, body) {
    if (isDeviceOffline()) {
      var offErr = new Error('Offline');
      offErr.offline = true;
      return Promise.reject(offErr);
    }
    var sep = path.indexOf('?') === -1 ? '?' : '&';
    var url = SERVER_URL + path + sep + 'gameId=' + encodeURIComponent(GAME_ID);
    var payload = Object.assign({ gameId: GAME_ID }, body || {});
    return fetch(url, {
      method: 'POST',
      credentials: 'omit',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    }).then(function (r) {
      return r.json().then(function (data) {
        if (!r.ok) throw new Error((data && data.error) || ('HTTP ' + r.status));
        return data;
      });
    });
  }

  function sendSignal(targetId, type, payload, keepalive) {
    if (!activeRoom || !targetId || isDeviceOffline()) return Promise.resolve(false);
    var url = SERVER_URL + '/api/rooms/' + encodeURIComponent(activeRoom.id) + '/signal/send?gameId=' + encodeURIComponent(GAME_ID);
    var body = JSON.stringify({
      gameId: GAME_ID,
      senderId: playerId,
      targetId: targetId,
      type: type,
      payload: payload
    });
    return fetch(url, {
      method: 'POST',
      credentials: 'omit',
      keepalive: !!keepalive,
      headers: { 'Content-Type': 'application/json' },
      body: body
    }).then(function (r) {
      if (!r.ok) {
        if (!keepalive) {
          emitThrottledWarn('sig_http_' + type, 'signal/send HTTP ' + r.status + ' (' + type + ')', 15000);
        }
        return false;
      }
      return true;
    }).catch(function (err) {
      if (!keepalive) {
        emitThrottledWarn('sig_err_' + type, 'signal/send failed (' + type + '): ' + (err && err.message ? err.message : err), 15000);
      }
      return false;
    });
  }

  function writeFile(fileName, obj) {
    if (isDeviceOffline()) return Promise.resolve();
    return apiPost('/api/files/write', {
      fileName: fileName,
      content: JSON.stringify(obj),
      mode: 'overwrite'
    }).catch(function () {});
  }

  function parseFilePayload(text) {
    if (!text) return null;
    var parsed = text;
    if (typeof text === 'string') {
      try { parsed = JSON.parse(text); } catch (e) { return null; }
    }
    if (!parsed || typeof parsed !== 'object') return null;
    if (parsed.content !== undefined) {
      if (typeof parsed.content === 'string') {
        try { return JSON.parse(parsed.content); } catch (e) { return null; }
      }
      if (parsed.content && typeof parsed.content === 'object') return parsed.content;
    }
    if (parsed.data !== undefined) {
      if (typeof parsed.data === 'string') {
        try { return JSON.parse(parsed.data); } catch (e) { return null; }
      }
      if (parsed.data && typeof parsed.data === 'object') return parsed.data;
    }
    return parsed;
  }

  function readFile(fileName) {
    if (isDeviceOffline()) return Promise.resolve(null);
    var url = SERVER_URL + '/api/files/' + encodeURIComponent(fileName) + '?gameId=' + encodeURIComponent(GAME_ID);
    return fetch(url, { method: 'GET', cache: 'no-store', credentials: 'omit' })
      .then(function (r) {
        if (!r.ok) return null;
        return r.text().then(parseFilePayload);
      })
      .then(function (res) {
        if (res) return res;
        if (isDeviceOffline()) return null;
        return apiPost('/api/files/read', { fileName: fileName })
          .then(parseFilePayload)
          .catch(function () { return null; });
      })
      .catch(function () {
        if (isDeviceOffline()) return null;
        return apiPost('/api/files/read', { fileName: fileName })
          .then(parseFilePayload)
          .catch(function () { return null; });
      });
  }

  function deleteFile(fileName, keepalive) {
    if (isDeviceOffline()) return Promise.resolve();
    var url = SERVER_URL + '/api/files/delete?gameId=' + encodeURIComponent(GAME_ID);
    return fetch(url, {
      method: 'POST',
      credentials: 'omit',
      keepalive: !!keepalive,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ gameId: GAME_ID, fileName: fileName })
    }).catch(function () {});
  }

  function readLobbyPresence() {
    if (isDeviceOffline()) return Promise.resolve({});
    return readFile(LOBBY_PRESENCE_FILE).then(function (data) {
      if (!data || typeof data !== 'object' || Array.isArray(data)) return {};
      var now = Date.now();
      var fresh = {};
      Object.keys(data).forEach(function (id) {
        var entry = data[id];
        if (!entry || typeof entry !== 'object') return;
        if (typeof entry.ts !== 'number' || (now - entry.ts) > LOBBY_PRESENCE_TTL_MS) return;
        if (!entry.name) return;
        fresh[id] = entry;
      });
      return fresh;
    }).catch(function () { return {}; });
  }

  function heartbeatLobbyPresence() {
    if (isDeviceOffline()) return Promise.resolve({});
    if (typeof document !== 'undefined' && document.hidden) return Promise.resolve({});
    return readLobbyPresence().then(function (map) {
      var next = map && typeof map === 'object' ? map : {};
      next[playerId] = {
        name: playerName,
        ts: Date.now(),
        status: 'lobby'
      };
      return writeFile(LOBBY_PRESENCE_FILE, next).then(function () { return next; });
    }).catch(function () { return {}; });
  }

  function updatePresence() {
    if (!activeRoom || !isHostFlag || isDeviceOffline()) return;
    if (!inMatchFlag && typeof document !== 'undefined' && document.hidden) return;
    writeFile(presenceFileName(activeRoom.id), {
      ts: Date.now(),
      inMatch: !!inMatchFlag,
      hostId: playerId
    });
  }

  function clearPeerTimers(p) {
    if (!p) return;
    if (p.relayFlushTimer) { clearTimeout(p.relayFlushTimer); p.relayFlushTimer = null; }
    if (p.connectFallbackTimer) { clearTimeout(p.connectFallbackTimer); p.connectFallbackTimer = null; }
  }

  function cleanupPeer(peerId) {
    var p = peers[peerId];
    if (!p) return;
    delete peers[peerId];
    clearPeerTimers(p);
    p.relayQueue = [];
    try { if (p.dc) p.dc.close(); } catch (e) {}
    try { if (p.pc) p.pc.close(); } catch (e) {}
    emitLog('INFO', 'Peer disconnected: ' + (p.name || peerId));
    if (typeof peerLeaveHandler === 'function') {
      try { peerLeaveHandler(peerId, p.name); } catch (e) {}
    }
    notifyListeners();
  }

  function attachDataChannel(peer, dc) {
    peer.dc = dc;
    dc.onopen = function () {
      peer.connected = true;
      peer.relayOnly = false;
      if (peer.connectFallbackTimer) { clearTimeout(peer.connectFallbackTimer); peer.connectFallbackTimer = null; }
      emitLog('INFO', 'DataChannel OPEN with ' + (peer.name || peer.id));
      statusText = 'Connected (' + (Object.keys(peers).length + 1) + ' in room)';
      // Drain any queued relay packets directly over the newly opened DataChannel
      if (Array.isArray(peer.relayQueue) && peer.relayQueue.length > 0) {
        var queued = peer.relayQueue.splice(0, peer.relayQueue.length);
        if (peer.relayFlushTimer) { clearTimeout(peer.relayFlushTimer); peer.relayFlushTimer = null; }
        for (var qi = 0; qi < queued.length; qi++) {
          try { dc.send(JSON.stringify(queued[qi])); } catch (e) {}
        }
      }
      notifyListeners();
      // Announce identity over fresh DC
      try {
        dc.send(JSON.stringify({ __st_p2p_hello: true, id: playerId, name: playerName }));
      } catch (e) {}
      if (typeof peerJoinHandler === 'function') {
        try { peerJoinHandler(peer.id, peer.name); } catch (e) {}
      }
    };
    dc.onclose = function () {
      peer.connected = false;
      notifyListeners();
    };
    dc.onerror = function (err) {
      emitLog('WARN', 'DataChannel error with ' + peer.id + ': ' + (err && err.message ? err.message : 'err'));
    };
    dc.onmessage = function (ev) {
      handleIncomingRaw(peer.id, peer.name, ev.data);
    };
  }

  function handleIncomingRaw(fromId, fromName, raw) {
    var msg = null;
    try {
      msg = typeof raw === 'string' ? JSON.parse(raw) : raw;
    } catch (e) {
      return;
    }
    if (!msg || typeof msg !== 'object') return;
    var now = Date.now();
    if (peers[fromId]) {
      peers[fromId].lastSeenAt = now;
      peers[fromId].connected = true;
    }
    if (activeRoom && fromId === activeRoom.hostId) {
      lastHostSeenAt = now;
      if (subHostId && !isHostFlag) {
        subHostId = null;
        if (typeof subHostHandler === 'function') {
          try { subHostHandler(null, null, false); } catch (e) {}
        }
      }
    }
    if (msg.__st_p2p_ping) {
      return;
    }
    if (msg.__st_p2p_leave) {
      emitLog('INFO', 'Peer left explicitly: ' + (msg.name || fromName || fromId));
      cleanupPeer(fromId);
      return;
    }
    if (msg.__st_host_rejoin) {
      emitLog('INFO', 'Original host reconnected: ' + (msg.name || fromName || fromId));
      if (activeRoom && fromId === activeRoom.hostId) {
        lastHostSeenAt = now;
        var wasSub = (subHostId === playerId);
        subHostId = null;
        if (typeof hostRejoinHandler === 'function') {
          try { hostRejoinHandler(fromId, msg.name || fromName || fromId, wasSub); } catch (e) {}
        }
        if (typeof subHostHandler === 'function') {
          try { subHostHandler(null, null, false); } catch (e) {}
        }
      }
      return;
    }
    if (msg.__st_host_resync) {
      if (isHostFlag && typeof hostResyncHandler === 'function') {
        try { hostResyncHandler(fromId, msg.payload || null); } catch (e) {}
      }
      return;
    }
    if (msg.__st_p2p_hello) {
      var p = peers[fromId];
      var resolvedName = (msg.name ? String(msg.name).slice(0, 20) : '') || (p && p.name) || fromName || fromId;
      if (p) {
        p.name = resolvedName;
        p.connected = true;
        p.lastSeenAt = now;
      }
      if (isHostFlag && typeof peerJoinHandler === 'function') {
        try { peerJoinHandler(fromId, resolvedName); } catch (e) {}
      }
      notifyListeners();
      return;
    }
    if (typeof messageHandler === 'function') {
      try { messageHandler(fromId, fromName || (peers[fromId] && peers[fromId].name) || fromId, msg); } catch (e) {
        emitLog('ERR', 'messageHandler error: ' + (e && e.message ? e.message : e));
      }
    }
  }

  function ensurePeer(peerId, peerName, initiateOffer) {
    if (!peerId || peerId === playerId) return null;
    var existing = peers[peerId];
    if (existing && existing.pc && existing.pc.connectionState !== 'failed' && existing.pc.connectionState !== 'closed') {
      if (peerName && !existing.name) existing.name = peerName;
      return existing;
    }
    if (existing && existing.pc) {
      try { existing.pc.onconnectionstatechange = null; } catch (e) {}
      try { if (existing.dc) existing.dc.close(); } catch (e) {}
      try { existing.pc.close(); } catch (e) {}
      existing.pc = null;
      existing.dc = null;
    }

    if (typeof RTCPeerConnection === 'undefined') {
      emitLog('WARN', 'RTCPeerConnection unavailable; using signal relay fallback');
      var fallbackPeer = existing || { id: peerId, name: peerName || peerId, pc: null, dc: null, connected: true, relayOnly: true, pendingIce: [] };
      fallbackPeer.connected = true;
      fallbackPeer.relayOnly = true;
      if (peerName) fallbackPeer.name = peerName;
      peers[peerId] = fallbackPeer;
      if (typeof peerJoinHandler === 'function') {
        try { peerJoinHandler(peerId, fallbackPeer.name); } catch (e) {}
      }
      notifyListeners();
      return fallbackPeer;
    }

    var pc = new RTCPeerConnection(ICE_CONFIG);
    var peer = existing || {
      id: peerId,
      name: peerName || peerId,
      pc: null,
      dc: null,
      connected: false,
      relayOnly: false,
      pendingIce: []
    };
    peer.pc = pc;
    peer.dc = null;
    peer.relayOnly = false;
    if (!Array.isArray(peer.relayQueue)) peer.relayQueue = [];
    if (peer.connectFallbackTimer) { clearTimeout(peer.connectFallbackTimer); peer.connectFallbackTimer = null; }
    if (peerName) peer.name = peerName;
    if (!Array.isArray(peer.pendingIce)) peer.pendingIce = [];
    peers[peerId] = peer;

    // Activate relay fallback cleanly after 8.5s if direct/TURN ICE is still connecting (do NOT close pc yet in case it succeeds later)
    peer.connectFallbackTimer = setTimeout(function () {
      peer.connectFallbackTimer = null;
      if (peers[peerId] === peer && (!peer.dc || peer.dc.readyState !== 'open') && !peer.relayOnly) {
        peer.relayOnly = true;
        peer.connected = true;
        emitLog('INFO', 'WebRTC slow for ' + (peer.name || peerId) + ' — using server relay');
        flushPeerRelay(peerId, true);
        notifyListeners();
      }
    }, 8500);

    pc.onicecandidate = function (ev) {
      if (ev.candidate) {
        sendSignal(peerId, 'ice', ev.candidate.toJSON ? ev.candidate.toJSON() : ev.candidate);
      }
    };

    pc.onconnectionstatechange = function () {
      var st = pc.connectionState;
      emitLog('INFO', 'WebRTC ' + (peer.name || peerId) + ' -> ' + st);
      if (st === 'connected') {
        peer.connected = true;
        peer.relayOnly = false;
        if (peer.connectFallbackTimer) { clearTimeout(peer.connectFallbackTimer); peer.connectFallbackTimer = null; }
        if (typeof pc.getStats === 'function') {
          pc.getStats().then(function (stats) {
            var selectedPair = null;
            stats.forEach(function (report) {
              if (report.type === 'candidate-pair' && report.state === 'succeeded' && (report.nominated || !selectedPair)) {
                selectedPair = report;
              }
            });
            if (selectedPair) {
              var localCand = stats.get(selectedPair.localCandidateId);
              var remoteCand = stats.get(selectedPair.remoteCandidateId);
              var lType = (localCand && localCand.candidateType) || '?';
              var rType = (remoteCand && remoteCand.candidateType) || '?';
              var proto = (localCand && localCand.protocol) || '?';
              emitLog('INFO', 'WebRTC path ' + (peer.name || peerId) + ': ' + lType + ' <-> ' + rType + ' (' + proto + ')');
            }
          }).catch(function () {});
        }
      } else if (st === 'failed') {
        // Keep peer connected via PythonAnywhere signaling relay on strict mobile NAT
        emitLog('INFO', 'WebRTC direct failed for ' + (peer.name || peerId) + ' — using server relay');
        if (peer.connectFallbackTimer) { clearTimeout(peer.connectFallbackTimer); peer.connectFallbackTimer = null; }
        try { if (peer.dc) peer.dc.close(); } catch (e) {}
        try { if (peer.pc) peer.pc.close(); } catch (e) {}
        peer.dc = null;
        peer.pc = null;
        peer.relayOnly = true;
        peer.connected = true;
        flushPeerRelay(peerId, true);
      } else if (st === 'closed') {
        if (!peer.relayOnly) {
          cleanupPeer(peerId);
        }
        return;
      }
      notifyListeners();
    };

    if (initiateOffer) {
      var dc = pc.createDataChannel('st-game', { ordered: true });
      attachDataChannel(peer, dc);
      pc.createOffer()
        .then(function (offer) { return pc.setLocalDescription(offer); })
        .then(function () {
          return sendSignal(peerId, 'offer', { sdp: pc.localDescription.sdp, type: pc.localDescription.type, name: playerName });
        })
        .catch(function (err) {
          emitLog('ERR', 'Offer failed: ' + (err && err.message ? err.message : err));
        });
    } else {
      pc.ondatachannel = function (ev) {
        if (ev && ev.channel) attachDataChannel(peer, ev.channel);
      };
    }

    notifyListeners();
    return peer;
  }

  function flushPendingIce(peer) {
    if (!peer || !peer.pc || !peer.pc.remoteDescription) return;
    while (peer.pendingIce.length > 0) {
      var cand = peer.pendingIce.shift();
      peer.pc.addIceCandidate(new RTCIceCandidate(cand)).catch(function () {});
    }
  }

  function handleSignal(sig) {
    if (!sig || !sig.senderId || sig.senderId === playerId) return;
    var sid = sig.senderId;
    var sType = sig.type;
    var pl = sig.payload || {};

    if (sType === 'st_relay') {
      if (!peers[sid]) {
        peers[sid] = { id: sid, name: pl.fromName || sid, pc: null, dc: null, connected: true, relayOnly: true, pendingIce: [], relayQueue: [] };
        notifyListeners();
      }
      handleIncomingRaw(sid, pl.fromName || peers[sid].name, pl.data);
      return;
    }

    if (sType === 'st_relay_batch') {
      if (!peers[sid]) {
        peers[sid] = { id: sid, name: pl.fromName || sid, pc: null, dc: null, connected: true, relayOnly: true, pendingIce: [], relayQueue: [] };
        notifyListeners();
      }
      var items = Array.isArray(pl.items) ? pl.items : [];
      var pName = pl.fromName || peers[sid].name;
      for (var bi = 0; bi < items.length; bi++) {
        handleIncomingRaw(sid, pName, items[bi]);
      }
      return;
    }

    if (sType === 'offer') {
      var existingOfferPeer = peers[sid];
      if (existingOfferPeer && existingOfferPeer.pc && existingOfferPeer.pc.signalingState !== 'stable') {
        try { existingOfferPeer.pc.onconnectionstatechange = null; } catch (e) {}
        try { existingOfferPeer.pc.close(); } catch (e) {}
        existingOfferPeer.pc = null;
        existingOfferPeer.dc = null;
      }
      var peer = ensurePeer(sid, pl.name || sid, false);
      if (!peer || !peer.pc) return;
      peer.pc.setRemoteDescription(new RTCSessionDescription({ type: 'offer', sdp: pl.sdp }))
        .then(function () {
          flushPendingIce(peer);
          return peer.pc.createAnswer();
        })
        .then(function (ans) { return peer.pc.setLocalDescription(ans); })
        .then(function () {
          return sendSignal(sid, 'answer', { sdp: peer.pc.localDescription.sdp, type: peer.pc.localDescription.type, name: playerName });
        })
        .catch(function (err) {
          emitLog('ERR', 'Answer failed: ' + (err && err.message ? err.message : err));
        });
      return;
    }

    if (sType === 'answer') {
      var ap = peers[sid];
      if (!ap || !ap.pc) return;
      if (pl.name) ap.name = pl.name;
      ap.pc.setRemoteDescription(new RTCSessionDescription({ type: 'answer', sdp: pl.sdp }))
        .then(function () { flushPendingIce(ap); })
        .catch(function (err) {
          emitLog('ERR', 'setRemoteDescription(answer) failed: ' + (err && err.message ? err.message : err));
        });
      return;
    }

    if (sType === 'ice') {
      var ip = peers[sid] || ensurePeer(sid, sid, false);
      if (!ip || !ip.pc) return;
      if (ip.pc.remoteDescription) {
        ip.pc.addIceCandidate(new RTCIceCandidate(pl)).catch(function () {});
      } else {
        ip.pendingIce.push(pl);
      }
    }
  }

  function pollSignalsOnce() {
    if (!activeRoom || pollInFlight || isDeviceOffline()) return;
    pollInFlight = true;
    apiGet('/api/rooms/' + encodeURIComponent(activeRoom.id) + '/signal/poll/' + encodeURIComponent(playerId))
      .then(function (arr) {
        serverOnline = true;
        lastPollOkAt = Date.now();
        pollFailCount = 0;
        if (isHostFlag && hostOfflineFlag) {
          hostOfflineFlag = false;
          emitLog('INFO', 'Host connection restored');
          if (typeof hostConnHandler === 'function') {
            try { hostConnHandler(true); } catch (e) {}
          }
          broadcast({ __st_host_rejoin: true, id: playerId, name: playerName });
        }
        if (Array.isArray(arr)) {
          arr.forEach(handleSignal);
        }
      })
      .catch(function () {
        pollFailCount++;
        if (isHostFlag && inMatchFlag && hasRemotePeers() && !hostOfflineFlag &&
            (isDeviceOffline() ||
              pollFailCount >= 3 || (Date.now() - lastPollOkAt) > 6000)) {
          hostOfflineFlag = true;
          emitLog('WARN', 'Host connection lost during match — pausing');
          if (typeof hostConnHandler === 'function') {
            try { hostConnHandler(false); } catch (e) {}
          }
        }
      })
      .finally(function () {
        pollInFlight = false;
      });
  }

  function electSubHost() {
    if (!activeRoom) return;
    var candidates = [playerId];
    Object.keys(peers).forEach(function (pid) {
      if (pid && pid !== activeRoom.hostId && candidates.indexOf(pid) === -1) {
        candidates.push(pid);
      }
    });
    candidates.sort();
    if (candidates.length === 0) return;
    var chosenId = candidates[hashStr(activeRoom.id + ':' + hostEpoch) % candidates.length];
    hostEpoch++;
    subHostId = chosenId;
    var chosenName = (chosenId === playerId) ? playerName : ((peers[chosenId] && peers[chosenId].name) || chosenId);
    emitLog('WARN', 'Host silent >30s — temporary sub-host: ' + chosenName);
    if (typeof subHostHandler === 'function') {
      try { subHostHandler(chosenId, chosenName, chosenId === playerId); } catch (e) {}
    }
  }

  function runHeartbeatTick() {
    if (!activeRoom) return;
    var pingMsg = { __st_p2p_ping: true, id: playerId, name: playerName, inMatch: !!inMatchFlag };
    if (isHostFlag) {
      broadcast(pingMsg);
    } else if (activeRoom.hostId && activeRoom.hostId !== playerId) {
      sendToPeer(activeRoom.hostId, pingMsg);
      if (subHostId && subHostId !== playerId && peers[subHostId]) {
        sendToPeer(subHostId, pingMsg);
      }
    }
  }

  function runSweepTick() {
    if (!activeRoom) return;
    var now = Date.now();
    var timeout = inMatchFlag ? MATCH_TIMEOUT_MS : LOBBY_TIMEOUT_MS;
    if (isHostFlag) {
      Object.keys(peers).forEach(function (pid) {
        var p = peers[pid];
        if (!p) return;
        if (typeof p.lastSeenAt !== 'number') { p.lastSeenAt = now; return; }
        if (now - p.lastSeenAt > timeout) {
          emitLog('INFO', 'Peer timed out (' + Math.round(timeout / 1000) + 's): ' + (p.name || pid));
          cleanupPeer(pid);
        }
      });
    } else if (inMatchFlag && !subHostId && (now - lastHostSeenAt) > MATCH_TIMEOUT_MS) {
      electSubHost();
    }
  }

  function isRelayNeeded() {
    var ids = Object.keys(peers);
    if (ids.length === 0) return false;
    for (var i = 0; i < ids.length; i++) {
      var p = peers[ids[i]];
      if (!p || !p.dc || p.dc.readyState !== 'open') return true;
    }
    return false;
  }

  function scheduleNextPoll() {
    if (!activeRoom) return;
    if (pollTimer) { clearTimeout(pollTimer); pollTimer = null; }
    var soloOffline = isHostFlag && inMatchFlag && !hasRemotePeers() && (isDeviceOffline() || pollFailCount >= 2);
    var delay = soloOffline
      ? 15000
      : ((isDeviceOffline() || pollFailCount >= 2)
        ? 3000
        : (isRelayNeeded() ? 550 : 1100));
    pollTimer = setTimeout(function () {
      pollTimer = null;
      pollSignalsOnce();
      scheduleNextPoll();
    }, delay);
  }

  function startLoops() {
    stopLoops();
    lastPollOkAt = Date.now();
    lastHostSeenAt = Date.now();
    pollFailCount = 0;
    hostOfflineFlag = false;
    subHostId = null;

    pollSignalsOnce();
    scheduleNextPoll();

    heartbeatTimer = setInterval(function () {
      if (!activeRoom) return;
      apiPost('/api/rooms/' + encodeURIComponent(activeRoom.id) + '/heartbeat', {
        playerId: playerId
      }).catch(function () {});
    }, 18000);

    var pingInterval = inMatchFlag ? 6000 : 3000;
    pingTimer = setInterval(runHeartbeatTick, pingInterval);
    setTimeout(runHeartbeatTick, 800);

    var presInterval = inMatchFlag ? 8000 : 4000;
    if (isHostFlag) {
      updatePresence();
      presenceTimer = setInterval(updatePresence, presInterval);
    }

    sweepTimer = setInterval(runSweepTick, 2500);
  }

  function stopLoops() {
    if (pollTimer) { clearTimeout(pollTimer); pollTimer = null; }
    if (heartbeatTimer) { clearInterval(heartbeatTimer); heartbeatTimer = null; }
    if (pingTimer) { clearInterval(pingTimer); pingTimer = null; }
    if (presenceTimer) { clearInterval(presenceTimer); presenceTimer = null; }
    if (sweepTimer) { clearInterval(sweepTimer); sweepTimer = null; }
    if (bgLeaveTimer) { clearTimeout(bgLeaveTimer); bgLeaveTimer = null; }
    pollInFlight = false;
  }

  function isCriticalRelayMsg(obj) {
    if (!obj || typeof obj !== 'object') return false;
    if (obj.__st_p2p_ping) return false;
    if (obj.n === '003' || obj.n === 'move_from_server' || obj.n === 'eco_stats' || obj.n === 'eco_stats_from_server') {
      return false;
    }
    return true;
  }

  var syncStats = { dcSent: 0, relaySent: 0, relayMerged: 0, relayDropFail: 0, lastLogAt: 0 };

  function logSyncStatsMaybe(peer) {
    var now = Date.now();
    if (!inMatchFlag || now - syncStats.lastLogAt < 10000) return;
    syncStats.lastLogAt = now;
    if (syncStats.dcSent + syncStats.relaySent + syncStats.relayDropFail === 0) return;
    var mode = (peer && peer.dc && peer.dc.readyState === 'open') ? 'DC' : 'RELAY';
    emitLog('NET', 'Sync(' + mode + '): dc=' + syncStats.dcSent + ' relay=' + syncStats.relaySent + ' merged=' + syncStats.relayMerged + ' fail=' + syncStats.relayDropFail);
    syncStats.dcSent = 0;
    syncStats.relaySent = 0;
    syncStats.relayMerged = 0;
    syncStats.relayDropFail = 0;
  }

  function mergeMovePackets(olderObj, newerObj) {
    try {
      if (!olderObj || !newerObj || !olderObj.params || !newerObj.params) return newerObj;
      var oldStr = olderObj.params[0];
      var newStr = newerObj.params[0];
      if (!oldStr || !newStr || typeof oldStr !== 'string' || typeof newStr !== 'string') return newerObj;
      var oldP = JSON.parse(oldStr);
      var newP = JSON.parse(newStr);
      if (!oldP || !newP || typeof oldP !== 'object' || typeof newP !== 'object') return newerObj;

      var byUid = {};
      var order = [];
      if (Array.isArray(oldP.units)) {
        for (var i = 0; i < oldP.units.length; i++) {
          var ou = oldP.units[i];
          if (!ou || typeof ou !== 'object') continue;
          var ouid = ou[0];
          if (ouid === undefined || ouid === null) continue;
          var copy = {};
          for (var ok in ou) {
            if (Object.prototype.hasOwnProperty.call(ou, ok)) copy[ok] = ou[ok];
          }
          byUid[ouid] = copy;
          order.push(ouid);
        }
      }
      if (Array.isArray(newP.units)) {
        for (var j = 0; j < newP.units.length; j++) {
          var nu = newP.units[j];
          if (!nu || typeof nu !== 'object') continue;
          var nuid = nu[0];
          if (nuid === undefined || nuid === null) continue;
          if (!byUid[nuid]) {
            byUid[nuid] = nu;
            order.push(nuid);
          } else {
            var target = byUid[nuid];
            for (var nk in nu) {
              if (Object.prototype.hasOwnProperty.call(nu, nk) && nu[nk] !== undefined) {
                if (nk === '1' && Array.isArray(target[nk]) && Array.isArray(nu[nk])) {
                  target[nk] = target[nk].concat(nu[nk]);
                } else {
                  target[nk] = nu[nk];
                }
              }
            }
          }
        }
      }
      var mergedUnits = [];
      for (var k = 0; k < order.length; k++) {
        mergedUnits.push(byUid[order[k]]);
      }
      var mergedDamage = [];
      if (Array.isArray(oldP.damageDone) && oldP.damageDone.length) mergedDamage = mergedDamage.concat(oldP.damageDone);
      if (Array.isArray(newP.damageDone) && newP.damageDone.length) mergedDamage = mergedDamage.concat(newP.damageDone);
      var merged = {
        units: mergedUnits,
        damageDone: mergedDamage,
        meta: newP.meta !== undefined ? newP.meta : oldP.meta
      };
      var nextParams = newerObj.params.slice();
      nextParams[0] = JSON.stringify(merged);
      var out = {};
      for (var pk in newerObj) {
        if (Object.prototype.hasOwnProperty.call(newerObj, pk)) out[pk] = newerObj[pk];
      }
      out.params = nextParams;
      syncStats.relayMerged++;
      return out;
    } catch (e) {
      return newerObj;
    }
  }

  function enqueueRelayMsg(peer, obj) {
    if (!Array.isArray(peer.relayQueue)) peer.relayQueue = [];
    if (obj && obj.__st_p2p_ping) {
      // Never stack duplicate pings in relay queue
      for (var i = 0; i < peer.relayQueue.length; i++) {
        if (peer.relayQueue[i] && peer.relayQueue[i].__st_p2p_ping) return;
      }
    } else if (obj && (obj.n === 'eco_stats' || obj.n === 'eco_stats_from_server')) {
      // Coalesce eco stats to latest only
      for (var j = peer.relayQueue.length - 1; j >= 0; j--) {
        var em = peer.relayQueue[j];
        if (em && em.n === obj.n) peer.relayQueue.splice(j, 1);
      }
    } else if (obj && (obj.n === '003' || obj.n === 'move_from_server')) {
      // Merge delta-compressed move packets by unit UID so no path/build/pos delta is ever lost on relay
      for (var m = peer.relayQueue.length - 1; m >= 0; m--) {
        var mm = peer.relayQueue[m];
        if (mm && mm.n === obj.n) {
          peer.relayQueue[m] = mergeMovePackets(mm, obj);
          return;
        }
      }
    }
    peer.relayQueue.push(obj);
  }

  function flushPeerRelay(peerId, forceImmediate) {
    var p = peers[peerId];
    if (!p || !activeRoom) return;
    if (!Array.isArray(p.relayQueue) || p.relayQueue.length === 0) return;
    if (p.dc && p.dc.readyState === 'open') {
      var directItems = p.relayQueue.splice(0, p.relayQueue.length);
      for (var di = 0; di < directItems.length; di++) {
        try {
          p.dc.send(JSON.stringify(directItems[di]));
          if (directItems[di] && (directItems[di].n === 'move_from_server' || directItems[di].n === '003')) {
            syncStats.dcSent++;
          }
        } catch (e) {}
      }
      logSyncStatsMaybe(p);
      return;
    }
    if (p.relayInFlight) return;
    var hasCritical = p.relayQueue.some(isCriticalRelayMsg);
    if (!forceImmediate && !hasCritical) {
      var elapsed = Date.now() - (p.lastRelaySentAt || 0);
      if (elapsed < 220) {
        if (!p.relayFlushTimer) {
          p.relayFlushTimer = setTimeout(function () {
            p.relayFlushTimer = null;
            flushPeerRelay(peerId, true);
          }, Math.max(40, 220 - elapsed));
        }
        return;
      }
    }
    if (p.relayFlushTimer) { clearTimeout(p.relayFlushTimer); p.relayFlushTimer = null; }
    var batch = p.relayQueue.splice(0, Math.min(24, p.relayQueue.length));
    var hadMove = false;
    for (var bi = 0; bi < batch.length; bi++) {
      if (batch[bi] && (batch[bi].n === 'move_from_server' || batch[bi].n === '003')) hadMove = true;
    }
    p.relayInFlight = true;
    p.lastRelaySentAt = Date.now();
    var req = (batch.length === 1)
      ? sendSignal(peerId, 'st_relay', { fromName: playerName, data: batch[0] })
      : sendSignal(peerId, 'st_relay_batch', { fromName: playerName, items: batch });

    req.then(function (ok) {
      if (!ok) {
        if (hadMove) {
          syncStats.relayDropFail++;
          if (typeof window.__ST_triggerKeyframe === 'function') {
            window.__ST_triggerKeyframe(3500);
          }
        }
        // Retry critical packets up to 2 times if server returned an error/timeout
        var keep = batch.filter(isCriticalRelayMsg);
        var retries = (p.relayRetries || 0);
        if (keep.length > 0 && retries < 2 && peers[peerId] === p) {
          p.relayRetries = retries + 1;
          p.relayQueue = keep.concat(p.relayQueue);
          if (p.relayFlushTimer) clearTimeout(p.relayFlushTimer);
          p.relayFlushTimer = setTimeout(function () {
            p.relayFlushTimer = null;
            flushPeerRelay(peerId, true);
          }, retries === 0 ? 600 : 1500);
        } else {
          p.relayRetries = 0;
        }
      } else {
        p.relayRetries = 0;
        if (hadMove) syncStats.relaySent++;
      }
      logSyncStatsMaybe(p);
    }).finally(function () {
      p.relayInFlight = false;
      if (peers[peerId] === p && !p.relayFlushTimer && Array.isArray(p.relayQueue) && p.relayQueue.length > 0) {
        flushPeerRelay(peerId, false);
      }
    });
  }

  function sendToPeer(peerId, obj) {
    var p = peers[peerId];
    if (!p) return false;
    if (p.dc && p.dc.readyState === 'open') {
      try {
        p.dc.send(JSON.stringify(obj));
        return true;
      } catch (e) {}
    }
    // Batched & throttled fallback over signaling relay so room setup, snapshots & matches never flood PythonAnywhere
    enqueueRelayMsg(p, obj);
    flushPeerRelay(peerId, isCriticalRelayMsg(obj));
    return true;
  }

  function broadcast(obj, excludePeerId) {
    Object.keys(peers).forEach(function (pid) {
      if (pid === excludePeerId) return;
      sendToPeer(pid, obj);
    });
  }

  function notifyLeaveKeepalive(roomObj, wasHost) {
    if (!roomObj || !roomObj.id) return;
    var leavePayload = { __st_p2p_leave: true, id: playerId, name: playerName };
    var sendSig = function (tid) {
      if (!tid || tid === playerId) return;
      try {
        var sUrl = SERVER_URL + '/api/rooms/' + encodeURIComponent(roomObj.id) + '/signal/send?gameId=' + encodeURIComponent(GAME_ID);
        fetch(sUrl, {
          method: 'POST',
          credentials: 'omit',
          keepalive: true,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            gameId: GAME_ID,
            senderId: playerId,
            targetId: tid,
            type: 'st_relay',
            payload: { fromName: playerName, data: leavePayload }
          })
        }).catch(function () {});
      } catch (e) {}
    };
    if (wasHost) {
      Object.keys(peers).forEach(sendSig);
      deleteFile(presenceFileName(roomObj.id), true);
    } else if (roomObj.hostId && roomObj.hostId !== playerId) {
      sendSig(roomObj.hostId);
    }
    try {
      var lUrl = SERVER_URL + '/api/rooms/' + encodeURIComponent(roomObj.id) + '/leave?gameId=' + encodeURIComponent(GAME_ID);
      fetch(lUrl, {
        method: 'POST',
        credentials: 'omit',
        keepalive: true,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ gameId: GAME_ID, playerId: playerId })
      }).catch(function () {});
    } catch (e) {}
  }

  function leaveRoom(skipServer) {
    var oldRoom = activeRoom;
    var wasHost = isHostFlag;
    stopLoops();
    if (oldRoom && !skipServer) {
      notifyLeaveKeepalive(oldRoom, wasHost);
    }
    activeRoom = null;
    isHostFlag = false;
    inMatchFlag = false;
    subHostId = null;
    hostOfflineFlag = false;
    Object.keys(peers).forEach(function (pid) {
      var p = peers[pid];
      delete peers[pid];
      clearPeerTimers(p);
      try { if (p && p.dc) p.dc.close(); } catch (e) {}
      try { if (p && p.pc) p.pc.close(); } catch (e) {}
    });
    statusText = 'Idle';
    notifyListeners();
    return Promise.resolve();
  }

  function checkStatus() {
    return apiGet('/api/status')
      .then(function (res) {
        serverOnline = !!(res && res.online !== false);
        notifyListeners();
        return res;
      })
      .catch(function (err) {
        serverOnline = false;
        notifyListeners();
        throw err;
      });
  }

  function listRooms() {
    return apiGet('/api/rooms')
      .then(function (data) {
        serverOnline = true;
        notifyListeners();
        return Array.isArray(data) ? data : [];
      })
      .catch(function (err) {
        serverOnline = false;
        notifyListeners();
        throw err;
      });
  }

  function createRoom(roomName, maxPlayers, meta) {
    var keepMatch = inMatchFlag;
    return leaveRoom().then(function () {
      var code = 'ST-' + Math.floor(1000 + Math.random() * 9000);
      var rName = String(roomName || (playerName + "'s Room")).trim().slice(0, 32);
      statusText = 'Creating ' + code + '...';
      notifyListeners();
      return apiPost('/api/rooms', {
        id: code,
        name: rName,
        hostId: playerId,
        hostName: playerName,
        version: CLIENT_VERSION,
        maxPlayers: Math.max(2, Math.min(32, parseInt(maxPlayers, 10) || 4)),
        meta: meta || {},
        playerMeta: { name: playerName }
      }).then(function (res) {
        if (!res || !res.room) throw new Error('Invalid server response');
        activeRoom = res.room;
        isHostFlag = true;
        if (keepMatch) inMatchFlag = true;
        serverOnline = true;
        statusText = 'Hosting ' + activeRoom.id;
        emitLog('INFO', 'Created P2P room ' + activeRoom.id + ' (' + activeRoom.name + ')');
        startLoops();
        notifyListeners();
        return activeRoom;
      });
    });
  }

  function joinRoom(roomId) {
    var rid = String(roomId || '').trim();
    if (!rid) return Promise.reject(new Error('Room ID required'));
    if (joiningPromise && joiningRoomId === rid) {
      return joiningPromise;
    }
    if (activeRoom && activeRoom.id === rid && !isHostFlag) {
      return Promise.resolve({ roomId: activeRoom.id, roomName: activeRoom.name, hostId: activeRoom.hostId, alreadyJoined: true });
    }
    joiningRoomId = rid;
    joiningPromise = leaveRoom().then(function () {
      statusText = 'Joining ' + rid + '...';
      notifyListeners();
      return apiPost('/api/rooms/' + encodeURIComponent(rid) + '/join', {
        playerId: playerId,
        playerName: playerName,
        clientVersion: CLIENT_VERSION,
        playerMeta: { name: playerName }
      }).then(function (res) {
        activeRoom = {
          id: res.roomId || rid,
          name: res.roomName || rid,
          hostId: res.hostId || '',
          maxPlayers: (res.meta && res.meta.maxPlayers) || 4,
          meta: res.meta || {}
        };
        isHostFlag = (res.hostId === playerId);
        serverOnline = true;
        statusText = isHostFlag ? ('Hosting ' + activeRoom.id) : ('Joined ' + activeRoom.id);
        emitLog('INFO', 'Joined P2P room ' + activeRoom.id + ' (peers=' + ((res.peers && res.peers.length) || 0) + ')');
        startLoops();

        // Spec: Joining peer sends WebRTC offers to all existing peers.
        // Also send an immediate relay hello to the host so the room lobby opens in ~1s even before ICE completes.
        var existingPeers = Array.isArray(res.peers) ? res.peers : [];
        existingPeers.forEach(function (ep) {
          ensurePeer(ep.id, ep.name || ep.id, true);
          if (ep.id === activeRoom.hostId) {
            sendSignal(ep.id, 'st_relay', {
              fromName: playerName,
              data: { __st_p2p_hello: true, id: playerId, name: playerName }
            });
          }
        });
        if (activeRoom.hostId && activeRoom.hostId !== playerId &&
            !existingPeers.some(function (ep) { return ep.id === activeRoom.hostId; })) {
          sendSignal(activeRoom.hostId, 'st_relay', {
            fromName: playerName,
            data: { __st_p2p_hello: true, id: playerId, name: playerName }
          });
        }
        notifyListeners();
        return res;
      });
    });
    var clearJoin = function () {
      if (joiningRoomId === rid) {
        joiningRoomId = null;
        joiningPromise = null;
      }
    };
    joiningPromise.then(clearJoin, clearJoin);
    return joiningPromise;
  }

  // Background/exit handling:
  // - Lobby: if host or client minimizes/backgrounds the app, leave after 9s (and presence file stops immediately -> hidden at 10s).
  // - Match: keep room alive while 30s heartbeat/sub-host handles reconnects.
  if (typeof document !== 'undefined' && document.addEventListener) {
    document.addEventListener('visibilitychange', function () {
      if (!activeRoom) return;
      if (document.hidden) {
        if (!inMatchFlag) {
          if (bgLeaveTimer) clearTimeout(bgLeaveTimer);
          bgLeaveTimer = setTimeout(function () {
            if (activeRoom && !inMatchFlag && document.hidden) {
              emitLog('INFO', 'App in background >9s in lobby — leaving room');
              leaveRoom();
            }
          }, 9000);
        }
      } else {
        if (bgLeaveTimer) { clearTimeout(bgLeaveTimer); bgLeaveTimer = null; }
        if (isHostFlag) updatePresence();
        pollSignalsOnce();
      }
    });
  }

  function onWindowUnload() {
    if (!activeRoom) return;
    notifyLeaveKeepalive(activeRoom, isHostFlag);
  }
  window.addEventListener('beforeunload', onWindowUnload);
  window.addEventListener('pagehide', onWindowUnload);

  window.addEventListener('offline', function () {
    if (activeRoom && isHostFlag && inMatchFlag && hasRemotePeers() && !hostOfflineFlag) {
      hostOfflineFlag = true;
      if (typeof hostConnHandler === 'function') {
        try { hostConnHandler(false); } catch (e) {}
      }
    }
  });
  window.addEventListener('online', function () {
    pollFailCount = 0;
    if (activeRoom) pollSignalsOnce();
  });

  window.STP2P = {
    SERVER_URL: SERVER_URL,
    GAME_ID: GAME_ID,
    LOBBY_TIMEOUT_MS: LOBBY_TIMEOUT_MS,
    MATCH_TIMEOUT_MS: MATCH_TIMEOUT_MS,
    isActive: function () { return !!activeRoom; },
    isHost: function () { return !!activeRoom && isHostFlag; },
    hasRemotePeers: hasRemotePeers,
    isSubHost: function () { return !!activeRoom && subHostId === playerId; },
    getSubHostId: function () { return subHostId; },
    isHostOffline: function () { return !!hostOfflineFlag; },
    getPlayerId: function () { return playerId; },
    getPlayerName: function () { return playerName; },
    setPlayerName: setPlayerName,
    getSnapshot: getSnapshot,
    getRoom: function () { return activeRoom; },
    getHostId: function () { return activeRoom ? activeRoom.hostId : ''; },
    setInMatch: function (flag) {
      var next = !!flag;
      if (inMatchFlag === next) return;
      inMatchFlag = next;
      if (activeRoom) {
        if (isHostFlag) updatePresence();
        startLoops();
      }
    },
    readRoomPresence: function (roomId) {
      return readFile(presenceFileName(roomId));
    },
    readLobbyPresence: readLobbyPresence,
    heartbeatLobbyPresence: heartbeatLobbyPresence,
    isOffline: isDeviceOffline,
    checkStatus: checkStatus,
    listRooms: listRooms,
    createRoom: createRoom,
    joinRoom: joinRoom,
    leaveRoom: leaveRoom,
    sendToPeer: sendToPeer,
    sendToHost: function (obj) {
      if (!activeRoom || !activeRoom.hostId || activeRoom.hostId === playerId) return false;
      if (subHostId && subHostId !== playerId && peers[subHostId]) {
        return sendToPeer(subHostId, obj);
      }
      return sendToPeer(activeRoom.hostId, obj);
    },
    broadcast: broadcast,
    onChange: function (fn) {
      if (typeof fn === 'function') listeners.push(fn);
    },
    setHandlers: function (opts) {
      if (!opts) return;
      if (opts.onMessage) messageHandler = opts.onMessage;
      if (opts.onPeerJoin) peerJoinHandler = opts.onPeerJoin;
      if (opts.onPeerLeave) peerLeaveHandler = opts.onPeerLeave;
      if (opts.onHostConnectionChange) hostConnHandler = opts.onHostConnectionChange;
      if (opts.onSubHostChange) subHostHandler = opts.onSubHostChange;
      if (opts.onHostRejoin) hostRejoinHandler = opts.onHostRejoin;
      if (opts.onHostResync) hostResyncHandler = opts.onHostResync;
    }
  };

  emitLog('INFO', 'Client ready (' + SERVER_URL + ', gameId=' + GAME_ID + ', id=' + playerId + ')');
})();
