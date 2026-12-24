const WebSocket = require('ws');
const pako = require('pako');

const PORT = 8080;
const wss = new WebSocket.Server({ port: PORT });

let uidCounter = 100000;
const nextUid = () => uidCounter++;

const rooms = {};
const clients = new Map();
const td = new TextDecoder('utf-8');

function pad(params) {
  return [...(params || []), ...Array(10)].slice(0, 10);
}

function send(ws, n, params) {
  try {
    const json = JSON.stringify({ n, params: pad(params) });
    ws.send(pako.deflate(json));
    if (n !== 'ping_from_server') {
      console.log(`  → [${n}] len=${json.length}`);
    }
  } catch (e) {
    console.error('send error:', e.message);
  }
}

function broadcast(n, params, excludeWs = null) {
  for (const [ws] of clients) {
    if (ws !== excludeWs && ws.readyState === WebSocket.OPEN) {
      send(ws, n, params);
    }
  }
}

function decodeMessage(buf) {
  try {
    const out = pako.inflate(buf);
    return JSON.parse(typeof out === 'string' ? out : td.decode(out));
  } catch (e1) {}
  try {
    const out = pako.inflateRaw(buf);
    return JSON.parse(typeof out === 'string' ? out : td.decode(out));
  } catch (e2) {}
  try {
    return JSON.parse(td.decode(buf));
  } catch (e3) {}
  throw new Error('decode failed');
}

