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
    iceServers: [
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'stun:stun1.l.google.com:19302' },
      { urls: 'stun:stun.cloudflare.com:3478' }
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
    var clean = String(name || '').trim().slice(0, 20);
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

  function sendSignal(targetId, type, payload) {
    if (!activeRoom || !targetId) return Promise.resolve();
    return apiPost('/api/rooms/' + encodeURIComponent(activeRoom.id) + '/signal/send', {
      senderId: playerId,
      targetId: targetId,
      type: type,
      payload: payload
    }).catch(function (err) {
      emitLog('WARN', 'signal/send failed (' + type + '): ' + (err && err.message ? err.message : err));
    });
  }

  function cleanupPeer(peerId) {
    var p = peers[peerId];
    if (!p) return;
    delete peers[peerId];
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
      emitLog('INFO', 'DataChannel OPEN with ' + (peer.name || peer.id));
      statusText = 'Connected (' + (Object.keys(peers).length + 1) + ' in room)';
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
    if (msg.__st_p2p_hello) {
      var p = peers[fromId];
      var resolvedName = (msg.name ? String(msg.name).slice(0, 20) : '') || (p && p.name) || fromName || fromId;
      if (p) {
        p.name = resolvedName;
        p.connected = true;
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
    if (peerName) peer.name = peerName;
    if (!Array.isArray(peer.pendingIce)) peer.pendingIce = [];
    peers[peerId] = peer;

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
      } else if (st === 'failed') {
        // Keep peer connected via PythonAnywhere signaling relay on strict mobile NAT
        emitLog('INFO', 'WebRTC direct failed for ' + (peer.name || peerId) + ' — using server relay');
        try { if (peer.dc) peer.dc.close(); } catch (e) {}
        try { if (peer.pc) peer.pc.close(); } catch (e) {}
        peer.dc = null;
        peer.pc = null;
        peer.relayOnly = true;
        peer.connected = true;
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
        peers[sid] = { id: sid, name: pl.fromName || sid, pc: null, dc: null, connected: true, pendingIce: [] };
        notifyListeners();
      }
      handleIncomingRaw(sid, pl.fromName || peers[sid].name, pl.data);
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
    if (!activeRoom || pollInFlight) return;
    pollInFlight = true;
    apiGet('/api/rooms/' + encodeURIComponent(activeRoom.id) + '/signal/poll/' + encodeURIComponent(playerId))
      .then(function (arr) {
        serverOnline = true;
        if (Array.isArray(arr)) {
          arr.forEach(handleSignal);
        }
      })
      .catch(function () {
        // Transient poll error; next tick retries
      })
      .finally(function () {
        pollInFlight = false;
      });
  }

  function startLoops() {
    stopLoops();
    pollSignalsOnce();
    pollTimer = setInterval(pollSignalsOnce, 1000);

    heartbeatTimer = setInterval(function () {
      if (!activeRoom) return;
      apiPost('/api/rooms/' + encodeURIComponent(activeRoom.id) + '/heartbeat', {
        playerId: playerId
      }).catch(function () {});
    }, 18000);
  }

  function stopLoops() {
    if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
    if (heartbeatTimer) { clearInterval(heartbeatTimer); heartbeatTimer = null; }
    pollInFlight = false;
  }

  function sendToPeer(peerId, obj) {
    var p = peers[peerId];
    if (!p) return false;
    var text = JSON.stringify(obj);
    if (p.dc && p.dc.readyState === 'open') {
      try {
        p.dc.send(text);
        return true;
      } catch (e) {}
    }
    // Fallback over signaling relay so room setup & chat never drop while ICE finishes
    sendSignal(peerId, 'st_relay', { fromName: playerName, data: obj });
    return true;
  }

  function broadcast(obj, excludePeerId) {
    Object.keys(peers).forEach(function (pid) {
      if (pid === excludePeerId) return;
      sendToPeer(pid, obj);
    });
  }

  function leaveRoom(skipServer) {
    stopLoops();
    var oldRoom = activeRoom;
    activeRoom = null;
    isHostFlag = false;
    Object.keys(peers).forEach(cleanupPeer);
    statusText = 'Idle';
    notifyListeners();
    if (oldRoom && !skipServer) {
      return apiPost('/api/rooms/' + encodeURIComponent(oldRoom.id) + '/leave', {
        playerId: playerId
      }).catch(function () {});
    }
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

  // Ensure peer leaves cleanly if WebView reloads or closes.
  // Use fetch(keepalive, credentials: 'omit') instead of sendBeacon because sendBeacon
  // forces credentials: 'include', which Chromium blocks against Access-Control-Allow-Origin: *.
  window.addEventListener('beforeunload', function () {
    if (!activeRoom) return;
    try {
      var url = SERVER_URL + '/api/rooms/' + encodeURIComponent(activeRoom.id) + '/leave?gameId=' + encodeURIComponent(GAME_ID);
      var body = JSON.stringify({ gameId: GAME_ID, playerId: playerId });
      fetch(url, {
        method: 'POST',
        credentials: 'omit',
        keepalive: true,
        headers: { 'Content-Type': 'application/json' },
        body: body
      }).catch(function () {});
    } catch (e) {}
  });

  window.STP2P = {
    SERVER_URL: SERVER_URL,
    GAME_ID: GAME_ID,
    isActive: function () { return !!activeRoom; },
    isHost: function () { return !!activeRoom && isHostFlag; },
    getPlayerId: function () { return playerId; },
    getPlayerName: function () { return playerName; },
    setPlayerName: setPlayerName,
    getSnapshot: getSnapshot,
    getRoom: function () { return activeRoom; },
    getHostId: function () { return activeRoom ? activeRoom.hostId : ''; },
    checkStatus: checkStatus,
    listRooms: listRooms,
    createRoom: createRoom,
    joinRoom: joinRoom,
    leaveRoom: leaveRoom,
    sendToPeer: sendToPeer,
    sendToHost: function (obj) {
      if (!activeRoom || !activeRoom.hostId || activeRoom.hostId === playerId) return false;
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
    }
  };

  emitLog('INFO', 'Client ready (' + SERVER_URL + ', gameId=' + GAME_ID + ', id=' + playerId + ')');
})();
