window.__ST_MOBILE_MODE = true;
window.__ST_MOBILE_PLACE_CONFIRM = false;
window.STEngine = {
  isReady: function() {
    return typeof z !== "undefined" && !!z && typeof z.camera !== "undefined";
  },
  isInGame: function() {
    return !!(typeof O !== "undefined" && O);
  },
  isPlacing: function() {
    return !!(typeof Xi !== "undefined" && Xi && typeof j !== "undefined" && j);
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
  setZoom: function(targetN) {
    try {
      if (typeof z === "undefined" || !z || !z.isRunning || typeof cg !== "function") return 1;
      var clamped = Math.max(0.55, Math.min(2.5, Number(targetN) || 1));
      var oldN = (typeof n === "number" && n > 0) ? n : 1;
      if (Math.abs(clamped - oldN) < 0.002) return oldN;
      var baseW = Math.max(320, window.innerWidth || 800);
      var baseH = Math.max(200, window.innerHeight || 400);
      var centerX = z.camera.x + (baseW * oldN) / 2;
      var centerY = z.camera.y + (baseH * oldN) / 2;
      n = clamped;
      var w = Math.max(320, Math.round(baseW * n));
      var h = Math.max(200, Math.round(baseH * n));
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
      if (typeof wg === "function") wg();
      return n;
    } catch (e) {
      if (window.__STLog) window.__STLog("ERR", "STEngine.setZoom: " + e.message);
      return (typeof n === "number") ? n : 1;
    }
  },
  panBy: function(screenDx, screenDy) {
    try {
      if (typeof z === "undefined" || !z || !z.camera) return;
      var scale = (typeof n === "number" && n > 0) ? n : 1;
      bh = false;
      z.camera.x -= screenDx * scale;
      z.camera.y -= screenDy * scale;
      if (typeof wg === "function") wg();
    } catch (e) {}
  },
  disableEdgeScroll: function() {
    try { bh = false; } catch (e) {}
  },
  screenToWorld: function(sx, sy) {
    var scale = (typeof n === "number" && n > 0) ? n : 1;
    var camX = (typeof z !== "undefined" && z && z.camera) ? z.camera.x : 0;
    var camY = (typeof z !== "undefined" && z && z.camera) ? z.camera.y : 0;
    return { x: camX + sx * scale, y: camY + sy * scale };
  },
  previewPlaceAt: function(sx, sy) {
    try {
      if (!this.isPlacing()) return false;
      var pt = this.screenToWorld(sx, sy);
      var ptr = z.input.activePointer;
      ptr.x = sx; ptr.y = sy;
      ptr.worldX = pt.x; ptr.worldY = pt.y;
      var prevLeft = ptr.leftButton.isDown;
      var prevRight = ptr.rightButton.isDown;
      ptr.leftButton.isDown = false;
      ptr.rightButton.isDown = false;
      window.__ST_MOBILE_PLACE_CONFIRM = false;
      if (typeof hn === "function") hn(ptr, sx, sy, false);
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
      if (!this.isPlacing()) return false;
      var pt = this.screenToWorld(sx, sy);
      var ptr = z.input.activePointer;
      ptr.x = sx; ptr.y = sy;
      ptr.worldX = pt.x; ptr.worldY = pt.y;
      var prevLeft = ptr.leftButton.isDown;
      var prevRight = ptr.rightButton.isDown;
      ptr.leftButton.isDown = true;
      ptr.rightButton.isDown = false;
      ji = undefined;
      window.__ST_MOBILE_PLACE_CONFIRM = true;
      if (typeof hn === "function") hn(ptr, sx, sy, false);
      window.__ST_MOBILE_PLACE_CONFIRM = false;
      ptr.leftButton.isDown = prevLeft;
      ptr.rightButton.isDown = prevRight;
      return true;
    } catch (e) {
      window.__ST_MOBILE_PLACE_CONFIRM = false;
      if (window.__STLog) window.__STLog("ERR", "confirmPlaceAt: " + e.message);
      return false;
    }
  },
  handleSingleTap: function(sx, sy) {
    try {
      if (!this.isInGame()) return "not_in_game";
      var pt = this.screenToWorld(sx, sy);
      var wx = pt.x, wy = pt.y;
      var pad = 16 * ((typeof n === "number" && n > 0) ? n : 1);
      var hitFriendly = null;
      U.forEachAlive(function(e) {
        if (hitFriendly) return;
        if (e.player != nl) return;
        var rect = A(e);
        if (!rect) return;
        if (wx >= rect.x - pad && wx <= rect.x + rect.width + pad &&
            wy >= rect.y - pad && wy <= rect.y + rect.height + pad) {
          hitFriendly = e;
        }
      });
      if (hitFriendly) {
        var ptrS = z.input.activePointer;
        ptrS.x = sx; ptrS.y = sy; ptrS.worldX = wx; ptrS.worldY = wy;
        Nd(true);
        Td(hitFriendly);
        if (typeof Cd === "function") { try { Cd(hitFriendly); } catch (ce) {} }
        if (window.__STLog) window.__STLog("INPUT", "Selected " + hitFriendly.unitName + " (#" + hitFriendly.uid + ")");
        return "select:" + hitFriendly.unitName;
      }
      if (typeof X !== "undefined" && X && X.length > 0) {
        var ptr = z.input.activePointer;
        var prevX = ptr.x, prevY = ptr.y, prevWX = ptr.worldX, prevWY = ptr.worldY;
        var prevL = ptr.leftButton.isDown, prevR = ptr.rightButton.isDown, prevTD = ptr.rightButton.timeDown;
        ptr.x = sx; ptr.y = sy;
        ptr.worldX = wx; ptr.worldY = wy;
        ptr.leftButton.isDown = false;
        ptr.rightButton.isDown = true;
        ptr.rightButton.timeDown = Date.now();
        if (typeof Vd === "function") Vd();
        if (typeof lc === "function") lc();
        ptr.rightButton.isDown = prevR;
        ptr.leftButton.isDown = prevL;
        ptr.rightButton.timeDown = prevTD;
        ptr.x = prevX; ptr.y = prevY; ptr.worldX = prevWX; ptr.worldY = prevWY;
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
        if (window.__STLog) window.__STLog("INPUT", "Cancelled building placement");
        return "cancel_place";
      }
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
  }
};