wss.on('connection', (ws, req) => {
  const q = new URL(req.url, 'ws://x').searchParams;
  const playerName = q.get('playerName') || 'guest';
  const isPing = q.get('isPing') === 'true';

  clients.set(ws, {
    playerName,
    isPing,
    currentRoom: null,
    _lastRequestNewRoom: 0
  });
  console.log(`[+] ${playerName} (ping=${isPing})`);

  ws.on('message', (data) => {
    let msg;
    if (typeof data === 'string') {
      console.log(`  [text] ${JSON.stringify(data)}`);
      return;
    }
    const buf = data instanceof Uint8Array ? data : new Uint8Array(data);
    try {
      msg = decodeMessage(buf);
    } catch (e) {
      console.error(`decode err: ${e.message}`);
      return;
    }

    const { n, params } = msg;
    const info = clients.get(ws);
    if (!info) return;

    if (n !== 'ping_from_client') {
      console.log(`[${info.playerName}${isPing ? '/P' : ''}] ← ${n}`);
    }

    switch (n) {
      case 'ping_from_client':
        send(ws, 'ping_from_server', [params[0], isPing ? 1 : 2, isPing ? 0 : 1]);
        break;

      case 'finished_loading': {
        if (!rooms[0]) rooms[0] = { index: 0, players: {}, gameType: 'Standard' };
        rooms[0].players[playerName] = { playerName };
        broadcast('game_rooms', [JSON.stringify(rooms)]);
        break;
      }

      case 'join_game': {
        const idx = params[0] ?? 0;
        info.currentRoom = idx;
        if (!rooms[idx]) rooms[idx] = { index: idx, players: {}, gameType: 'Standard' };
        rooms[idx].players[playerName] = { playerName };
        broadcast('game_rooms', [JSON.stringify(rooms)]);
        break;
      }

      case 'request_new_room': {
        const now = Date.now();
        if (now - info._lastRequestNewRoom < 500) {
          console.log(`  (dedupe, ${now - info._lastRequestNewRoom}ms)`);
          break;
        }
        info._lastRequestNewRoom = now;

        console.log(`  p[0] url: ${JSON.stringify(params[0]).slice(0, 120)}`);
        console.log(`  p[1] settings: ${String(params[1]).slice(0, 120)}`);
        console.log(`  p[2] html: type=${typeof params[2]} len=${(params[2]||'').length}`);

        const [urlObj, mapSettingsJson, html, , pn] = params;
        let mapSettings;
        try { mapSettings = JSON.parse(mapSettingsJson); } catch { mapSettings = {}; }

        Object.keys(rooms).forEach(k => delete rooms[k]);

        const newIdx = 2542;
        rooms[newIdx] = {
          index: newIdx,
          players: {
            [pn]: {
              isAI: false, ready: false,
              resources: { ore: 100, carbon: 200, energy: 200 },
              dm: 1, dr: 1,
              playerKey: pn, id: pn, playerName: pn,
              player: 1, team: 1
            }
          },
          gameType: 'Standard',
          url: urlObj?.url || '',
          waiting: false, ranked: true, ready: false, isTutorial: false,
          mapSettings,
          mapName: mapSettings.name || '',
          mapTrueName: mapSettings.trueName || '',
          maxPlayers: 4,
          authority: pn
        };
        info.currentRoom = newIdx;

        send(ws, 'game_info', [html || '']);
        broadcast('game_rooms', [JSON.stringify(rooms)]);
        // game_state здесь НЕ отправляем — иначе клиент сам шлёт player_ready и пропускает лобби
        break;
      }

            case 'add_ai': {
        const [, aiName] = params;
        const room = rooms[info.currentRoom];
        if (!room) break;

        // Проверка лимита — не добавляем сверх maxPlayers
        const currentCount = Object.keys(room.players).length;
        if (currentCount >= room.maxPlayers) {
          console.log(`  (room full: ${currentCount}/${room.maxPlayers}, ignoring add_ai ${aiName})`);
          break; // Ничего не шлём — клиент не обновится и не сломается
        }

        // Защита от дубликата (если клиент пошлёт то же имя)
        if (room.players[aiName]) {
          console.log(`  (duplicate ai ${aiName}, ignoring)`);
          break;
        }

        const num = currentCount + 1;
        room.players[aiName] = {
          isAI: true, ready: true, difficulty: 'medium',
          auth: playerName, dm: 1, dr: 1,
          playerKey: aiName, id: playerName, playerName: 'Computer',
          player: num, team: num
        };
        console.log(`  + AI ${aiName} (${num}/${room.maxPlayers})`);
        broadcast('game_rooms', [JSON.stringify(rooms)]);
        break;
      }

      case 'start_game': {
        const room = rooms[info.currentRoom];
        if (!room) break;
        broadcast('game_state', [1, JSON.stringify(room), true, 1]);
        break;
      }

      case 'player_ready': {
        const room = rooms[info.currentRoom];
        if (room && room.players[playerName]) room.players[playerName].ready = true;
        broadcast('all_players_ready', []);
        broadcast('game_rooms', [JSON.stringify(rooms)]);
        break;
      }

      case '005': {
        const [unitName, playerNum, position, uid, playerKey, isPlacement] = params;
        const unit = {
          unitName, position,
          XYVelocity: [0, 0], rotation: 0,
          uid: nextUid(), team: playerNum,
          isBot: true, owner: uid,
          playerNum, playerKey,
          autoBuild: isPlacement === true ? true : null
        };
        broadcast('spawn_from_server', [JSON.stringify(unit)]);
        break;
      }

      case '002': {
        const [unitName, playerKey] = params;
        const room = rooms[info.currentRoom];
        const player = room?.players[playerKey];
        if (!player) break;
        const unit = {
          unitName, XYVelocity: [0, 0], rotation: 0,
          uid: nextUid(), team: player.player,
          isBot: true, owner: null,
          playerNum: player.player, playerKey
        };
        broadcast('spawn_from_server', [JSON.stringify(unit)]);
        break;
      }

      case '001':
        broadcast('death_from_server', [params[0]]);
        break;

      case 'surrender':
        break;

      default:
        console.log(`  (unhandled: ${n})`);
    }
  });

  ws.on('close', () => {
    clients.delete(ws);
    console.log(`[-] ${playerName} (ping=${isPing})`);
  });

  ws.on('error', (e) => {
    console.error(`[!] ${playerName}: ${e.message}`);
  });
});

console.log(`Mock server: ws://localhost:${PORT}`);