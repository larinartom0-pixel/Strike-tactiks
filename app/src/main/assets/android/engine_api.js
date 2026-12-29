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
    if (typeof or === "undefined" || !or || typeof rr === "undefined" || !rr || typeof miniMap === "undefined" || !miniMap) {
      return null;
    }
    var zoom = (typeof n === "number" && n > 0) ? n : 1;
    var ms = (typeof window.__ST_getMinimapScale === "function") ? window.__ST_getMinimapScale() : 1;
    var s = zoom * ms;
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
        // Keep GPU backing framebuffer near 1x screen CSS pixels even when zoomed out to 2.5x!
        var targetRes = Math.max(0.42, Math.min(1.0, 1.05 / Math.max(1.0, n)));
        z.renderer.resolution = targetRes;
      }
      cg(w, h);
      z.renderer.resize(w, h);
      if (z.scale) {
        z.scale.scaleMode = Phaser.ScaleManager.EXACT_FIT;
        z.scale.refresh();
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

