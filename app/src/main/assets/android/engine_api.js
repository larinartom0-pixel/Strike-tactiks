window.__ST_MOBILE_MODE = true;
window.__ST_MOBILE_PLACE_CONFIRM = false;
window.__ST_mobileNoShadows = false;
window.__ST_shadowZoomingUntil = 0;
window.__ST_getMinimapScale = function() {
  var baseH = Math.max(240, window.innerHeight || 380);
  var baseScale = Math.max(0.42, Math.min(0.60, (baseH * 0.255) / 180));
  var uiScale = parseFloat(document.documentElement.style.getPropertyValue("--st-ui-scale"));
  if (!isFinite(uiScale) || uiScale <= 0) uiScale = 0.64;
  var factor = Math.max(0.75, Math.min(1.25, uiScale / 0.64));
  var finalScale = Math.max(0.38, Math.min(0.70, baseScale * factor));
  try {
    document.documentElement.style.setProperty("--st-mm-scale", finalScale.toFixed(4));
  } catch (e) {}
  return finalScale;
};
window.__ST_nodeHasLiveObject = function(node) {
  if (!node || !node.objects) return false;
  for (var k in node.objects) {
    var obj = node.objects[k];
    if (obj && obj.alive !== false && obj.exists !== false) return true;
  }
  return false;
};
window.__ST_lockedNodes = new Set();
window.__ST_lastScrubMs = 0;
window.__ST_lastRetryScrubMs = 0;
window.__ST_lockNode = function(node) {
  if (!node || node.isWater || node.isMapStatic) return;
  try {
    if (window.__ST_lockedNodes) window.__ST_lockedNodes.add(node);
  } catch (e) {}
};
window.__ST_releaseNode = function(node) {
  if (!node) return;
  try {
    if (window.__ST_lockedNodes) window.__ST_lockedNodes.delete(node);
  } catch (e) {}
  if (node.isWater || node.isMapStatic) return;
  if (window.__ST_nodeHasLiveObject(node)) return;
  node.walkable = true;
};
window.__ST_clearIfGhostNode = function(col, row, ignoreUnit) {
  try {
    if (typeof staticGrid === "undefined" || !staticGrid || !staticGrid.nodes) return false;
    var r = staticGrid.nodes[row];
    if (!r || !r[col]) return false;
    var node = r[col];
    if (node.walkable || node.isWater || node.isMapStatic) return false;
    if (window.__ST_nodeHasLiveObject(node)) return false;
    var reserved = false;
    if (typeof U !== "undefined" && U && typeof U.forEachAlive === "function") {
      U.forEachAlive(function(u) {
        if (reserved || !u || u === ignoreUnit || u.unitType === "aircraft" || u.unitType === "building") return;
        if (u.nextWalkToNode === node || u.finalNode === node || u.goToMatrixNode === node) {
          if ((u.path && u.path.length > 0) || u.lookingForPathInWorldGrid) {
            reserved = true;
          }
        }
      });
    }
    if (!reserved) {
      node.walkable = true;
      if (window.__ST_lockedNodes) window.__ST_lockedNodes.delete(node);
      return true;
    }
  } catch (e) {}
  return false;
};
window.__ST_scrubGhostGrid = function(forRetry) {
  try {
    if (typeof staticGrid === "undefined" || !staticGrid || !staticGrid.nodes) return 0;
    if (!window.__ST_lockedNodes || window.__ST_lockedNodes.size === 0) return 0;
    var now = Date.now();
    if (forRetry) {
      if (now - (window.__ST_lastRetryScrubMs || 0) < 8000) return 0;
      window.__ST_lastRetryScrubMs = now;
    } else if (now - (window.__ST_lastScrubMs || 0) < 2000) {
      return 0;
    }
    window.__ST_lastScrubMs = now;
    var reserved = new Set();
    if (typeof U !== "undefined" && U && typeof U.forEachAlive === "function") {
      U.forEachAlive(function(u) {
        if (!u || u.unitType === "aircraft" || u.unitType === "building") return;
        var moving = (u.path && u.path.length > 0) || !!u.lookingForPathInWorldGrid;
        if (!moving) return;
        if (u.nextWalkToNode) reserved.add(u.nextWalkToNode);
        if (u.finalNode) reserved.add(u.finalNode);
        if (u.goToMatrixNode) reserved.add(u.goToMatrixNode);
      });
    }
    var cleared = 0;
    var toDelete = [];
    window.__ST_lockedNodes.forEach(function(node) {
      if (!node || node.walkable || node.isWater || node.isMapStatic || window.__ST_nodeHasLiveObject(node)) {
        toDelete.push(node);
        return;
      }
      if (!reserved.has(node)) {
        node.walkable = true;
        toDelete.push(node);
        cleared++;
      }
    });
    for (var di = 0; di < toDelete.length; di++) {
      window.__ST_lockedNodes.delete(toDelete[di]);
    }
    return cleared;
  } catch (e) {
    return 0;
  }
};
window.__ST_isGroundStanding = function(u) {
  if (!u || !u.alive || u.crashing || u.unitType !== "vehicle") return false;
  if (u.path && u.path.length > 0) return false;
  if (u.moveTween && u.moveTween.isRunning) return false;
  if (u.lookingForPathInWorldGrid) return false;
  return true;
};
window.__ST_isTileOccupiedByGround = function(col, row, ignoreUnit) {
  try {
    if (typeof Mn === "undefined" || !Mn || typeof G !== "number" || G <= 0) return false;
    for (var i = 0; i < Mn.length; i++) {
      var u = Mn[i];
      if (!u || u === ignoreUnit || !u.alive || u.crashing || u.unitType !== "vehicle") continue;
      if (Math.floor(u.x / G) === col && Math.floor(u.y / G) === row) {
        if (window.__ST_isGroundStanding(u)) return true;
      }
      if (u.goToMatrixNode && u.goToMatrixNode.x === col && u.goToMatrixNode.y === row) {
        if ((u.path && u.path.length > 0) || u.lookingForPathInWorldGrid) return true;
      }
      if (u.finalNode && u.finalNode.x === col && u.finalNode.y === row) {
        if ((u.path && u.path.length > 0) || u.lookingForPathInWorldGrid) return true;
      }
    }
  } catch (e) {}
  return false;
};
window.__ST_findFreeTile = function(col, row, ignoreUnit, grid, occMap, claimedMap) {
  try {
    var g = grid || (typeof staticGrid !== "undefined" ? staticGrid : null);
    if (!g || !g.nodes || typeof G !== "number" || G <= 0) return null;
    var rows = g.nodes.length;
    var cols = rows > 0 && g.nodes[0] ? g.nodes[0].length : 0;
    if (rows === 0 || cols === 0) return null;
    var occ = occMap;
    if (!occ) {
      occ = {};
      if (typeof Mn !== "undefined" && Mn) {
        for (var i = 0; i < Mn.length; i++) {
          var u = Mn[i];
          if (!u || u === ignoreUnit || !u.alive || u.crashing || u.unitType !== "vehicle") continue;
          if (window.__ST_isGroundStanding(u)) {
            occ[Math.floor(u.x / G) + "," + Math.floor(u.y / G)] = true;
          }
          if ((u.path && u.path.length > 0) || u.lookingForPathInWorldGrid) {
            if (u.goToMatrixNode) occ[u.goToMatrixNode.x + "," + u.goToMatrixNode.y] = true;
            if (u.finalNode) occ[u.finalNode.x + "," + u.finalNode.y] = true;
          }
        }
      }
    }
    var refX = ignoreUnit ? ignoreUnit.x : (col * G + G / 2);
    var refY = ignoreUnit ? ignoreUnit.y : (row * G + G / 2);
    for (var rad = 1; rad <= 4; rad++) {
      var best = null;
      var bestDist = Infinity;
      for (var dy = -rad; dy <= rad; dy++) {
        for (var dx = -rad; dx <= rad; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== rad) continue;
          var nc = col + dx;
          var nr = row + dy;
          if (nc < 0 || nr < 0 || nc >= cols || nr >= rows) continue;
          var node = g.nodes[nr][nc];
          if (!node || !node.walkable || node.isWater || node.isMapStatic) continue;
          var key = nc + "," + nr;
          if (occ[key]) continue;
          if (claimedMap && claimedMap[key]) continue;
          var wx = nc * G + G / 2;
          var wy = nr * G + G / 2;
          var d2 = (wx - refX) * (wx - refX) + (wy - refY) * (wy - refY);
          if (d2 < bestDist) {
            bestDist = d2;
            best = [nc, nr];
          }
        }
      }
      if (best) return best;
    }
  } catch (e) {}
  return null;
};
window.__ST_markStandingUnits = function(cloneGrid, ignoreUnit, startCol, startRow, targetCol, targetRow) {
  try {
    if (!cloneGrid || !cloneGrid.nodes || typeof Mn === "undefined" || !Mn || typeof G !== "number" || G <= 0) {
      return false;
    }
    var marked = false;
    var rows = cloneGrid.nodes.length;
    for (var i = 0; i < Mn.length; i++) {
      var u = Mn[i];
      if (!u || u === ignoreUnit || !window.__ST_isGroundStanding(u)) continue;
      var uc = Math.floor(u.x / G);
      var ur = Math.floor(u.y / G);
      if (uc === startCol && ur === startRow) continue;
      if (uc === targetCol && ur === targetRow) continue;
      if (ur >= 0 && ur < rows && cloneGrid.nodes[ur] && cloneGrid.nodes[ur][uc]) {
        if (cloneGrid.nodes[ur][uc].walkable) {
          cloneGrid.nodes[ur][uc].walkable = false;
          marked = true;
        }
      }
    }
    return marked;
  } catch (e) {
    return false;
  }
};
window.__ST_lastAirSepMs = 0;
window.__ST_lastGroundSepMs = 0;
window.__ST_tickUnitSeparation = function() {
  try {
    if (typeof O === "undefined" || !O || typeof z === "undefined" || !z || z.paused) return;
    if (typeof Mn === "undefined" || !Mn || Mn.length < 2) return;
    var now = Date.now();
    var wb = (z.world && z.world.bounds) ? z.world.bounds : null;
    var minX = wb ? wb.x + 20 : 20;
    var minY = wb ? wb.y + 20 : 20;
    var maxX = wb ? wb.x + wb.width - 20 : 8000;
    var maxY = wb ? wb.y + wb.height - 20 : 8000;

    // 1. Flying / aircraft soft collision & gentle separation (~20 Hz)
    if (now - (window.__ST_lastAirSepMs || 0) >= 50) {
      window.__ST_lastAirSepMs = now;
      var cell = 80;
      var airBuckets = {};
      var airList = [];
      for (var ai = 0; ai < Mn.length; ai++) {
        var au = Mn[ai];
        if (!au || !au.alive || au.crashing || au.unitType !== "aircraft") continue;
        // Avoid jittering worker droids actively docked at a silo or ore node
        if (au.unitName === "droid") {
          if (au.targetingSilo && au.targetingSilo.alive !== false) {
            var dsx = au.x - au.targetingSilo.x;
            var dsy = au.y - au.targetingSilo.y;
            if (dsx * dsx + dsy * dsy < 3844) continue;
          }
          if (au.plantPoint && au.plantPoint.plant) {
            var dpx = au.x - (au.plantPoint.x || au.plantPoint.plant.x || 0);
            var dpy = au.y - (au.plantPoint.y || au.plantPoint.plant.y || 0);
            if (dpx * dpx + dpy * dpy < 3844) continue;
          }
        }
        var ac = Math.floor(au.x / cell);
        var ar = Math.floor(au.y / cell);
        var ak = ac + "," + ar;
        if (!airBuckets[ak]) airBuckets[ak] = [];
        airBuckets[ak].push(au);
        airList.push({ u: au, c: ac, r: ar });
      }
      if (airList.length >= 2) {
        var nudges = [];
        var idxMap = new Map();
        for (var ii = 0; ii < airList.length; ii++) {
          idxMap.set(airList[ii].u, ii);
          nudges.push([0, 0]);
        }
        for (var li = 0; li < airList.length; li++) {
          var item = airList[li];
          var a = item.u;
          for (var oy = -1; oy <= 1; oy++) {
            for (var ox = -1; ox <= 1; ox++) {
              var list = airBuckets[(item.c + ox) + "," + (item.r + oy)];
              if (!list) continue;
              for (var bi = 0; bi < list.length; bi++) {
                var b = list[bi];
                var bj = idxMap.get(b);
                if (bj === undefined || bj <= li) continue;
                var dx = b.x - a.x;
                var dy = b.y - a.y;
                var minD = (a.unitName === "droid" || a.unitName === "gnat" || b.unitName === "droid" || b.unitName === "gnat") ? 44 : 58;
                var d2 = dx * dx + dy * dy;
                if (d2 >= minD * minD) continue;
                var d = Math.sqrt(d2);
                var nx, ny;
                if (d < 0.05) {
                  var ang = (((a.uid || li) * 137.5) % 360) * Math.PI / 180;
                  nx = Math.cos(ang);
                  ny = Math.sin(ang);
                } else {
                  nx = dx / d;
                  ny = dy / d;
                }
                var push = Math.min(3.6, (minD - d) * 0.16);
                nudges[li][0] -= nx * push;
                nudges[li][1] -= ny * push;
                nudges[bj][0] += nx * push;
                nudges[bj][1] += ny * push;
              }
            }
          }
        }
        for (var ni = 0; ni < airList.length; ni++) {
          var nu = airList[ni].u;
          if (nu.isAuth === false) continue;
          var pdx = nudges[ni][0];
          var pdy = nudges[ni][1];
          if (Math.abs(pdx) < 0.08 && Math.abs(pdy) < 0.08) continue;
          var mag = Math.sqrt(pdx * pdx + pdy * pdy);
          if (mag > 4.2) {
            pdx = pdx * 4.2 / mag;
            pdy = pdy * 4.2 / mag;
          }
          nu.x = Math.max(minX, Math.min(maxX, nu.x + pdx));
          nu.y = Math.max(minY, Math.min(maxY, nu.y + pdy));
          nu.__stShDirty = true;
        }
      }
    }

    // 2. Ground unit tile-stacking resolver (~4.5 Hz)
    if (now - (window.__ST_lastGroundSepMs || 0) >= 220) {
      window.__ST_lastGroundSepMs = now;
      if (typeof G !== "number" || G <= 0 || typeof staticGrid === "undefined" || !staticGrid || !staticGrid.nodes || typeof Yf !== "function") {
        return;
      }
      var occ = {};
      var standingTiles = {};
      for (var gi = 0; gi < Mn.length; gi++) {
        var gu = Mn[gi];
        if (!gu || !gu.alive || gu.crashing || gu.unitType !== "vehicle") continue;
        if (!window.__ST_isGroundStanding(gu)) {
          if (gu.goToMatrixNode) occ[gu.goToMatrixNode.x + "," + gu.goToMatrixNode.y] = true;
          if (gu.finalNode) occ[gu.finalNode.x + "," + gu.finalNode.y] = true;
          continue;
        }
        var gc = Math.floor(gu.x / G);
        var gr = Math.floor(gu.y / G);
        var gk = gc + "," + gr;
        occ[gk] = true;
        if (!standingTiles[gk]) standingTiles[gk] = [];
        standingTiles[gk].push(gu);
      }
      var claimed = {};
      for (var tk in standingTiles) {
        var stack = standingTiles[tk];
        if (stack.length < 2) continue;
        // Prefer keeping remote/non-auth unit anchored so host & client converge smoothly
        var anchorIdx = 0;
        for (var si = 0; si < stack.length; si++) {
          if (stack[si].isAuth === false) { anchorIdx = si; break; }
        }
        var parts = tk.split(",");
        var tCol = parseInt(parts[0], 10);
        var tRow = parseInt(parts[1], 10);
        for (var ui = 0; ui < stack.length; ui++) {
          if (ui === anchorIdx) continue;
          var extra = stack[ui];
          if (extra.isAuth === false) continue;
          if (now - (extra.__stSepAt || 0) < 750) continue;
          var freeTile = window.__ST_findFreeTile(tCol, tRow, extra, staticGrid, occ, claimed);
          if (!freeTile) continue;
          var fk = freeTile[0] + "," + freeTile[1];
          claimed[fk] = true;
          occ[fk] = true;
          extra.__stSepAt = now;
          Yf(extra, freeTile[0] * G + G / 2, freeTile[1] * G + G / 2, staticGrid, 0, false, true);
        }
      }
    }
  } catch (e) {}
};
window.__ST_AI = {
  _states: {},
  _gridN: 24,
  _getState: function(pk) {
    if (!this._states[pk]) {
      this._states[pk] = {
        explored: new Uint8Array(this._gridN * this._gridN),
        knownTargets: {},
        scouts: {},
        lastStandAt: 0,
        lastRebalanceAt: 0,
        homeX: 0,
        homeY: 0,
        homeSet: false,
        lastUpdateAt: 0,
        lastElapsed: 0
      };
    }
    return this._states[pk];
  },
  reset: function() {
    this._states = {};
  },
  _getWorldSize: function() {
    var ww = (typeof z !== "undefined" && z && z.world && z.world.width > 0) ? z.world.width : 4000;
    var wh = (typeof z !== "undefined" && z && z.world && z.world.height > 0) ? z.world.height : 4000;
    return [ww, wh];
  },
  _getVisionRadius: function() {
    return (typeof Ss === "number" && Ss > 0) ? Ss : 800;
  },
  _isVisibleByPointList: function(x, y, pts, rad) {
    var r2 = rad * rad;
    for (var i = 0; i < pts.length; i++) {
      var dx = x - pts[i][0];
      var dy = y - pts[i][1];
      if (dx * dx + dy * dy <= r2) return true;
    }
    return false;
  },
  _isCheapScout: function(u) {
    if (!u || !u.alive || u.crashing || u.unitType === "building" || u.unitName === "droid") return false;
    if (u.unitName === "scout" || u.unitName === "gnat" || u.unitName === "manta") return true;
    var cfg = (typeof I !== "undefined" && I && I[u.unitName]) ? I[u.unitName] : null;
    if (!cfg || !cfg.cost) return true;
    var totalCost = (Number(cfg.cost.ore) || 0) + (Number(cfg.cost.carbon) || 0);
    return totalCost <= 320;
  },
  _getScoutCost: function(u) {
    if (!u) return 99999;
    if (u.unitName === "scout") return 1;
    var cfg = (typeof I !== "undefined" && I && I[u.unitName]) ? I[u.unitName] : null;
    if (!cfg || !cfg.cost) return 500;
    return (Number(cfg.cost.ore) || 0) + (Number(cfg.cost.carbon) || 0);
  },
  _moveUnitTo: function(u, tx, ty) {
    if (!u || !u.alive || u.crashing) return;
    var ws = this._getWorldSize();
    var pad = 120;
    var cx = Math.max(pad, Math.min(ws[0] - pad, Math.round(tx)));
    var cy = Math.max(pad, Math.min(ws[1] - pad, Math.round(ty)));
    if (u.unitType === "vehicle" && typeof Yf === "function" && typeof staticGrid !== "undefined" && staticGrid) {
      var col = Math.floor(cx / G);
      var row = Math.floor(cy / G);
      if (staticGrid.nodes && staticGrid.nodes[row] && staticGrid.nodes[row][col]) {
        if (!staticGrid.nodes[row][col].walkable || staticGrid.nodes[row][col].isWater || staticGrid.nodes[row][col].isMapStatic) {
          if (typeof window.__ST_findFreeTile === "function") {
            var ft = window.__ST_findFreeTile(col, row, u, staticGrid);
            if (ft) { cx = ft[0] * G + G / 2; cy = ft[1] * G + G / 2; }
          }
        }
      }
      u.followingUnit = null;
      Yf(u, cx, cy, staticGrid, 0, false, true);
    } else {
      u.followingUnit = null;
      u.goToTarget = { x: cx, y: cy };
    }
  },
  _pickUnexploredPoint: function(st, fromX, fromY) {
    var ws = this._getWorldSize();
    var N = this._gridN;
    var cw = ws[0] / N;
    var ch = ws[1] / N;
    var candidates = [];
    for (var gy = 1; gy < N - 1; gy++) {
      for (var gx = 1; gx < N - 1; gx++) {
        if (st.explored[gy * N + gx]) continue;
        var px = (gx + 0.5) * cw;
        var py = (gy + 0.5) * ch;
        var dhx = px - st.homeX;
        var dhy = py - st.homeY;
        if (dhx * dhx + dhy * dhy < 650 * 650) continue;
        candidates.push([px, py]);
      }
    }
    if (candidates.length === 0) {
      // Fall back to a random point across the map away from own base
      for (var a = 0; a < 8; a++) {
        var rx = 200 + Math.random() * Math.max(200, ws[0] - 400);
        var ry = 200 + Math.random() * Math.max(200, ws[1] - 400);
        var d2 = (rx - st.homeX) * (rx - st.homeX) + (ry - st.homeY) * (ry - st.homeY);
        if (d2 > 600 * 600) return [rx, ry];
      }
      return [ws[0] * 0.5, ws[1] * 0.5];
    }
    var pick = candidates[Math.floor(Math.random() * candidates.length)];
    return pick;
  },
  updateVision: function(pk, stats) {
    if (typeof F === "undefined" || !F || !F.players || !F.players[pk] || typeof U === "undefined" || !U) return;
    var st = this._getState(pk);
    var elapsed = (typeof z !== "undefined" && z && z.time) ? z.time.totalElapsedSeconds() : 0;
    if (elapsed + 5 < st.lastElapsed) {
      delete this._states[pk];
      st = this._getState(pk);
    }
    st.lastElapsed = elapsed;
    var myTeam = F.players[pk].team;
    var visR = this._getVisionRadius();
    var ws = this._getWorldSize();
    var N = this._gridN;
    var cw = ws[0] / N;
    var ch = ws[1] / N;
    var now = Date.now();

    var pts = [];
    var liveByUid = {};
    var enemies = [];
    var sumX = 0, sumY = 0, sumN = 0;
    var hasCc = false;

    for (var i = 0; i < U.children.length; i++) {
      var u = U.children[i];
      if (!u || !u.alive || u.crashing) continue;
      if (u.uid != null) liveByUid[u.uid] = u;
      if (u.playerKey === pk) {
        pts.push([u.x, u.y]);
        if (u.unitName === "command_center" && !hasCc) {
          st.homeX = u.x; st.homeY = u.y; st.homeSet = true; hasCc = true;
        } else if (!st.homeSet) {
          sumX += u.x; sumY += u.y; sumN++;
        }
        // Mark explored coarse cells inside vision radius
        var minGx = Math.max(0, Math.floor((u.x - visR) / cw));
        var maxGx = Math.min(N - 1, Math.floor((u.x + visR) / cw));
        var minGy = Math.max(0, Math.floor((u.y - visR) / ch));
        var maxGy = Math.min(N - 1, Math.floor((u.y + visR) / ch));
        var vr2 = visR * visR;
        for (var gy = minGy; gy <= maxGy; gy++) {
          var cy = (gy + 0.5) * ch;
          for (var gx = minGx; gx <= maxGx; gx++) {
            var cx = (gx + 0.5) * cw;
            if ((cx - u.x) * (cx - u.x) + (cy - u.y) * (cy - u.y) <= vr2) {
              st.explored[gy * N + gx] = 1;
            }
          }
        }
      } else if (u.team !== myTeam && u.team !== 0) {
        enemies.push(u);
      }
    }
    if (!st.homeSet && sumN > 0) {
      st.homeX = sumX / sumN;
      st.homeY = sumY / sumN;
      st.homeSet = true;
    }

    // Spot enemies strictly inside Fog of War vision radius
    for (var ei = 0; ei < enemies.length; ei++) {
      var en = enemies[ei];
      if (!this._isVisibleByPointList(en.x, en.y, pts, visR)) continue;
      st.knownTargets[en.uid] = {
        uid: en.uid,
        x: en.x,
        y: en.y,
        unitName: en.unitName,
        unitType: en.unitType,
        isWorker: en.unitName === "droid",
        isBuilding: en.unitType === "building",
        isCombat: en.unitType !== "building" && en.unitName !== "droid" && en.unitName !== "scout",
        lastSeenAt: now
      };
    }

    // Forget entries only when destroyed OR re-observed empty at last known coordinates
    var toDrop = [];
    for (var k in st.knownTargets) {
      var kt = st.knownTargets[k];
      var live = liveByUid[kt.uid];
      if (!live || !live.alive || live.crashing) {
        toDrop.push(k);
        continue;
      }
      if (this._isVisibleByPointList(kt.x, kt.y, pts, visR * 0.92)) {
        var mdx = live.x - kt.x;
        var mdy = live.y - kt.y;
        if (mdx * mdx + mdy * mdy > 140 * 140) {
          toDrop.push(k);
        }
      }
    }
    for (var di = 0; di < toDrop.length; di++) {
      delete st.knownTargets[toDrop[di]];
    }
    st.lastUpdateAt = now;
  },
  _findBestKnownTarget: function(pk, fromX, fromY, preferBuildings) {
    var st = this._getState(pk);
    var best = null;
    var bestScore = Infinity;
    for (var k in st.knownTargets) {
      var t = st.knownTargets[k];
      var dx = t.x - fromX;
      var dy = t.y - fromY;
      var d = Math.sqrt(dx * dx + dy * dy);
      var score = d;
      if (preferBuildings && t.isBuilding) score *= 0.65;
      else if (!preferBuildings && t.isWorker) score *= 0.85;
      if (score < bestScore) {
        bestScore = score;
        best = t;
      }
    }
    return best;
  },
  _countKnownBuildings: function(pk) {
    var st = this._getState(pk);
    var cnt = 0;
    for (var k in st.knownTargets) {
      if (st.knownTargets[k].isBuilding) cnt++;
    }
    return cnt;
  },
  commandAttack: function(unit, minTime) {
    try {
      if (!unit || !unit.alive || unit.crashing || !unit.playerKey) return;
      if (typeof k !== "undefined" && k) return;
      var elapsed = (typeof z !== "undefined" && z && z.time) ? z.time.totalElapsedSeconds() : 0;
      if (elapsed < (minTime || 0)) return;
      var pk = unit.playerKey;
      var st = this._getState(pk);
      var target = this._findBestKnownTarget(pk, unit.x, unit.y, false);
      if (target) {
        var live = null;
        if (typeof U !== "undefined" && U) {
          for (var i = 0; i < U.children.length; i++) {
            if (U.children[i] && U.children[i].uid === target.uid && U.children[i].alive && !U.children[i].crashing) {
              live = U.children[i];
              break;
            }
          }
        }
        var visR = this._getVisionRadius();
        var distNow = Math.sqrt((target.x - unit.x) * (target.x - unit.x) + (target.y - unit.y) * (target.y - unit.y));
        if (live && distNow <= visR) {
          unit.goToTarget = live;
          unit.followingUnit = live;
        } else {
          this._moveUnitTo(unit, target.x, target.y);
        }
      } else {
        // Nothing scouted yet — explore an unknown part of the map instead of cheating through fog
        var exp = this._pickUnexploredPoint(st, unit.x, unit.y);
        this._moveUnitTo(unit, exp[0], exp[1]);
      }
    } catch (e) {}
  },
  onUnitReady: function(unit, diff) {
    try {
      if (!unit || !unit.alive || !unit.playerKey || typeof ai === "undefined" || !ai) return;
      var pk = unit.playerKey;
      var st = this._getState(pk);
      var cfg = ai[diff] || ai.medium;
      var chance = cfg ? (cfg.randomSendToAttack || 0.4) : 0.4;
      var activeScouts = Object.keys(st.scouts).length;
      var knownBldgs = this._countKnownBuildings(pk);
      if (this._isCheapScout(unit) && (activeScouts === 0 || (activeScouts < 2 && knownBldgs < 2 && Math.random() < 0.6))) {
        this._assignScout(pk, unit);
        return;
      }
      if (Math.random() <= chance) {
        this.commandAttack(unit, cfg ? cfg.minFirstAttackTime : 0);
      } else if (typeof i_ === "function") {
        i_(unit, 4000);
      }
    } catch (e) {}
  },
  _assignScout: function(pk, unit) {
    var st = this._getState(pk);
    var exp = this._pickUnexploredPoint(st, unit.x, unit.y);
    st.scouts[unit.uid] = {
      mode: "explore",
      targetX: exp[0],
      targetY: exp[1],
      lastHp: unit.health,
      assignedAt: Date.now(),
      personality: (function() {
        var r = Math.random();
        if (r < 0.30) return "peek";
        if (r < 0.58) return "flank";
        if (r < 0.82) return "retreat";
        return "deep";
      })()
    };
    this._moveUnitTo(unit, exp[0], exp[1]);
  },
  _tickScouts: function(pk, stats) {
    var st = this._getState(pk);
    var visR = this._getVisionRadius();
    var now = Date.now();
    var myTeam = (F && F.players && F.players[pk]) ? F.players[pk].team : 0;

    // Clean up dead scouts
    var liveScouts = {};
    for (var ui = 0; ui < stats.militaryUnits.length; ui++) {
      var mu = stats.militaryUnits[ui];
      if (mu && mu.alive && !mu.crashing && st.scouts[mu.uid]) {
        liveScouts[mu.uid] = mu;
      }
    }
    for (var suid in st.scouts) {
      if (!liveScouts[suid]) delete st.scouts[suid];
    }

    // Keep at least 1 scout active when enemy base isn't thoroughly scouted yet
    var knownBldgs = this._countKnownBuildings(pk);
    if (Object.keys(st.scouts).length === 0 && knownBldgs < 2 && stats.militaryUnits.length >= 1) {
      var best = null;
      var bestCost = Infinity;
      for (var ci = 0; ci < stats.militaryUnits.length; ci++) {
        var cand = stats.militaryUnits[ci];
        if (!cand || !cand.alive || cand.crashing) continue;
        var cVal = this._getScoutCost(cand);
        if (this._isCheapScout(cand) && cVal < bestCost) {
          bestCost = cVal;
          best = cand;
        }
      }
      if (!best && stats.militaryUnits.length >= 2) {
        best = stats.militaryUnits[0];
      }
      if (best) this._assignScout(pk, best);
    }

    // Update each active scout's behavior
    for (var sid in st.scouts) {
      var sc = st.scouts[sid];
      var u = liveScouts[sid];
      if (!u) continue;
      var hpNow = Number(u.health) || 0;
      var tookDamage = (sc.lastHp != null && hpNow < sc.lastHp - 0.5);
      sc.lastHp = hpNow;
      var maxHp = Math.max(1, Number(u.totalHealth) || hpNow || 1);
      var lowHp = hpNow / maxHp < 0.35;

      // Scan visible threats around this scout
      var nearWorker = null, nearWorkerD = Infinity;
      var nearThreat = null, nearThreatD = Infinity;
      if (typeof U !== "undefined" && U) {
        for (var j = 0; j < U.children.length; j++) {
          var e = U.children[j];
          if (!e || !e.alive || e.crashing || e.team === myTeam || e.team === 0) continue;
          var dx = e.x - u.x;
          var dy = e.y - u.y;
          var d = Math.sqrt(dx * dx + dy * dy);
          if (d > visR) continue;
          if (e.unitName === "droid" && d < nearWorkerD) {
            nearWorkerD = d;
            nearWorker = e;
          } else if (e.unitName !== "scout" && d < nearThreatD) {
            nearThreatD = d;
            nearThreat = e;
          }
        }
      }

      if (tookDamage || lowHp) {
        if (sc.personality === "peek" && !lowHp && Math.random() < 0.45) {
          // Stubborn scout holds edge of sight
          continue;
        }
        sc.mode = "retreat";
        var rx = st.homeX + (Math.random() - 0.5) * 320;
        var ry = st.homeY + (Math.random() - 0.5) * 320;
        this._moveUnitTo(u, rx, ry);
        sc.targetX = rx; sc.targetY = ry;
        sc.assignedAt = now;
        continue;
      }

      if (nearWorker && (!nearThreat || nearThreatD > 420) && u.unitName !== "scout") {
        sc.mode = "raid";
        u.goToTarget = nearWorker;
        u.followingUnit = nearWorker;
        sc.assignedAt = now;
        continue;
      }

      if (nearThreat && sc.mode === "explore") {
        var mode = sc.personality;
        sc.mode = mode;
        var ang = Math.atan2(u.y - nearThreat.y, u.x - nearThreat.x);
        if (mode === "peek") {
          // Hold at edge of vision radius so target stays spotted!
          var holdR = visR * 0.84;
          var hx = nearThreat.x + Math.cos(ang) * holdR;
          var hy = nearThreat.y + Math.sin(ang) * holdR;
          this._moveUnitTo(u, hx, hy);
          sc.targetX = hx; sc.targetY = hy;
        } else if (mode === "flank") {
          var side = Math.random() < 0.5 ? 1 : -1;
          var fang = ang + Math.PI + side * 1.15;
          var fx = nearThreat.x + Math.cos(fang) * (visR * 0.75);
          var fy = nearThreat.y + Math.sin(fang) * (visR * 0.75);
          this._moveUnitTo(u, fx, fy);
          sc.targetX = fx; sc.targetY = fy;
        } else if (mode === "retreat") {
          var rtx = st.homeX + (Math.random() - 0.5) * 300;
          var rty = st.homeY + (Math.random() - 0.5) * 300;
          this._moveUnitTo(u, rtx, rty);
          sc.targetX = rtx; sc.targetY = rty;
        } else {
          // "deep" — press straight past into the enemy base
          var dx2 = nearThreat.x + Math.cos(ang + Math.PI) * 380;
          var dy2 = nearThreat.y + Math.sin(ang + Math.PI) * 380;
          this._moveUnitTo(u, dx2, dy2);
          sc.targetX = dx2; sc.targetY = dy2;
        }
        sc.assignedAt = now;
        continue;
      }

      if (sc.mode === "retreat") {
        var dh = Math.sqrt((u.x - st.homeX) * (u.x - st.homeX) + (u.y - st.homeY) * (u.y - st.homeY));
        if (dh < 420 || now - sc.assignedAt > 14000) {
          sc.mode = "explore";
          var np = this._pickUnexploredPoint(st, u.x, u.y);
          sc.targetX = np[0]; sc.targetY = np[1];
          sc.assignedAt = now;
          this._moveUnitTo(u, np[0], np[1]);
        }
        continue;
      }

      var distGoal = Math.sqrt((u.x - sc.targetX) * (u.x - sc.targetX) + (u.y - sc.targetY) * (u.y - sc.targetY));
      if ((sc.mode === "explore" && (distGoal < 180 || now - sc.assignedAt > 18000)) ||
          ((sc.mode === "flank" || sc.mode === "deep" || sc.mode === "raid") && !nearThreat && !nearWorker && now - sc.assignedAt > 12000)) {
        sc.mode = "explore";
        var np2 = this._pickUnexploredPoint(st, u.x, u.y);
        sc.targetX = np2[0]; sc.targetY = np2[1];
        sc.assignedAt = now;
        this._moveUnitTo(u, np2[0], np2[1]);
      }
    }
  },
  pickResource: function(pk, stats) {
    var s = (typeof F !== "undefined" && F && F.players && F.players[pk]) ? F.players[pk].resources : null;
    if (!s) return "carbon";
    var ore = Number(s.ore) || 0;
    var carbon = Number(s.carbon) || 0;
    var nOre = stats ? stats.harvestingOre.length : 0;
    var nCarb = stats ? stats.harvestingCarbon.length : 0;
    if (ore < 100 && ore < carbon * 0.55) return "ore";
    if (carbon < 140 && carbon < ore * 0.75) return "carbon";
    // Healthy default: slightly favor carbon since units tend to need more carbon than ore
    var targetOreShare = (ore < carbon * 0.6) ? 0.45 : (carbon < ore * 0.8 ? 0.25 : 0.35);
    var total = nOre + nCarb;
    if (total === 0) return "carbon";
    return (nOre / total < targetOreShare) ? "ore" : "carbon";
  },
  rebalanceWorkers: function(pk, stats) {
    if (!stats || stats.droidsHarvesting.length < 3 || typeof l_ !== "function") return;
    var st = this._getState(pk);
    var now = Date.now();
    if (now - st.lastRebalanceAt < 12000) return;
    var s = (F && F.players && F.players[pk]) ? F.players[pk].resources : null;
    if (!s) return;
    var ore = Number(s.ore) || 0;
    var carbon = Number(s.carbon) || 0;
    var nOre = stats.harvestingOre.length;
    var nCarb = stats.harvestingCarbon.length;
    var total = stats.droidsHarvesting.length;

    // Only shift 1 worker when genuinely imbalanced — leave workers alone when both resources are healthy!
    if (ore < 60 && carbon > 220 && nCarb >= 2 && nOre < Math.max(2, Math.floor(total * 0.45))) {
      var d1 = stats.harvestingCarbon[stats.harvestingCarbon.length - 1];
      if (d1 && d1.alive) {
        st.lastRebalanceAt = now;
        l_(d1, "ore");
      }
    } else if (carbon < 80 && ore > 220 && nOre >= 2 && nCarb < Math.max(2, Math.floor(total * 0.55))) {
      var d2 = stats.harvestingOre[stats.harvestingOre.length - 1];
      if (d2 && d2.alive) {
        st.lastRebalanceAt = now;
        l_(d2, "carbon");
      }
    }
  },
  checkSurrender: function(pk, stats) {
    var st = this._getState(pk);
    var elapsed = (typeof z !== "undefined" && z && z.time) ? z.time.totalElapsedSeconds() : 0;
    if (elapsed < 10) return false;
    var hasWorkers = stats.all_droids.length > 0;
    var finishedCC = null;
    var buildingDroid = false;
    for (var i = 0; i < stats.all_command_centers.length; i++) {
      var cc = stats.all_command_centers[i];
      if (cc && cc.alive && !cc.crashing) {
        if (cc.computerCreatingUnit) buildingDroid = true;
        if (cc.finishedBuilding && !finishedCC) finishedCC = cc;
      }
    }
    var canAffordDroid = !!(finishedCC && typeof C_ === "function" && C_(finishedCC, "droid"));
    var unrecoverable = !hasWorkers && !buildingDroid && (!finishedCC || !canAffordDroid);
    if (!unrecoverable) {
      st.lastStandAt = 0;
      return false;
    }
    var now = Date.now();
    if (stats.militaryUnits.length === 0) {
      if (typeof r_ === "function") r_(pk);
      return true;
    }
    if (!st.lastStandAt) {
      st.lastStandAt = now;
      for (var mi = 0; mi < stats.militaryUnits.length; mi++) {
        var mu = stats.militaryUnits[mi];
        if (!mu || !mu.alive || mu.crashing) continue;
        var tgt = this._findBestKnownTarget(pk, mu.x, mu.y, true);
        if (tgt) {
          this._moveUnitTo(mu, tgt.x, tgt.y);
        } else {
          var exp = this._pickUnexploredPoint(st, mu.x, mu.y);
          this._moveUnitTo(mu, exp[0], exp[1]);
        }
      }
      return false;
    }
    if (now - st.lastStandAt >= 30000) {
      if (typeof r_ === "function") r_(pk);
      return true;
    }
    return false;
  },
  tick: function(pk, stats) {
    try {
      this.updateVision(pk, stats);
      if (this.checkSurrender(pk, stats)) return true;
      var st = this._getState(pk);
      if (st.lastStandAt > 0) return false;
      this.rebalanceWorkers(pk, stats);
      this._tickScouts(pk, stats);
      return false;
    } catch (e) {
      return false;
    }
  }
};
window.STEngine = {
  isReady: function() {
    return typeof z !== "undefined" && !!z && typeof z.camera !== "undefined";
  },
  isInGame: function() {
    return !!(typeof O !== "undefined" && O);
  },
  _hasLiveGhost: function() {
    return typeof j !== "undefined" && !!j && j.exists !== false && j.alive !== false && !!j.parent;
  },
  isPlacing: function() {
    if (!this._hasLiveGhost()) return false;
    var activeFlag = (typeof Xi !== "undefined" && Xi) || (typeof Sr !== "undefined" && Sr);
    var isGameObj = (typeof W === "undefined") || W === "gameObject";
    return !!(activeFlag && isGameObj && typeof hn === "function");
  },
  hasSelection: function() {
    return !!(typeof X !== "undefined" && X && X.length > 0);
  },
  getSelectionCount: function() {
    return (typeof X !== "undefined" && X) ? X.length : 0;
  },
  getZoom: function() {
    return (typeof n === "number" && isFinite(n) && n > 0) ? n : 1;
  },
  refreshMinimap: function() {
    try {
      if (typeof _g === "function") _g();
      if (typeof wg === "function") wg();
    } catch (e) {}
  },
  _getMiniMapBounds: function() {
    if (typeof or === "undefined" || !or || typeof rr === "undefined" || !rr || typeof miniMap === "undefined" || !miniMap || !rr.visible) {
      return null;
    }
    var baseH = Math.max(240, window.innerHeight || 380);
    var camN = (typeof z !== "undefined" && z && z.camera && z.camera.height > 0)
      ? (z.camera.height / baseH)
      : ((typeof n === "number" && n > 0) ? n : 1);
    if (!isFinite(camN) || camN <= 0) camN = 1;
    var ms = (typeof window.__ST_getMinimapScale === "function") ? window.__ST_getMinimapScale() : 1;
    var s = camN * ms;
    var ox = rr.fixedToCamera ? rr.cameraOffset.x : rr.x;
    var oy = rr.fixedToCamera ? rr.cameraOffset.y : rr.y;
    var size = (typeof renderWH === "number" && renderWH > 0 ? renderWH : 180) * s;
    return {
      s: s,
      left: ox + miniMap.x * s,
      top: oy + miniMap.y * s,
      size: size
    };
  },
  getMiniMapScreenRect: function() {
    try {
      var b = this._getMiniMapBounds();
      if (!b) return null;
      var m = this._getCanvasMetrics();
      if (!m || m.viewW <= 0 || m.viewH <= 0) return null;
      var sx = m.width / m.viewW;
      var sy = m.height / m.viewH;
      return {
        left: m.left + b.left * sx,
        top: m.top + b.top * sy,
        width: b.size * sx,
        height: b.size * sy
      };
    } catch (e) {
      return null;
    }
  },
  syncMinimapGuard: function(menuOpen) {
    try {
      if (typeof z !== "undefined" && z && z.renderer && z.renderer.renderSession &&
          z.renderer.renderSession.resolution !== z.renderer.resolution) {
        z.renderer.renderSession.resolution = z.renderer.resolution;
      }
      if (typeof or === "undefined" || !or || typeof rr === "undefined" || !rr) return;
      var shouldShow = !menuOpen;
      if (rr.visible !== shouldShow) {
        rr.visible = shouldShow;
      }
      if (!shouldShow) return;
      var baseH = Math.max(240, window.innerHeight || 380);
      var camN = (typeof z !== "undefined" && z && z.camera && z.camera.height > 0)
        ? (z.camera.height / baseH)
        : ((typeof n === "number" && n > 0) ? n : 1);
      if (!isFinite(camN) || camN <= 0) camN = 1;
      var ms = (typeof window.__ST_getMinimapScale === "function") ? window.__ST_getMinimapScale() : 1;
      var expectedS = camN * ms;
      var expectedY = z.camera.height - 340 * expectedS;
      var curS = (rr.scale && typeof rr.scale.x === "number") ? rr.scale.x : 0;
      var curY = rr.fixedToCamera ? rr.cameraOffset.y : rr.y;
      if (Math.abs(curS - expectedS) > 0.01 || Math.abs(curY - expectedY) > 2.5) {
        this.refreshMinimap();
      }
    } catch (e) {}
  },
  _getCanvasMetrics: function() {
    var canvas = (typeof z !== "undefined" && z && z.canvas) ? z.canvas : document.querySelector("#game canvas");
    var rect = (canvas && typeof canvas.getBoundingClientRect === "function")
      ? canvas.getBoundingClientRect()
      : null;
    var left = rect ? rect.left : 0;
    var top = rect ? rect.top : 0;
    var width = (rect && rect.width > 0) ? rect.width : (window.innerWidth || 800);
    var height = (rect && rect.height > 0) ? rect.height : (window.innerHeight || 400);
    var viewW = (typeof z !== "undefined" && z && z.camera && z.camera.view && z.camera.view.width > 0)
      ? z.camera.view.width
      : ((typeof z !== "undefined" && z && z.camera && z.camera.width > 0) ? z.camera.width : width);
    var viewH = (typeof z !== "undefined" && z && z.camera && z.camera.view && z.camera.view.height > 0)
      ? z.camera.view.height
      : ((typeof z !== "undefined" && z && z.camera && z.camera.height > 0) ? z.camera.height : height);
    return {
      left: left,
      top: top,
      width: width,
      height: height,
      viewW: viewW,
      viewH: viewH,
      scaleX: viewW / width,
      scaleY: viewH / height
    };
  },
  screenToWorld: function(sx, sy) {
    var m = this._getCanvasMetrics();
    var relX = sx - m.left;
    var relY = sy - m.top;
    var camX = (typeof z !== "undefined" && z && z.camera) ? z.camera.x : 0;
    var camY = (typeof z !== "undefined" && z && z.camera) ? z.camera.y : 0;
    var px = relX * m.scaleX;
    var py = relY * m.scaleY;
    return {
      x: camX + px,
      y: camY + py,
      px: px,
      py: py,
      relX: relX,
      relY: relY,
      scaleX: m.scaleX,
      scaleY: m.scaleY
    };
  },
  _syncPointers: function(pt) {
    var ptr = z.input.activePointer;
    var mp = z.input.mousePointer;
    if (ptr) {
      ptr.x = pt.px;
      ptr.y = pt.py;
      ptr.clientX = pt.relX;
      ptr.clientY = pt.relY;
      ptr.worldX = pt.x;
      ptr.worldY = pt.y;
    }
    if (mp && mp !== ptr) {
      mp.x = pt.px;
      mp.y = pt.py;
      mp.clientX = pt.relX;
      mp.clientY = pt.relY;
      mp.worldX = pt.x;
      mp.worldY = pt.y;
    }
  },
  _isOnMiniMap: function(pt) {
    try {
      var b = this._getMiniMapBounds();
      if (!b) return false;
      var pad = 12 * b.s;
      return pt.px >= b.left - pad && pt.px <= b.left + b.size + pad && pt.py >= b.top - pad && pt.py <= b.top + b.size + pad;
    } catch (e) {
      return false;
    }
  },
  setZoom: function(targetN) {
    try {
      if (typeof z === "undefined" || !z || !z.isRunning || typeof cg !== "function") return 1;
      var clamped = Math.max(0.55, Math.min(2.5, Number(targetN) || 1));
      var oldN = (typeof n === "number" && n > 0) ? n : 1;
      if (Math.abs(clamped - oldN) < 0.002) return oldN;
      var baseW = Math.max(320, window.innerWidth || 800);
      var baseH = Math.max(200, window.innerHeight || 400);
      var viewW = (z.camera && z.camera.view && z.camera.view.width > 0) ? z.camera.view.width : baseW * oldN;
      var viewH = (z.camera && z.camera.view && z.camera.view.height > 0) ? z.camera.view.height : baseH * oldN;
      var centerX = z.camera.x + viewW / 2;
      var centerY = z.camera.y + viewH / 2;
      n = clamped;
      window.__ST_shadowZoomingUntil = Date.now() + 260;
      var w = Math.max(320, Math.round(baseW * n));
      var h = Math.max(200, Math.round(baseH * n));
      if (z.renderer) {
        // Keep GPU backing framebuffer at constant ~1.05x CSS screen pixels at ALL zoom levels (0.4x..1.8x)
        var targetRes = Math.max(0.42, Math.min(2.0, 1.05 / n));
        z.renderer.resolution = targetRes;
        if (z.renderer.renderSession) {
          z.renderer.renderSession.resolution = targetRes;
        }
      }
      cg(w, h);
      z.renderer.resize(w, h);
      if (z.scale) {
        z.scale.scaleMode = Phaser.ScaleManager.EXACT_FIT;
      }
      var padB = (typeof xh === "number") ? xh : 300;
      var maxX = Math.max(0, z.world.width + padB - w);
      var maxY = Math.max(0, z.world.height + padB - h);
      z.camera.x = Math.max(-padB, Math.min(maxX, centerX - w / 2));
      z.camera.y = Math.max(-padB, Math.min(maxY, centerY - h / 2));
      this.refreshMinimap();
      return n;
    } catch (e) {
      if (window.__STLog) window.__STLog("ERR", "STEngine.setZoom: " + e.message);
      return (typeof n === "number") ? n : 1;
    }
  },
  panBy: function(screenDx, screenDy) {
    try {
      if (typeof z === "undefined" || !z || !z.camera) return;
      var m = this._getCanvasMetrics();
      bh = false;
      z.camera.x -= screenDx * m.scaleX;
      z.camera.y -= screenDy * m.scaleY;
      if (typeof wg === "function") wg();
    } catch (e) {}
  },
  disableEdgeScroll: function() {
    try { bh = false; } catch (e) {}
  },
  previewPlaceCenter: function() {
    var m = this._getCanvasMetrics();
    return this.previewPlaceAt(m.left + m.width / 2, m.top + m.height / 2);
  },
  previewPlaceAt: function(sx, sy) {
    try {
      if (!this.isPlacing()) return false;
      var pt = this.screenToWorld(sx, sy);
      var ptr = z.input.activePointer;
      var prevLeft = ptr.leftButton.isDown;
      var prevRight = ptr.rightButton.isDown;
      this._syncPointers(pt);
      ptr.leftButton.isDown = false;
      ptr.rightButton.isDown = false;
      if (typeof j !== "undefined" && j) {
        j.visible = true;
        j.alpha = 0.82;
        if (z.world && typeof z.world.bringToTop === "function") z.world.bringToTop(j);
      }
      window.__ST_MOBILE_PLACE_CONFIRM = false;
      if (typeof hn === "function") hn(ptr, pt.px, pt.py, false);
      ptr.leftButton.isDown = prevLeft;
      ptr.rightButton.isDown = prevRight;
      return true;
    } catch (e) {
      if (window.__STLog) window.__STLog("ERR", "previewPlaceAt: " + e.message);
      return false;
    }
  },
  confirmPlaceAt: function(sx, sy) {
    try {
      if (!this.isPlacing()) return "no_place";
      var pt = this.screenToWorld(sx, sy);
      var ptr = z.input.activePointer;
      var prevLeft = ptr.leftButton.isDown;
      var prevRight = ptr.rightButton.isDown;
      this._syncPointers(pt);
      ptr.leftButton.isDown = true;
      ptr.rightButton.isDown = false;
      if (typeof j !== "undefined" && j) {
        j.visible = true;
      }
      ji = undefined;
      window.__ST_MOBILE_PLACE_CONFIRM = true;
      if (typeof hn === "function") hn(ptr, pt.px, pt.py, false);
      window.__ST_MOBILE_PLACE_CONFIRM = false;
      ptr.leftButton.isDown = prevLeft;
      ptr.rightButton.isDown = prevRight;

      var stillPlacing = this._hasLiveGhost();
      if (!stillPlacing) {
        Xi = false;
        Sr = false;
        Ir = undefined;
        hn = undefined;
        ln = false;
        return "placed";
      }
      return "blocked";
    } catch (e) {
      window.__ST_MOBILE_PLACE_CONFIRM = false;
      if (window.__STLog) window.__STLog("ERR", "confirmPlaceAt: " + e.message);
      return "error";
    }
  },
  handleSingleTap: function(sx, sy) {
    try {
      if (!this.isInGame()) return "not_in_game";
      var pt = this.screenToWorld(sx, sy);
      var wx = pt.x, wy = pt.y;

      // Minimap tap -> pan camera there directly
      if (this._isOnMiniMap(pt)) {
        try {
          var b = this._getMiniMapBounds();
          var res = (typeof resolution === "number" && resolution > 0) ? resolution : 0.05;
          if (b) {
            var mx = (pt.px - b.left) / (res * b.s);
            var my = (pt.py - b.top) / (res * b.s);
            if (isFinite(mx) && isFinite(my)) {
              var m = this._getCanvasMetrics();
              z.camera.x = mx - m.viewW / 2;
              z.camera.y = my - m.viewH / 2;
              if (typeof wg === "function") wg();
              return "minimap";
            }
          }
        } catch (me) {}
      }

      var maxScale = Math.max(pt.scaleX, pt.scaleY);
      var selectedDroids = [];
      if (typeof X !== "undefined" && X && X.length > 0) {
        for (var xi = 0; xi < X.length; xi++) {
          var sel = X[xi];
          if (sel && sel.alive !== false && sel.unitName === "droid" && sel.player == nl) {
            selectedDroids.push(sel);
          }
        }
      }

      // Check if tap lands on a resource node (trees / ore)
      var hitResource = null;
      if (typeof N !== "undefined" && N) {
        var resPad = selectedDroids.length > 0 ? Math.min(6 * maxScale, 12) : 0;
        var bestResDist = Infinity;
        for (var rk in N) {
          var resObj = N[rk];
          var rb = resObj && resObj.bounds;
          if (!rb) continue;
          var resExact = wx >= rb.x && wx <= rb.x + rb.width && wy >= rb.y && wy <= rb.y + rb.height;
          var resNear = resExact || (resPad > 0 && wx >= rb.x - resPad && wx <= rb.x + rb.width + resPad &&
                                     wy >= rb.y - resPad && wy <= rb.y + rb.height + resPad);
          if (!resNear) continue;
          var rcx = rb.x + rb.width / 2;
          var rcy = rb.y + rb.height / 2;
          var rd = Math.hypot(wx - rcx, wy - rcy);
          if (resExact || !hitResource || rd < bestResDist) {
            hitResource = resObj;
            bestResDist = rd;
            if (resExact) break;
          }
        }
      }

      // Tight, accurate hitboxes:
      // - Buildings: strict exact bounds (no invisible border around structures)
      // - Mobile units: exact bounds, plus tiny forgiveness (max 5 world px / 3 screen px) ONLY when no worker is selected
      var unitPad = (selectedDroids.length > 0 || hitResource) ? 0 : Math.min(3.5 * maxScale, 6);
      var hitUnits = [];
      var hitBuildings = [];
      U.forEachAlive(function(e) {
        if (!e || e.alive === false || e.player != nl) return;
        var rect = A(e);
        if (!rect) return;
        var isBldg = (e.objectType === "building" || e.unitType === "building");
        var exactHit = (wx >= rect.x && wx <= rect.x + rect.width &&
                        wy >= rect.y && wy <= rect.y + rect.height);
        var uPad = isBldg ? 0 : unitPad;
        var nearHit = exactHit || (uPad > 0 && wx >= rect.x - uPad && wx <= rect.x + rect.width + uPad &&
                                   wy >= rect.y - uPad && wy <= rect.y + rect.height + uPad);
        if (!nearHit) return;
        var cx = rect.x + rect.width / 2;
        var cy = rect.y + rect.height / 2;
        var entry = {
          entity: e,
          exactHit: exactHit,
          area: Math.max(1, rect.width * rect.height),
          dist: Math.hypot(wx - cx, wy - cy)
        };
        if (isBldg) {
          hitBuildings.push(entry);
        } else {
          hitUnits.push(entry);
        }
      });

      var sortHits = function(a, b) {
        if (a.exactHit !== b.exactHit) return a.exactHit ? -1 : 1;
        if (Math.abs(a.dist - b.dist) > 4 * maxScale) return a.dist - b.dist;
        return a.area - b.area;
      };
      hitUnits.sort(sortHits);
      hitBuildings.sort(sortHits);

      var unfinishedBldg = null;
      for (var bi = 0; bi < hitBuildings.length; bi++) {
        if (hitBuildings[bi].entity.finishedBuilding === false) {
          unfinishedBldg = hitBuildings[bi].entity;
          break;
        }
      }

      var unselectedExactUnit = null;
      for (var ui = 0; ui < hitUnits.length; ui++) {
        if (hitUnits[ui].exactHit && !hitUnits[ui].entity.selected) {
          unselectedExactUnit = hitUnits[ui].entity;
          break;
        }
      }

      // If worker droid(s) are selected and the user taps a resource node (trees / ore),
      // immediately send the worker(s) to harvest instead of switching selection to a nearby unit!
      if (selectedDroids.length > 0 && hitResource && !unselectedExactUnit &&
          typeof hv === "function" && (typeof T === "undefined" || !T)) {
        this._syncPointers(pt);
        for (var rdi = 0; rdi < selectedDroids.length; rdi++) {
          var wd = selectedDroids[rdi];
          if (typeof Ym === "function") Ym(wd);
          if (typeof Dv === "function") Dv(wd);
          wd.qPaths = [];
          wd.unitToBuild = undefined;
          wd.goToTarget = undefined;
          wd.clickTargetingUnit = undefined;
          wd.clickedToGoTo = undefined;
          wd.targetingSilo = undefined;
          wd.requestingBuilding = false;
          hv(wd, hitResource);
        }
        if (typeof jo !== "undefined" && jo) {
          jo.x = wx;
          jo.y = wy;
          jo.visible = true;
          try { jo.play("click"); } catch (je) {}
        }
        if (window.__STLog) {
          window.__STLog("INPUT", "Harvest " + (hitResource.resourceType || "resource") + " with " + selectedDroids.length + " droid(s)");
        }
        return "order";
      }

      // If builder droid(s) are selected and the user taps an unfinished friendly building
      // (without directly tapping an unselected mobile unit standing on top of it),
      // redirect the droid(s) straight back to construct that building instead of selecting it.
      if (selectedDroids.length > 0 && unfinishedBldg && !unselectedExactUnit &&
          typeof k_ === "function" && (typeof T === "undefined" || !T)) {
        this._syncPointers(pt);
        for (var di = 0; di < selectedDroids.length; di++) {
          var d = selectedDroids[di];
          if (typeof Ym === "function") Ym(d);
          if (typeof Dv === "function") Dv(d);
          d.qPaths = [];
          d.unitToBuild = undefined;
          d.goToTarget = undefined;
          d.clickTargetingUnit = undefined;
          d.clickedToGoTo = undefined;
          d.targetingSilo = undefined;
          d.harvestingResource = undefined;
          d.requestingBuilding = false;
          k_(d, unfinishedBldg);
        }
        if (typeof jo !== "undefined" && jo) {
          jo.x = unfinishedBldg.x;
          jo.y = unfinishedBldg.y;
          jo.visible = true;
          try { jo.play("click"); } catch (je) {}
        }
        if (window.__STLog) {
          window.__STLog("INPUT", "Resume build " + unfinishedBldg.unitName + " (#" + unfinishedBldg.uid + ") with " + selectedDroids.length + " droid(s)");
        }
        return "order";
      }

      // Prefer exact mobile units over buildings when they overlap; never select via distant padding.
      var hitFriendly = null;
      var bestUnit = hitUnits.length > 0 ? hitUnits[0] : null;
      var bestBldg = hitBuildings.length > 0 ? hitBuildings[0] : null;
      if (unselectedExactUnit) {
        hitFriendly = unselectedExactUnit;
      } else if (bestUnit && (!bestBldg || bestUnit.exactHit)) {
        hitFriendly = bestUnit.entity;
      } else if (bestBldg) {
        hitFriendly = bestBldg.entity;
      }

      if (hitFriendly) {
        this._syncPointers(pt);
        Nd(true);
        Td(hitFriendly);
        if (hitFriendly.unitType === "building" && hitFriendly.finishedBuilding === false) {
          if (typeof $ === "function") {
            $("#command_window_container").css({ visibility: "hidden" });
            $(".unit_menu").css({ display: "none" });
          }
        } else if (typeof Cd === "function") {
          try { Cd(hitFriendly); } catch (ce) {}
        }
        if (window.__STLog) window.__STLog("INPUT", "Selected " + hitFriendly.unitName + " (#" + hitFriendly.uid + ")");
        return "select:" + hitFriendly.unitName;
      }
      if (typeof X !== "undefined" && X && X.length > 0) {
        var ptr = z.input.activePointer;
        var mp = z.input.mousePointer;
        var prevX = ptr.x, prevY = ptr.y, prevWX = ptr.worldX, prevWY = ptr.worldY;
        var prevMPX = mp ? mp.x : 0, prevMPY = mp ? mp.y : 0, prevMPWX = mp ? mp.worldX : 0, prevMPWY = mp ? mp.worldY : 0;
        var prevL = ptr.leftButton.isDown, prevR = ptr.rightButton.isDown, prevTD = ptr.rightButton.timeDown;

        this._syncPointers(pt);
        // Ensure vehicles and building rally points use the EXACT tapped world coordinates
        if (typeof jo !== "undefined" && jo) {
          jo.x = wx;
          jo.y = wy;
          jo.visible = true;
          try { jo.play("click"); } catch (je) {}
        }
        // Prevent zd(Ol) from silently dropping repeat taps near the same tile
        if (typeof Ol !== "undefined" && Ol) {
          Ol.x = -999999;
          Ol.y = -999999;
        }
        ln = false;
        li = undefined;
        ptr.leftButton.isDown = false;
        ptr.rightButton.isDown = true;
        ptr.rightButton.timeDown = Date.now();
        if (typeof Vd === "function") Vd();
        // Force jo back to exact tapped coordinate before lc()/tc() executes
        if (typeof jo !== "undefined" && jo) {
          jo.x = wx;
          jo.y = wy;
        }
        if (typeof lc === "function") lc();

        ptr.rightButton.isDown = prevR;
        ptr.leftButton.isDown = prevL;
        ptr.rightButton.timeDown = prevTD;
        ptr.x = prevX; ptr.y = prevY; ptr.worldX = prevWX; ptr.worldY = prevWY;
        if (mp && mp !== ptr) {
          mp.x = prevMPX; mp.y = prevMPY; mp.worldX = prevMPWX; mp.worldY = prevMPWY;
        }
        if (window.__STLog) {
          window.__STLog("INPUT", "Order @ world(" + Math.round(wx) + "," + Math.round(wy) + ") cam(" + Math.round(z.camera.x) + "," + Math.round(z.camera.y) + ") n=" + (typeof n === "number" ? n.toFixed(2) : "1"));
        }
        return "order";
      }
      return "empty";
    } catch (e) {
      if (window.__STLog) window.__STLog("ERR", "handleSingleTap: " + e.message);
      return "error";
    }
  },
  selectInScreenRect: function(x1, y1, x2, y2) {
    try {
      if (!this.isInGame()) return 0;
      var minSX = Math.min(x1, x2), minSY = Math.min(y1, y2);
      var maxSX = Math.max(x1, x2), maxSY = Math.max(y1, y2);
      var p1 = this.screenToWorld(minSX, minSY);
      var p2 = this.screenToWorld(maxSX, maxSY);
      var rect = new Phaser.Rectangle(p1.x, p1.y, Math.max(8, p2.x - p1.x), Math.max(8, p2.y - p1.y));
      var combat = [];
      var droids = [];
      var building = null;
      U.forEachAlive(function(e) {
        if (e.player != nl) return;
        var b = e.body ? e.body : A(e);
        if (!b) return;
        if (!Phaser.Rectangle.intersects(rect, b)) return;
        if (e.objectType == "building" || e.unitType == "building") {
          building = e;
        } else if (e.unitName == "droid") {
          droids.push(e);
        } else if (e.unitType == "vehicle" || e.unitType == "aircraft") {
          combat.push(e);
        }
      });
      Nd(true);
      var chosen = combat.length > 0 ? combat : (droids.length > 0 ? droids : (building ? [building] : []));
      for (var k = 0; k < chosen.length; k++) {
        Td(chosen[k]);
      }
      if (chosen.length === 1 && typeof Cd === "function") {
        try { Cd(chosen[0]); } catch (ce) {}
      }
      if (typeof wd === "function") wd();
      if (window.__STLog) window.__STLog("INPUT", "Box selected " + chosen.length + " units");
      return chosen.length;
    } catch (e) {
      if (window.__STLog) window.__STLog("ERR", "selectInScreenRect: " + e.message);
      return 0;
    }
  },
  cancelOrDeselect: function() {
    try {
      if (this.isPlacing()) {
        if (typeof z !== "undefined" && z.sound) z.sound.play("cancel", 0.25);
        if (typeof tm === "function") tm();
        Xi = false;
        Sr = false;
        Ir = undefined;
        hn = undefined;
        if (window.__STLog) window.__STLog("INPUT", "Cancelled building placement");
        return "cancel_place";
      }
      Xi = false;
      Sr = false;
      Ir = undefined;
      if (typeof Nd === "function") Nd(true);
      if (typeof $ === "function") {
        $("#command_window_container").css({ visibility: "hidden" });
        $(".unit_menu").css({ display: "none" });
        $("#unit_info").hide();
      }
      if (window.__STLog) window.__STLog("INPUT", "Cleared selection");
      return "deselect";
    } catch (e) {
      if (window.__STLog) window.__STLog("ERR", "cancelOrDeselect: " + e.message);
      return "error";
    }
  },
  hasUnfinishedBuildingSelected: function() {
    try {
      if (!this.isInGame()) return false;
      if (typeof T !== "undefined" && T) return false;
      if (typeof X === "undefined" || !X || X.length === 0) return false;
      for (var i = 0; i < X.length; i++) {
        var e = X[i];
        if (e && e.alive !== false && e.player == nl &&
            e.unitType === "building" && e.finishedBuilding === false) {
          return true;
        }
      }
      return false;
    } catch (err) {
      return false;
    }
  },
  cancelSelectedBuilding: function() {
    try {
      if (!this.isInGame()) return false;
      if (typeof T !== "undefined" && T) return false;
      if (typeof X === "undefined" || !X || X.length === 0) return false;
      var targets = [];
      for (var i = 0; i < X.length; i++) {
        var e = X[i];
        if (e && e.alive !== false && e.player == nl &&
            e.unitType === "building" && e.finishedBuilding === false) {
          targets.push(e);
        }
      }
      if (targets.length === 0) return false;
      if (typeof pd === "function") pd();
      var cancelled = 0;
      for (var k = 0; k < targets.length; k++) {
        var b = targets[k];
        if (b && b.alive !== false && typeof Sd === "function") {
          Sd(b);
          cancelled++;
          if (window.__STLog) window.__STLog("INPUT", "Cancelled building " + b.unitName + " (#" + b.uid + ")");
        }
      }
      if (cancelled > 0) {
        if (typeof Nd === "function") Nd(true);
        if (typeof $ === "function") {
          $("#command_window_container").css({ visibility: "hidden" });
          $(".unit_menu").css({ display: "none" });
          $("#unit_info").hide();
        }
        return true;
      }
      return false;
    } catch (err) {
      if (window.__STLog) window.__STLog("ERR", "cancelSelectedBuilding: " + err.message);
      return false;
    }
  },
  startTutorial: function() {
    try {
      if (typeof playerSettings === "undefined" || typeof Vx !== "function") {
        if (window.__STLog) window.__STLog("ERR", "startTutorial: engine lobby not ready");
        return false;
      }
      playerSettings["Show Tutorial"] = true;
      try {
        localStorage.setItem("st_player_settings", JSON.stringify(playerSettings));
      } catch (se) {}
      if (window.__STLog) window.__STLog("INFO", "Launching original Strike Tactics tutorial");
      Vx();
      return true;
    } catch (e) {
      if (window.__STLog) window.__STLog("ERR", "startTutorial: " + e.message);
      return false;
    }
  },
  getRoomState: function() {
    try {
      if (typeof F === "undefined" || !F || typeof F.players !== "object") return null;
      var players = [];
      for (var k in F.players) {
        var p = F.players[k];
        if (!p || typeof p !== "object") continue;
        players.push({
          key: k,
          playerName: p.playerName || k,
          player: Number(p.player) || 0,
          team: Number(p.team) || 0,
          isAI: !!p.isAI,
          isObserver: !!p.isObserver || Number(p.team) === 0
        });
      }
      return {
        index: F.index,
        maxPlayers: Number(F.maxPlayers) || 4,
        playerName: typeof playerName !== "undefined" ? playerName : "",
        authority: F.authority || "",
        players: players
      };
    } catch (e) {
      return null;
    }
  },
  emitRoomEvent: function(name, arg1, arg2) {
    try {
      if (typeof Y === "undefined" || !Y || typeof Y.emit !== "function") return false;
      if (arg2 !== undefined) {
        Y.emit(name, arg1, arg2);
      } else if (arg1 !== undefined) {
        Y.emit(name, arg1);
      } else {
        Y.emit(name);
      }
      return true;
    } catch (e) {
      if (window.__STLog) window.__STLog("ERR", "emitRoomEvent: " + e.message);
      return false;
    }
  },
  isEditorMode: function() {
    return typeof mode !== "undefined" && mode === "editor";
  },
  getEditorTool: function() {
    if (!this.isEditorMode()) return "none";
    var wMode = typeof W !== "undefined" ? W : "";
    if (wMode === "texture" && typeof Dg === "function" && typeof j !== "undefined" && j && j.exists !== false) {
      return "texture";
    }
    if (wMode === "gameObject" && typeof _i === "function" && typeof wi !== "undefined" && wi && wi.exists !== false && wi.isPlacingObject) {
      return "gameObject";
    }
    return "none";
  },
  editorPanBy: function(screenDx, screenDy) {
    try {
      if (typeof z === "undefined" || !z || !z.camera) return;
      var m = this._getCanvasMetrics();
      if (typeof bh !== "undefined") bh = false;
      z.camera.x -= screenDx * m.scaleX;
      z.camera.y -= screenDy * m.scaleY;
      if (typeof wg === "function") wg();
    } catch (e) {}
  },
  editorPreviewAt: function(sx, sy) {
    try {
      var tool = this.getEditorTool();
      if (tool === "none") return false;
      var pt = this.screenToWorld(sx, sy);
      var ptr = z.input.activePointer;
      var prevL = ptr.leftButton.isDown;
      var prevR = ptr.rightButton.isDown;
      this._syncPointers(pt);
      ptr.leftButton.isDown = false;
      ptr.rightButton.isDown = false;
      window.__ST_MOBILE_PLACE_CONFIRM = false;
      if (tool === "texture" && typeof Dg === "function") {
        Dg(ptr, pt.px, pt.py, false);
      } else if (tool === "gameObject" && typeof _i === "function") {
        _i(ptr, pt.px, pt.py, false);
      }
      ptr.leftButton.isDown = prevL;
      ptr.rightButton.isDown = prevR;
      return true;
    } catch (e) {
      return false;
    }
  },
  editorTapAt: function(sx, sy, forceSpacing) {
    try {
      var tool = this.getEditorTool();
      if (tool === "none") return "none";
      var pt = this.screenToWorld(sx, sy);
      var ptr = z.input.activePointer;
      var prevL = ptr.leftButton.isDown;
      var prevR = ptr.rightButton.isDown;
      this._syncPointers(pt);
      ptr.leftButton.isDown = true;
      ptr.rightButton.isDown = false;
      if (!forceSpacing) {
        if (typeof ji !== "undefined") ji = [];
        if (typeof wr !== "undefined") wr = 0;
      }
      window.__ST_MOBILE_PLACE_CONFIRM = true;
      if (tool === "texture" && typeof Dg === "function") {
        Dg(ptr, pt.px, pt.py, false);
      } else if (tool === "gameObject" && typeof _i === "function") {
        _i(ptr, pt.px, pt.py, false);
      }
      window.__ST_MOBILE_PLACE_CONFIRM = false;
      ptr.leftButton.isDown = prevL;
      ptr.rightButton.isDown = prevR;
      return tool;
    } catch (e) {
      window.__ST_MOBILE_PLACE_CONFIRM = false;
      if (window.__STLog) window.__STLog("ERR", "editorTapAt: " + e.message);
      return "error";
    }
  },
  editorCancelTool: function() {
    try {
      if (typeof Dg === "function" && typeof z !== "undefined" && z && z.input) {
        z.input.deleteMoveCallback(Dg, window);
      }
      if (typeof _i === "function" && typeof z !== "undefined" && z && z.input) {
        z.input.deleteMoveCallback(_i, window);
      }
      if (typeof wi !== "undefined" && wi) {
        try { wi.destroy(); } catch (we) {}
        wi.isPlacingObject = false;
      }
      if (typeof j !== "undefined" && j) {
        try { j.destroy(); } catch (je) {}
      }
      if (typeof Xi !== "undefined") Xi = false;
      if (typeof W !== "undefined") W = "";
      if (typeof ji !== "undefined") ji = [];
      return true;
    } catch (e) {
      return false;
    }
  },
  editorAdjustBrush: function(delta) {
    try {
      if (typeof j === "undefined" || !j || !j.scale) return 1;
      var next = Math.max(0.3, Math.min(4.0, (j.scale.x || 1) + Number(delta || 0)));
      j.scale.set(next);
      return next;
    } catch (e) {
      return 1;
    }
  },
  editorExitToLobby: function() {
    try {
      window.location.href = window.__ST_ASSET_DOWNLOADER_MODE ? "/play?mode=editor" : "/play";
      return true;
    } catch (e) {
      return false;
    }
  },
  editorTestMap: function() {
    try {
      if (window.__ST_ASSET_DOWNLOADER_MODE && typeof P !== "undefined" && P) {
        var seen = {};
        Object.keys(P).forEach(function(k) {
          var th = P[k] && P[k].thumb;
          if (th && !seen[th]) {
            seen[th] = true;
            var img = new Image();
            img.src = th;
          }
        });
      }
      if (typeof jm === "function") {
        jm();
        if (window.__STLog) window.__STLog("INFO", "Launched map test from Map Editor");
        return true;
      }
      return false;
    } catch (e) {
      if (window.__STLog) window.__STLog("ERR", "editorTestMap: " + e.message);
      return false;
    }
  },
  setEnginePlayerName: function(name) {
    try {
      if (typeof playerName !== "undefined" && name) {
        playerName = String(name).trim().slice(0, 20);
      }
      return typeof playerName !== "undefined" ? playerName : "";
    } catch (e) {
      return "";
    }
  },
  ensureMapForRoom: function(roomObj, cb) {
    try {
      if (!roomObj || !roomObj.url) { if (cb) cb(); return; }
      if (typeof L !== "undefined" && L[roomObj.url] && L[roomObj.url].settings) {
        if (cb) cb();
        return;
      }
      var ensureFallback = function() {
        if (typeof L !== "undefined" && (!L[roomObj.url] || !L[roomObj.url].settings) && roomObj.mapSettings) {
          L[roomObj.url] = { settings: roomObj.mapSettings };
        }
      };
      fetch(roomObj.url)
        .then(function(r) { return r.json(); })
        .then(function(data) {
          if (typeof L !== "undefined" && data && data.settings) {
            L[roomObj.url] = data;
          } else {
            ensureFallback();
          }
          if (cb) cb();
        })
        .catch(function() {
          ensureFallback();
          if (cb) cb();
        });
    } catch (e) {
      if (cb) cb();
    }
  },
  togglePlayersTab: function() {
    try {
      if (!this.isInGame()) return false;
      if (typeof Dw === "function") {
        Dw(true);
        return true;
      }
      return false;
    } catch (e) {
      if (window.__STLog) window.__STLog("ERR", "togglePlayersTab: " + e.message);
      return false;
    }
  },
  setPaused: function(paused) {
    try {
      if (typeof z !== "undefined" && z) {
        z.paused = !!paused;
        return true;
      }
      return false;
    } catch (e) {
      return false;
    }
  },
  revealAllFog: function() {
    try {
      if (typeof xb === "function") {
        xb();
      }
      if (typeof miniMap !== "undefined" && miniMap && miniMap.fowImage) {
        miniMap.fowImage.visible = false;
      }
      if (typeof fogOfWar !== "undefined" && fogOfWar) {
        fogOfWar.visible = false;
      }
      return true;
    } catch (e) {
      return false;
    }
  },
  exportBattleSnapshot: function() {
    try {
      var units = [];
      if (typeof U !== "undefined" && U && typeof U.forEachAlive === "function") {
        U.forEachAlive(function(u) {
          if (!u || u.uid == null || !u.unitName) return;
          var ux = Math.round(u.x || 0);
          var uy = Math.round(u.y || 0);
          var goTo = null;
          var cand = null;
          if (u.qPaths && u.qPaths.length > 0 && Array.isArray(u.qPaths[0]) && u.qPaths[0].length >= 2) {
            cand = [Math.round(u.qPaths[0][0]), Math.round(u.qPaths[0][1])];
          } else if (u.lastDestination && typeof u.lastDestination.x === "number" && typeof u.lastDestination.y === "number") {
            cand = [Math.round(u.lastDestination.x), Math.round(u.lastDestination.y)];
          } else if (u.goToTarget && typeof u.goToTarget.x === "number" && typeof u.goToTarget.y === "number") {
            cand = [Math.round(u.goToTarget.x), Math.round(u.goToTarget.y)];
          }
          if (cand && Math.hypot(cand[0] - ux, cand[1] - uy) > 12) {
            goTo = cand;
          }
          var vx = (u.body && u.body.velocity && isFinite(u.body.velocity.x)) ? Number(u.body.velocity.x.toFixed(1)) : 0;
          var vy = (u.body && u.body.velocity && isFinite(u.body.velocity.y)) ? Number(u.body.velocity.y.toFixed(1)) : 0;
          units.push({
            uid: u.uid,
            unitName: u.unitName,
            x: ux,
            y: uy,
            vx: vx,
            vy: vy,
            goTo: goTo,
            hp: typeof u.health === "number" ? Math.round(u.health) : null,
            rot: typeof u.rotation === "number" ? Number(u.rotation.toFixed(3)) : 0,
            playerNum: u.player || u.playerNum || 1,
            playerKey: u.playerKey || "",
            team: u.team != null ? u.team : (u.player || 1),
            finished: u.finishedBuilding !== false,
            isAI: !!u.isAI,
            anim: typeof u.lastAnim === "string" ? u.lastAnim : null,
            buildUid: (u.unitToBuild && u.unitToBuild.uid != null) ? u.unitToBuild.uid : null
          });
        });
      }
      var resMap = {};
      if (typeof F !== "undefined" && F && F.players) {
        for (var pk in F.players) {
          var pl = F.players[pk];
          if (pl && typeof pl === "object" && pl.resources) {
            resMap[pk] = {
              ore: pl.resources.ore || 0,
              carbon: pl.resources.carbon || 0,
              energy: pl.resources.energy || 0
            };
          }
        }
      }
      return { ts: Date.now(), units: units, resources: resMap };
    } catch (e) {
      return { ts: Date.now(), units: [], resources: {} };
    }
  },
  applyBattleSnapshot: function(snap, attempt) {
    try {
      if (!snap || typeof snap !== "object") return false;
      var tries = attempt || 0;
      if (!this.isInGame() || typeof U === "undefined" || !U || typeof staticGrid === "undefined" || !staticGrid || typeof enemyPlayers === "undefined") {
        if (tries < 25) {
          var self = this;
          setTimeout(function() { self.applyBattleSnapshot(snap, tries + 1); }, 400);
        } else if (window.__STLog) {
          window.__STLog("WARN", "applyBattleSnapshot timed out waiting for world");
        }
        return false;
      }
      if (typeof Oi !== "undefined") {
        Oi = Date.now();
      }
      if (snap.resources && typeof F !== "undefined" && F && F.players) {
        for (var pk in snap.resources) {
          if (F.players[pk] && typeof F.players[pk] === "object") {
            F.players[pk].resources = snap.resources[pk];
          }
        }
      }
      if (!Array.isArray(snap.units)) return true;
      var appliedCount = 0;
      for (var i = 0; i < snap.units.length; i++) {
        var su = snap.units[i];
        if (!su || su.uid == null || !su.unitName) continue;
        if (typeof I !== "undefined" && !I[su.unitName]) continue;
        var unitObj = (typeof enemyPlayers !== "undefined" && enemyPlayers[su.uid]) || null;
        if (!unitObj && typeof U !== "undefined" && U && typeof U.iterate === "function") {
          unitObj = U.iterate("uid", su.uid, 2);
          if (unitObj && typeof enemyPlayers !== "undefined") {
            enemyPlayers[su.uid] = unitObj;
          }
        }
        var isNew = false;
        if (!unitObj || !unitObj.alive) {
          if (typeof Nw === "function") {
            try {
              var pKey = su.playerKey || "";
              var pNum = su.playerNum || 1;
              var pTeam = su.team != null ? su.team : pNum;
              if (pKey && typeof F !== "undefined" && F && F.players && !F.players[pKey]) {
                F.players[pKey] = {
                  isAI: !!su.isAI,
                  isObserver: false,
                  player: pNum,
                  team: pTeam,
                  playerName: pKey,
                  playerKey: pKey,
                  dm: 1,
                  dr: 1,
                  resources: { ore: 0, carbon: 0, energy: 0 }
                };
              }
              unitObj = Nw(
                su.unitName,
                su.x || 0,
                su.y || 0,
                su.uid,
                pTeam,
                undefined,
                pNum,
                pKey,
                su.finished !== false
              );
              isNew = !!unitObj;
            } catch (e2) {}
          }
        } else {
          if (typeof su.x === "number" && typeof su.y === "number") {
            var drift = Math.hypot((unitObj.x || 0) - su.x, (unitObj.y || 0) - su.y);
            if (!su.goTo || drift > 120) {
              if (unitObj.networkMoveTween && unitObj.networkMoveTween.isRunning) {
                try { unitObj.networkMoveTween.stop(); } catch (te) {}
              }
              unitObj.x = su.x;
              unitObj.y = su.y;
            }
          }
          if (su.finished === true && unitObj.finishedBuilding === false && typeof n1 === "function" && !unitObj.isAuth) {
            try { n1(unitObj); } catch (fe) {}
          }
        }
        if (unitObj) {
          if (typeof su.hp === "number") unitObj.health = su.hp;
          if (typeof su.rot === "number") unitObj.rotation = su.rot;
          if (typeof su.isAI === "boolean") unitObj.isAI = su.isAI;
          unitObj.appliedFirstPosition = true;
          if (!Array.isArray(unitObj.lastNetworkGoTo)) {
            unitObj.lastNetworkGoTo = [NaN, NaN];
          }
          if (typeof Ww === "function") {
            unitObj.isAuth = Ww(unitObj);
          }
          if (!unitObj.isAuth) {
            if (unitObj.unitType === "aircraft" && unitObj.body && unitObj.body.velocity) {
              if (typeof su.vx === "number") unitObj.body.velocity.x = su.vx;
              if (typeof su.vy === "number") unitObj.body.velocity.y = su.vy;
            } else if (unitObj.unitType !== "building" && Array.isArray(su.goTo) && su.goTo.length >= 2 && typeof Vw === "function") {
              var gDist = Math.hypot((unitObj.x || 0) - su.goTo[0], (unitObj.y || 0) - su.goTo[1]);
              if (gDist > 16) {
                unitObj.lastNetworkGoTo = [NaN, NaN];
                try { Vw(unitObj, su.goTo, su.x || unitObj.x, su.y || unitObj.y); } catch (ve) {}
              }
            } else if (isNew && unitObj.networkMoveTween && unitObj.networkMoveTween.isRunning) {
              try { unitObj.networkMoveTween.stop(); } catch (te2) {}
            }
            if (su.anim && typeof gv === "function") {
              try { gv(unitObj, su.anim); } catch (ae) {}
            }
            if (unitObj.unitName === "droid" && su.buildUid != null && typeof enemyPlayers !== "undefined") {
              var buildTarget = enemyPlayers[su.buildUid];
              if (buildTarget && buildTarget.alive !== false && !buildTarget.finishedBuilding) {
                try {
                  if (typeof Jm === "function") Jm(unitObj, buildTarget);
                  if (typeof sv === "function") sv(unitObj);
                } catch (be) {}
              }
            }
          }
          appliedCount++;
        }
      }
      if (typeof this.revealAllFog === "function") this.revealAllFog();
      if (window.__STLog) window.__STLog("NET", "Applied spectate snapshot (" + appliedCount + "/" + snap.units.length + " units)");
      return true;
    } catch (e) {
      if (window.__STLog) window.__STLog("WARN", "applyBattleSnapshot: " + e.message);
      return false;
    }
  },
  getBuildItemTooltipHtml: function(itemKey) {
    try {
      if (!itemKey || typeof eb !== "function") return "";
      return String(eb(itemKey) || "");
    } catch (e) {
      return "";
    }
  },
  getSelectedCommandUnitKey: function() {
    try {
      if (typeof X === "undefined" || !X || X.length === 0) return "";
      var u = (typeof f !== "undefined" && f && f.selected && X.indexOf(f) !== -1) ? f : X[0];
      if (!u || !u.unitName) return "";
      return u.unitName + ":" + (u.uid != null ? u.uid : "");
    } catch (e) {
      return "";
    }
  },
  scrubGhostGrid: function() {
    try {
      return typeof window.__ST_scrubGhostGrid === "function" ? window.__ST_scrubGhostGrid() : 0;
    } catch (e) {
      return 0;
    }
  },
  getPerfSnapshot: function() {
    try {
      var snap = {
        ts: Date.now(),
        inGame: this.isInGame(),
        fps: 0,
        rafFps: 0,
        maxFrameMs: 0,
        avgFrameMs: 0,
        spikes80: 0,
        matchSec: 0,
        jsUsedMb: -1,
        jsTotalMb: -1,
        jsLimitMb: -1,
        unitsTotal: 0,
        unitsPlayer: 0,
        unitsEnemy: 0,
        droids: 0,
        droidsMining: 0,
        droidsReturning: 0,
        droidsBuilding: 0,
        droidsIdle: 0,
        vehicles: 0,
        aircraft: 0,
        buildings: 0,
        pathBusy: 0,
        tweensActive: 0,
        tweensPending: 0,
        timersActive: 0,
        lockedTiles: 0,
        resourcesLeft: 0,
        enemyMapKeys: 0,
        gridW: 0,
        gridH: 0,
        zoom: this.getZoom(),
        canvasW: 0,
        canvasH: 0,
        viewW: 0,
        viewH: 0,
        rendererRes: 1,
        rendererType: "",
        dpr: (typeof window !== "undefined" && window.devicePixelRatio) ? Math.round(window.devicePixelRatio * 100) / 100 : 1,
        shadowsOn: !window.__ST_mobileNoShadows,
        tweensTree: 0,
        tweensBop: 0,
        tweensOther: 0,
        particles: 0,
        corpsesOn: 0
      };
      if (typeof z !== "undefined" && z && z.time) {
        snap.fps = Number(z.time.fps) || 0;
        if (typeof z.time.totalElapsedSeconds === "function") {
          snap.matchSec = Math.max(0, Math.round(z.time.totalElapsedSeconds()));
        }
        if (z.time.events && Array.isArray(z.time.events.events)) {
          snap.timersActive = z.time.events.events.length;
        }
      }
      var tr = window.__ST_perfTracker;
      if (tr) {
        if (tr.frames > 0) {
          snap.avgFrameMs = Math.round((tr.sumMs / tr.frames) * 10) / 10;
          snap.rafFps = snap.avgFrameMs > 0 ? Math.round(1000 / snap.avgFrameMs) : 0;
        }
        snap.maxFrameMs = Math.round(tr.maxMs * 10) / 10;
        snap.spikes80 = tr.spikes80;
        tr.frames = 0;
        tr.sumMs = 0;
        tr.maxMs = 0;
        tr.spikes80 = 0;
      }
      if (typeof performance !== "undefined" && performance.memory) {
        snap.jsUsedMb = Math.round((performance.memory.usedJSHeapSize / 1048576) * 10) / 10;
        snap.jsTotalMb = Math.round((performance.memory.totalJSHeapSize / 1048576) * 10) / 10;
        snap.jsLimitMb = Math.round((performance.memory.jsHeapSizeLimit / 1048576) * 10) / 10;
      }
      if (typeof z !== "undefined" && z) {
        if (z.canvas) {
          snap.canvasW = z.canvas.width || 0;
          snap.canvasH = z.canvas.height || 0;
        }
        if (z.camera && z.camera.view) {
          snap.viewW = Math.round(z.camera.view.width || 0);
          snap.viewH = Math.round(z.camera.view.height || 0);
        }
        if (z.renderer) {
          snap.rendererRes = Math.round((z.renderer.resolution || 1) * 100) / 100;
        }
        snap.rendererType = z.renderType === 2 ? "GL" : (z.renderType === 1 ? "CANVAS" : String(z.renderType || "?"));
      }
      if (typeof z !== "undefined" && z && z.tweens) {
        if (Array.isArray(z.tweens._tweens)) {
          snap.tweensActive = z.tweens._tweens.length;
          for (var twi = 0; twi < z.tweens._tweens.length; twi++) {
            var tw = z.tweens._tweens[twi];
            var tgt = tw && tw.target;
            if (tgt && tgt.objectType === "plant") snap.tweensTree++;
            else if (tgt && (typeof tgt.distanceX === "number" || (tgt.parent && tgt.parent.bopTween === tw))) snap.tweensBop++;
            else snap.tweensOther++;
          }
        }
        if (Array.isArray(z.tweens._add)) snap.tweensPending = z.tweens._add.length;
      }
      if (typeof manager !== "undefined" && manager && Array.isArray(manager.emitters)) {
        var pc = 0;
        for (var ei = 0; ei < manager.emitters.length; ei++) {
          var em = manager.emitters[ei];
          if (em && em.list && typeof em.list.length === "number") pc += em.list.length;
          else if (em && Array.isArray(em.children)) pc += em.children.length;
        }
        snap.particles = pc;
      }
      if (typeof on !== "undefined" && on && typeof on === "object") {
        var ck = 0;
        for (var ok in on) ck++;
        snap.corpsesOn = ck;
      }
      if (window.__ST_lockedNodes && typeof window.__ST_lockedNodes.size === "number") {
        snap.lockedTiles = window.__ST_lockedNodes.size;
      }
      if (typeof staticGrid !== "undefined" && staticGrid && staticGrid.nodes) {
        snap.gridH = staticGrid.nodes.length;
        snap.gridW = (snap.gridH > 0 && staticGrid.nodes[0]) ? staticGrid.nodes[0].length : 0;
      }
      if (typeof N !== "undefined" && N) {
        var rk = 0;
        for (var nk in N) rk++;
        snap.resourcesLeft = rk;
      }
      if (typeof enemyPlayers !== "undefined" && enemyPlayers) {
        var ek = 0;
        for (var epk in enemyPlayers) ek++;
        snap.enemyMapKeys = ek;
      }
      var myPlayer = (typeof nl !== "undefined") ? nl : -1;
      if (typeof U !== "undefined" && U && typeof U.forEachAlive === "function") {
        U.forEachAlive(function(u) {
          if (!u) return;
          snap.unitsTotal++;
          if (u.player == myPlayer) snap.unitsPlayer++;
          else snap.unitsEnemy++;
          if (u.lookingForPathInWorldGrid || (u.timesWaited && u.timesWaited > 0)) {
            snap.pathBusy++;
          }
          if (u.unitName === "droid") {
            snap.droids++;
            if (u.targetingSilo) snap.droidsReturning++;
            else if (u.unitToBuild) snap.droidsBuilding++;
            else if (u.plantPoint) snap.droidsMining++;
            else snap.droidsIdle++;
          } else if (u.unitType === "building" || u.objectType === "building") {
            snap.buildings++;
          } else if (u.unitType === "aircraft") {
            snap.aircraft++;
          } else {
            snap.vehicles++;
          }
        });
      }
      return snap;
    } catch (e) {
      return null;
    }
  },
  isObserver: function() {
    try {
      return !!(typeof T !== "undefined" && T);
    } catch (e) {
      return false;
    }
  },
  getMatchTimerText: function() {
    try {
      var gt = document.getElementById("game_timer");
      if (gt && gt.textContent) {
        var txt = gt.textContent.trim();
        if (txt) {
          var parts = txt.split(":");
          if (parts.length === 2) {
            var mm = parseInt(parts[0], 10);
            var ss = parseInt(parts[1], 10);
            if (isFinite(mm) && isFinite(ss)) {
              return mm + ":" + (ss < 10 ? "0" : "") + ss;
            }
          }
          return txt;
        }
      }
      if (typeof z !== "undefined" && z && z.time && typeof z.time.totalElapsedSeconds === "function") {
        var sec = Math.max(0, Math.floor(z.time.totalElapsedSeconds()));
        var m2 = Math.floor(sec / 60);
        var s2 = sec % 60;
        return m2 + ":" + (s2 < 10 ? "0" : "") + s2;
      }
    } catch (e) {}
    return "0:00";
  },
  _hexToRgb: function(hexStr) {
    var clean = String(hexStr || "0x8ea9c4").replace(/^0x/i, "").replace(/^#/, "");
    while (clean.length < 6) clean = "0" + clean;
    var num = parseInt(clean.slice(0, 6), 16);
    if (!isFinite(num)) num = 0x8ea9c4;
    return {
      hex: "#" + clean.slice(0, 6),
      r: (num >> 16) & 255,
      g: (num >> 8) & 255,
      b: num & 255
    };
  },
  _getPlayerColorInfo: function(slot) {
    var idx = Math.max(1, parseInt(slot, 10) || 1);
    var raw = "0x8ea9c4";
    try {
      if (typeof playerColors !== "undefined" && playerColors) {
        var entry = playerColors[idx] || playerColors[((idx - 1) % 4) + 1] || playerColors[0];
        if (entry && entry.hex) raw = entry.hex;
      }
    } catch (e) {}
    return this._hexToRgb(raw);
  },
  exportObserverStats: function() {
    try {
      if (typeof F === "undefined" || !F || !F.players) return null;
      var out = { ts: Date.now(), players: {} };
      for (var k in F.players) {
        var p = F.players[k];
        if (!p || typeof p !== "object" || p.team == 0 || p.isObserver) continue;
        var res = p.resources || {};
        var cum = (p.stats && p.stats.cum) ? p.stats.cum : {};
        var dm = (typeof p.dm === "number" && isFinite(p.dm)) ? p.dm : 1;
        var dr = (typeof p.dr === "number" && isFinite(p.dr)) ? p.dr : 1;
        var wpnLv = Math.max(0, Math.round((dm - 1) * 10));
        var armLv = Math.max(0, Math.round((1 - dr) * 10));
        out.players[k] = {
          ore: Math.max(0, Math.round(Number(res.ore) || 0)),
          carbon: Math.max(0, Math.round(Number(res.carbon) || 0)),
          energy: Math.max(0, Math.round(Number(res.energy) || 0)),
          dm: Math.round(dm * 100) / 100,
          dr: Math.round(dr * 100) / 100,
          wpnLv: wpnLv,
          armLv: armLv,
          techCount: wpnLv + armLv,
          oreCum: Math.max(0, Math.round(Number(cum["Ore Collected"]) || 0)),
          carbonCum: Math.max(0, Math.round(Number(cum["Carbon Collected"]) || 0)),
          energyCum: Math.max(0, Math.round(Number(cum["Energy Collected"]) || 0))
        };
      }
      return out;
    } catch (e) {
      return null;
    }
  },
  _ensureObsState: function() {
    if (!window.__ST_obsState) {
      window.__ST_obsState = {
        overlayEnabled: false,
        prevCum: {},
        emaRate: {},
        gridSize: 32,
        canvas: null,
        ctx: null,
        mmCanvas: null,
        sprite: null,
        baseTexture: null,
        lastOwners: null,
        lastColors: null
      };
    }
    return window.__ST_obsState;
  },
  isTerritoryOverlayEnabled: function() {
    return !!this._ensureObsState().overlayEnabled;
  },
  clearTerritoryOverlay: function() {
    var st = this._ensureObsState();
    try {
      if (st.sprite) {
        st.sprite.visible = false;
        if (!this.isInGame()) {
          if (st.sprite.parent) st.sprite.parent.removeChild(st.sprite);
          try { st.sprite.destroy(true); } catch (de) {}
          st.sprite = null;
          st.baseTexture = null;
        }
      }
    } catch (e) {}
  },
  toggleTerritoryOverlay: function(forceState) {
    var st = this._ensureObsState();
    st.overlayEnabled = (typeof forceState === "boolean") ? forceState : !st.overlayEnabled;
    if (!st.overlayEnabled) {
      this.clearTerritoryOverlay();
    } else {
      this.getObserverStats();
    }
    return st.overlayEnabled;
  },
  getTerritoryCanvas: function() {
    var st = this._ensureObsState();
    return st.mmCanvas || null;
  },
  _renderTerritoryCanvases: function(gridSize, owners, alphas, colorMap) {
    var st = this._ensureObsState();
    var cellPx = 4;
    var w = gridSize * cellPx;
    if (!st.canvas) {
      st.canvas = document.createElement("canvas");
      st.canvas.width = w;
      st.canvas.height = w;
      st.ctx = st.canvas.getContext("2d");
    }
    if (!st.mmCanvas) {
      st.mmCanvas = document.createElement("canvas");
      st.mmCanvas.width = gridSize;
      st.mmCanvas.height = gridSize;
    }
    var ctx = st.ctx;
    var mmCtx = st.mmCanvas.getContext("2d");
    if (!ctx || !mmCtx) return;

    ctx.clearRect(0, 0, w, w);
    mmCtx.clearRect(0, 0, gridSize, gridSize);

    for (var gy = 0; gy < gridSize; gy++) {
      for (var gx = 0; gx < gridSize; gx++) {
        var idx = gy * gridSize + gx;
        var owner = owners[idx];
        if (owner < 0) continue;
        var col = colorMap[owner];
        if (!col) continue;
        var dom = alphas[idx];
        var fillA = 0.16 + Math.min(1, dom) * 0.24;
        ctx.fillStyle = "rgba(" + col.r + "," + col.g + "," + col.b + "," + fillA.toFixed(3) + ")";
        ctx.fillRect(gx * cellPx, gy * cellPx, cellPx, cellPx);

        // Crisp frontier border between different owners
        var isEdgeL = gx > 0 && owners[idx - 1] !== owner;
        var isEdgeR = gx < gridSize - 1 && owners[idx + 1] !== owner;
        var isEdgeT = gy > 0 && owners[idx - gridSize] !== owner;
        var isEdgeB = gy < gridSize - 1 && owners[idx + gridSize] !== owner;
        if (isEdgeL || isEdgeR || isEdgeT || isEdgeB) {
          ctx.fillStyle = "rgba(" + col.r + "," + col.g + "," + col.b + ",0.72)";
          if (isEdgeL) ctx.fillRect(gx * cellPx, gy * cellPx, 1, cellPx);
          if (isEdgeR) ctx.fillRect(gx * cellPx + cellPx - 1, gy * cellPx, 1, cellPx);
          if (isEdgeT) ctx.fillRect(gx * cellPx, gy * cellPx, cellPx, 1);
          if (isEdgeB) ctx.fillRect(gx * cellPx, gy * cellPx + cellPx - 1, cellPx, 1);
        }

        var mmA = (isEdgeL || isEdgeR || isEdgeT || isEdgeB) ? 0.85 : (0.34 + Math.min(1, dom) * 0.26);
        mmCtx.fillStyle = "rgba(" + col.r + "," + col.g + "," + col.b + "," + mmA.toFixed(3) + ")";
        mmCtx.fillRect(gx, gy, 1, 1);
      }
    }

    if (st.overlayEnabled && typeof z !== "undefined" && z && z.world && typeof PIXI !== "undefined" && PIXI.Texture && PIXI.Texture.fromCanvas) {
      try {
        if (!st.sprite || !st.sprite.parent) {
          var tex = PIXI.Texture.fromCanvas(st.canvas);
          if (tex && tex.baseTexture && typeof PIXI.scaleModes !== "undefined") {
            tex.baseTexture.scaleMode = PIXI.scaleModes.LINEAR;
          }
          st.baseTexture = tex ? tex.baseTexture : null;
          st.sprite = new Phaser.Sprite(z, 0, 0, tex);
          st.sprite.width = z.world.width || 4000;
          st.sprite.height = z.world.height || 4000;
          st.sprite.alpha = 0.85;
          st.sprite.inputEnabled = false;
          // Insert directly beneath shadows/units so battlefield stays razor-sharp
          var insertIdx = 0;
          if (typeof shadows !== "undefined" && shadows && shadows.parent === z.world) {
            insertIdx = Math.max(0, z.world.getChildIndex(shadows));
          } else if (typeof U !== "undefined" && U && U.parent === z.world) {
            insertIdx = Math.max(0, z.world.getChildIndex(U));
          }
          z.world.addChildAt(st.sprite, insertIdx);
        } else {
          st.sprite.width = z.world.width || 4000;
          st.sprite.height = z.world.height || 4000;
          st.sprite.visible = true;
          if (st.baseTexture && typeof st.baseTexture.dirty === "function") {
            st.baseTexture.dirty();
          }
        }
      } catch (se) {}
    } else if (st.sprite) {
      st.sprite.visible = false;
    }
  },
  getObserverStats: function() {
    try {
      if (!this.isInGame() || typeof F === "undefined" || !F || !F.players) {
        this.clearTerritoryOverlay();
        return null;
      }
      var st = this._ensureObsState();
      var now = Date.now();
      var remote = (window.__ST_obsRemoteStats && window.__ST_obsRemoteStats.players)
        ? window.__ST_obsRemoteStats.players
        : null;
      var playerList = [];
      var keyToIdx = {};
      var colorMap = [];

      for (var k in F.players) {
        var fp = F.players[k];
        if (!fp || typeof fp !== "object" || fp.team == 0 || fp.isObserver) continue;
        var slot = parseInt(fp.player, 10) || (playerList.length + 1);
        var col = this._getPlayerColorInfo(slot);
        var rStat = remote ? remote[k] : null;
        var localRes = fp.resources || {};
        var localCum = (fp.stats && fp.stats.cum) ? fp.stats.cum : {};

        var ore = rStat ? rStat.ore : Math.max(0, Math.round(Number(localRes.ore) || 0));
        var carbon = rStat ? rStat.carbon : Math.max(0, Math.round(Number(localRes.carbon) || 0));
        var energy = rStat ? rStat.energy : Math.max(0, Math.round(Number(localRes.energy) || 0));
        var dm = (rStat && typeof rStat.dm === "number") ? rStat.dm : ((typeof fp.dm === "number" && isFinite(fp.dm)) ? fp.dm : 1);
        var dr = (rStat && typeof rStat.dr === "number") ? rStat.dr : ((typeof fp.dr === "number" && isFinite(fp.dr)) ? fp.dr : 1);
        var wpnLv = Math.max(0, Math.round((dm - 1) * 10));
        var armLv = Math.max(0, Math.round((1 - dr) * 10));
        var oreCum = rStat ? rStat.oreCum : Math.max(0, Math.round(Number(localCum["Ore Collected"]) || 0));
        var carbonCum = rStat ? rStat.carbonCum : Math.max(0, Math.round(Number(localCum["Carbon Collected"]) || 0));
        var energyCum = rStat ? rStat.energyCum : Math.max(0, Math.round(Number(localCum["Energy Collected"]) || 0));

        var hasCum = !!(rStat || (fp.stats && fp.stats.cum));
        var prev = st.prevCum[k];
        var ema = st.emaRate[k] || { ore: 0, carbon: 0, energy: 0 };
        if (hasCum && prev && now - prev.ts >= 900) {
          var dt = Math.max(0.5, (now - prev.ts) / 1000);
          var instOre = Math.max(0, (oreCum - prev.ore) / dt);
          var instCarb = Math.max(0, (carbonCum - prev.carbon) / dt);
          var instEng = Math.max(0, (energyCum - prev.energy) / dt);
          if (instOre < 500 && instCarb < 500 && instEng < 500) {
            ema.ore = ema.ore * 0.65 + instOre * 0.35;
            ema.carbon = ema.carbon * 0.65 + instCarb * 0.35;
            ema.energy = ema.energy * 0.65 + instEng * 0.35;
            st.emaRate[k] = ema;
          }
          st.prevCum[k] = { ts: now, ore: oreCum, carbon: carbonCum, energy: energyCum };
        } else if (hasCum && !prev) {
          st.prevCum[k] = { ts: now, ore: oreCum, carbon: carbonCum, energy: energyCum };
        }

        var idx = playerList.length;
        keyToIdx[k] = idx;
        colorMap.push(col);
        playerList.push({
          key: k,
          name: String(fp.playerName || k).replace(/\s*\(AI\)\s*$/i, " (AI)"),
          slot: slot,
          team: parseInt(fp.team, 10) || slot,
          isAI: !!fp.isAI,
          color: col.hex,
          rgb: col,
          ore: ore,
          carbon: carbon,
          energy: energy,
          hasLiveEco: !!rStat || (!!fp.resources && (!!fp.isAI || k === (typeof playerName !== "undefined" ? playerName : ""))),
          hasCumRate: hasCum && ema.ore + ema.carbon + ema.energy > 0.05,
          oreRate: ema.ore,
          carbonRate: ema.carbon,
          energyRate: ema.energy,
          dm: dm,
          dr: dr,
          wpnLv: wpnLv,
          armLv: armLv,
          techCount: wpnLv + armLv,
          units: 0,
          droids: 0,
          miningDroids: 0,
          military: 0,
          buildings: 0,
          armyValue: 0,
          territoryRaw: 0,
          territoryPct: 0,
          powerScore: 0,
          powerSharePct: 0,
          isStrongest: false,
          isBiggestTerritory: false
        });
      }

      if (playerList.length === 0) {
        this.clearTerritoryOverlay();
        return null;
      }

      var G = st.gridSize;
      var totalCells = G * G;
      var cellInf = new Float32Array(totalCells * playerList.length);
      var worldW = Math.max(500, (typeof z !== "undefined" && z && z.world && z.world.width) ? z.world.width : 4000);
      var worldH = Math.max(500, (typeof z !== "undefined" && z && z.world && z.world.height) ? z.world.height : 4000);
      var cellW = worldW / G;
      var cellH = worldH / G;
      var defaultLos = (typeof Ss === "number" && Ss > 0) ? Ss : 800;

      if (typeof U !== "undefined" && U && typeof U.forEachAlive === "function") {
        U.forEachAlive(function(u) {
          if (!u || !u.playerKey) return;
          var pIdx = keyToIdx[u.playerKey];
          if (pIdx === undefined) return;
          var pl = playerList[pIdx];
          pl.units++;
          var isBldg = (u.unitType === "building" || u.objectType === "building");
          var isDroid = (u.unitName === "droid");
          if (isDroid) {
            pl.droids++;
            if (u.plantPoint || u.targetingSilo) pl.miningDroids++;
          } else if (isBldg) {
            pl.buildings++;
          } else {
            pl.military++;
          }

          var cost = (typeof I !== "undefined" && I && u.unitName && I[u.unitName] && I[u.unitName].cost) ? I[u.unitName].cost : null;
          var baseVal = cost
            ? ((Number(cost.ore) || 0) + (Number(cost.carbon) || 0) + (Number(cost.energy) || 0) * 0.5)
            : (isBldg ? 180 : (isDroid ? 50 : 120));
          var valMult = isBldg ? 0.55 : (isDroid ? 0.85 : 1.0);
          pl.armyValue += baseVal * valMult;

          // Vision/territory influence in grid cells around unit position
          var los = (typeof u.lineOfSight === "number" && u.lineOfSight > 100) ? u.lineOfSight : defaultLos;
          var R = isBldg ? los * 1.15 : los;
          var R2 = R * R;
          var weight = isBldg ? 1.35 : (isDroid ? 0.85 : 1.0);
          var gxMin = Math.max(0, Math.floor((u.x - R) / cellW));
          var gxMax = Math.min(G - 1, Math.floor((u.x + R) / cellW));
          var gyMin = Math.max(0, Math.floor((u.y - R) / cellH));
          var gyMax = Math.min(G - 1, Math.floor((u.y + R) / cellH));
          var pCount = playerList.length;
          for (var gy = gyMin; gy <= gyMax; gy++) {
            var cy = (gy + 0.5) * cellH;
            var dy = cy - u.y;
            var dy2 = dy * dy;
            var rowOff = gy * G;
            for (var gx = gxMin; gx <= gxMax; gx++) {
              var cx = (gx + 0.5) * cellW;
              var dx = cx - u.x;
              var d2 = dx * dx + dy2;
              if (d2 >= R2) continue;
              var d = Math.sqrt(d2);
              var infVal = (1 - d / R) * weight;
              cellInf[(rowOff + gx) * pCount + pIdx] += infVal;
            }
          }
        });
      }

      var owners = new Int8Array(totalCells);
      var alphas = new Float32Array(totalCells);
      var pCount = playerList.length;
      for (var ci = 0; ci < totalCells; ci++) {
        var base = ci * pCount;
        var sumInf = 0;
        var bestIdx = -1;
        var bestInf = 0;
        var secondInf = 0;
        for (var pi = 0; pi < pCount; pi++) {
          var v = cellInf[base + pi];
          if (v <= 0) continue;
          sumInf += v;
          if (v > bestInf) {
            secondInf = bestInf;
            bestInf = v;
            bestIdx = pi;
          } else if (v > secondInf) {
            secondInf = v;
          }
        }
        if (bestIdx < 0 || sumInf <= 0) {
          owners[ci] = -1;
          alphas[ci] = 0;
          continue;
        }
        owners[ci] = bestIdx;
        var dom = bestInf / sumInf;
        alphas[ci] = dom;
        // Split contested territory proportionally among nearby players
        if (secondInf > bestInf * 0.35) {
          for (var pj = 0; pj < pCount; pj++) {
            var vj = cellInf[base + pj];
            if (vj > 0) playerList[pj].territoryRaw += vj / sumInf;
          }
        } else {
          playerList[bestIdx].territoryRaw += 1;
        }
      }

      var totalPower = 0;
      var totalClaimed = 0;
      var bestPower = -1;
      var bestPowerIdx = -1;
      var bestTerr = -1;
      var bestTerrIdx = -1;
      for (var j = 0; j < playerList.length; j++) {
        var pl = playerList[j];
        if (!pl.hasCumRate) {
          // Estimate income/sec from active harvesting droids when cumulative delta isn't ready
          pl.oreRate = pl.miningDroids * 2.2;
          pl.carbonRate = pl.miningDroids * 2.2;
        }
        var upgMult = 1 + pl.wpnLv * 0.10 + pl.armLv * 0.10;
        var ecoRate = pl.oreRate + pl.carbonRate + pl.energyRate * 0.5;
        pl.powerScore = Math.round(pl.armyValue * upgMult + ecoRate * 14 + pl.techCount * 220);
        pl.territoryPct = Math.round((pl.territoryRaw / totalCells) * 1000) / 10;
        totalPower += pl.powerScore;
        totalClaimed += pl.territoryRaw;
        if (pl.powerScore > bestPower) {
          bestPower = pl.powerScore;
          bestPowerIdx = j;
        }
        if (pl.territoryRaw > bestTerr) {
          bestTerr = pl.territoryRaw;
          bestTerrIdx = j;
        }
      }

      for (var j2 = 0; j2 < playerList.length; j2++) {
        var p2 = playerList[j2];
        p2.powerSharePct = totalPower > 0 ? Math.round((p2.powerScore / totalPower) * 1000) / 10 : Math.round(1000 / playerList.length) / 10;
        p2.territoryClaimSharePct = totalClaimed > 0 ? Math.round((p2.territoryRaw / totalClaimed) * 1000) / 10 : Math.round(1000 / playerList.length) / 10;
        p2.oreRate = Math.round(p2.oreRate * 10) / 10;
        p2.carbonRate = Math.round(p2.carbonRate * 10) / 10;
        p2.energyRate = Math.round(p2.energyRate * 10) / 10;
        p2.isStrongest = (j2 === bestPowerIdx && bestPower > 0);
        p2.isBiggestTerritory = (j2 === bestTerrIdx && bestTerr > 0);
      }

      if (st.overlayEnabled) {
        this._renderTerritoryCanvases(G, owners, alphas, colorMap);
      }

      return {
        timer: this.getMatchTimerText(),
        players: playerList,
        totalClaimedPct: Math.round((totalClaimed / totalCells) * 1000) / 10,
        overlayEnabled: !!st.overlayEnabled
      };
    } catch (e) {
      return null;
    }
  },
  syncUnitTypeCounts: function() {
    try {
      if (!this.isInGame() || typeof U === "undefined" || !U || typeof U.forEachAlive !== "function") return;
      var root = document.getElementById("unit_types");
      if (!root) return;
      var isObs = this.isObserver();
      var myPlayer = (!isObs && typeof F !== "undefined" && F && F.players && typeof playerName !== "undefined" && F.players[playerName])
        ? F.players[playerName].player
        : -1;
      var counts = {};
      U.forEachAlive(function(u) {
        if (!u || u.crashing || u.unitType === "building" || u.objectType === "building" || !u.unitName) return;
        if (!isObs && u.player != myPlayer) return;
        var key = String(u.player) + ":" + u.unitName;
        counts[key] = (counts[key] || 0) + 1;
      });
      var containers = root.querySelectorAll(".unit_container");
      for (var i = containers.length - 1; i >= 0; i--) {
        var el = containers[i];
        var pSlot = el.getAttribute("data-player");
        var uName = "";
        var cls = el.className ? el.className.split(/\s+/) : [];
        for (var ci = 0; ci < cls.length; ci++) {
          if (cls[ci] && cls[ci] !== "unit_container") {
            uName = cls[ci];
            break;
          }
        }
        if (!uName || pSlot == null) continue;
        var cnt = counts[String(pSlot) + ":" + uName] || 0;
        if (cnt <= 0) {
          if (el.parentNode) el.parentNode.removeChild(el);
        } else {
          var span = el.querySelector("." + uName + "_count");
          if (span && span.textContent !== String(cnt)) {
            span.textContent = String(cnt);
          }
        }
      }
    } catch (e) {}
  }
};

(function() {
  if (window.__ST_perfTrackerInstalled) return;
  window.__ST_perfTrackerInstalled = true;
  var tracker = {
    lastTs: 0,
    frames: 0,
    sumMs: 0,
    maxMs: 0,
    spikes80: 0,
    lastSpikeLogMs: 0
  };
  window.__ST_perfTracker = tracker;
  function tick(ts) {
    if (tracker.lastTs > 0) {
      var dt = ts - tracker.lastTs;
      if (dt > 0 && dt < 5000) {
        tracker.frames++;
        tracker.sumMs += dt;
        if (dt > tracker.maxMs) tracker.maxMs = dt;
        if (dt >= 80) tracker.spikes80++;
        if (dt >= 120 && window.STEngine && window.STEngine.isInGame()) {
          var now = Date.now();
          if (now - tracker.lastSpikeLogMs >= 2000) {
            tracker.lastSpikeLogMs = now;
            try {
              var snap = window.STEngine.getPerfSnapshot();
              if (snap && window.AndroidBridge && typeof window.AndroidBridge.onTelemetry === "function") {
                snap.spike = true;
                snap.spikeMs = Math.round(dt);
                window.AndroidBridge.onTelemetry(JSON.stringify(snap));
              }
            } catch (se) {}
          }
        }
      }
    }
    tracker.lastTs = ts;
    if (typeof requestAnimationFrame === "function") {
      requestAnimationFrame(tick);
    }
  }
  if (typeof requestAnimationFrame === "function") {
    requestAnimationFrame(tick);
  }
})();

