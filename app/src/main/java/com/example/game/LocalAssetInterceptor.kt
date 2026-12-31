package com.example.game

import android.content.Context
import android.net.Uri
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import com.example.BuildConfig
import java.io.ByteArrayInputStream
import java.io.IOException
import java.util.Locale

object LocalAssetInterceptor {
    const val VIRTUAL_HOST = "striketactics.local"
    const val ENTRY_URL = "https://$VIRTUAL_HOST/play"
    const val EDITOR_ENTRY_URL = "https://$VIRTUAL_HOST/play?mode=editor"
    val entryUrl: String
        get() = if (BuildConfig.ASSET_DOWNLOADER_MODE) EDITOR_ENTRY_URL else ENTRY_URL

    @Volatile
    private var cachedPatchedSt16: ByteArray? = null

    private val mimeTypes = mapOf(
        "html" to "text/html",
        "htm" to "text/html",
        "js" to "application/javascript",
        "mjs" to "application/javascript",
        "css" to "text/css",
        "json" to "application/json",
        "png" to "image/png",
        "jpg" to "image/jpeg",
        "jpeg" to "image/jpeg",
        "gif" to "image/gif",
        "webp" to "image/webp",
        "svg" to "image/svg+xml",
        "ico" to "image/x-icon",
        "mp3" to "audio/mpeg",
        "ogg" to "audio/ogg",
        "wav" to "audio/wav",
        "woff" to "font/woff",
        "woff2" to "font/woff2",
        "ttf" to "font/ttf",
        "txt" to "text/plain"
    )

    private val gaScriptRegex = Regex(
        """<script>\s*window\.dataLayer[\s\S]*?</script>""",
        RegexOption.IGNORE_CASE
    )
    private val socketIoScriptRegex = Regex(
        """<script[^>]*socket\.io\.js[^>]*></script>""",
        RegexOption.IGNORE_CASE
    )
    private val cloudflareScriptRegex = Regex(
        """<script>\(function\(\)\{function c\(\)\{[\s\S]*?\}\)\(\);</script>""",
        RegexOption.IGNORE_CASE
    )

    private const val HN_ORIGINAL =
        """if(z.input.activePointer.rightButton.isDown||W!="gameObject"){z.sound.play("cancel",.25);tm();return}if(z.input.activePointer.leftButton.isDown){"""
    private const val HN_PATCHED =
        """if(z.input.activePointer.rightButton.isDown||W!="gameObject"){z.sound.play("cancel",.25);tm();return}if(z.input.activePointer.leftButton.isDown&&(!window.__ST_MOBILE_MODE||window.__ST_MOBILE_PLACE_CONFIRM)){"""
    private const val EDITOR_ORIGINAL =
        """wi.lastDestination={x:z.input.activePointer.worldX,y:z.input.activePointer.worldY};if(z.input.activePointer.leftButton.isDown){"""
    private const val EDITOR_PATCHED =
        """wi.lastDestination={x:z.input.activePointer.worldX,y:z.input.activePointer.worldY};if(z.input.activePointer.leftButton.isDown&&(!window.__ST_MOBILE_MODE||window.__ST_MOBILE_PLACE_CONFIRM)){"""
    private const val FULLSCREEN_BTN_ORIGINAL =
        """function se(){$("#full_screen_button").show();if($("#full_screen_button").length>0){return}"""
    private const val FULLSCREEN_BTN_PATCHED =
        """function se(){$("#full_screen_button").hide();return;if($("#full_screen_button").length>0){return}"""
    private const val MINIMAP_POS_ORIGINAL =
        """function _g(){if(rr==undefined){return}rr.forEach(function(e){if(miniMapUI.height==undefined||e.doNotPosition){return}var t;if(e.needsOffset){t=124}else{t=0}e.y=z.camera.height-340+t})}"""
    private const val MINIMAP_POS_PATCHED =
        """function _g(){if(rr==undefined){return}var ms=(typeof window.__ST_getMinimapScale==="function")?window.__ST_getMinimapScale():1;var bh=Math.max(240,window.innerHeight||380);var camN=(z&&z.camera&&z.camera.height>0)?(z.camera.height/bh):((typeof n==="number"&&n>0)?n:1);if(!isFinite(camN)||camN<=0)camN=1;var s=camN*ms;rr.scale.setTo(s);if(rr.fixedToCamera){rr.cameraOffset.setTo(0,z.camera.height-340*s)}else{rr.x=0;rr.y=z.camera.height-340*s}rr.forEach(function(e){if(miniMapUI.height==undefined||e.doNotPosition){return}e.y=e.needsOffset?124:0})}"""
    private const val CG_SCALE_ORIGINAL =
        """if(or&&rr!=undefined){rr.scale.setTo(n)}"""
    private const val CG_SCALE_PATCHED =
        """if(or&&rr!=undefined){_g()}"""
    private const val VC_ORIGINAL =
        """function vc(){if(!or){return false}if(z.input.activePointer.x<200*n+miniMap.x&&z.input.activePointer.y>miniMap.y*n){return true}else{return false}}"""
    private const val VC_PATCHED =
        """function vc(){if(!or||typeof rr==="undefined"||!rr||typeof miniMap==="undefined"||!miniMap||!rr.visible){return false}var ms=(typeof window.__ST_getMinimapScale==="function")?window.__ST_getMinimapScale():1;var bh=Math.max(240,window.innerHeight||380);var camN=(z&&z.camera&&z.camera.height>0)?(z.camera.height/bh):((typeof n==="number"&&n>0)?n:1);var s=camN*ms;var ox=rr.fixedToCamera?rr.cameraOffset.x:rr.x;var oy=rr.fixedToCamera?rr.cameraOffset.y:rr.y;var mx=ox+miniMap.x*s;var my=oy+miniMap.y*s;var rw=(typeof renderWH==="number"?renderWH:180)*s;return z.input.activePointer.x>=mx-12*s&&z.input.activePointer.x<=mx+rw+12*s&&z.input.activePointer.y>=my-12*s&&z.input.activePointer.y<=my+rw+12*s}"""
    private const val BC_ORIGINAL =
        """var e=z.input.activePointer.x-miniMap.x*n;var t=z.input.activePointer.y-miniMap.y*n;ar=true;var e=Math.abs(e)/(resolution*n);var t=Math.abs(t)/(resolution*n);"""
    private const val BC_PATCHED =
        """var ms=(typeof window.__ST_getMinimapScale==="function")?window.__ST_getMinimapScale():1;var bh=Math.max(240,window.innerHeight||380);var camN=(z&&z.camera&&z.camera.height>0)?(z.camera.height/bh):((typeof n==="number"&&n>0)?n:1);var s=camN*ms;var ox=rr.fixedToCamera?rr.cameraOffset.x:rr.x;var oy=rr.fixedToCamera?rr.cameraOffset.y:rr.y;var e=z.input.activePointer.x-(ox+miniMap.x*s);var t=z.input.activePointer.y-(oy+miniMap.y*s);ar=true;var e=Math.abs(e)/(resolution*s);var t=Math.abs(t)/(resolution*s);"""
    private const val ZX_ORIGINAL =
        """var i=F.index;F.isFull=Object.keys(F.players).length>=F.maxPlayers;var n=te();E[F.index].players[n]="placeholder";Y.emit("add_ai",F.index,n)"""
    private const val ZX_PATCHED =
        """var i=F.index;var rc=0;for(var rk in F.players){var _rp=F.players[rk];if(_rp&&typeof _rp==="object"&&_rp.team!=0){rc++}}F.isFull=rc>=F.maxPlayers;if(F.isFull){_("Game room is full.");return}var n=te();E[F.index].players[n]="placeholder";Y.emit("add_ai",F.index,n)"""
    private const val SB_ORIGINAL =
        """function sb(e){if(e==undefined){e=playerName}F.players[e].stats={};"""
    private const val SB_PATCHED =
        """function sb(e){if(e==undefined){e=playerName}if(!F||!F.players||!F.players[e]||typeof F.players[e]!=="object"){return}F.players[e].stats={};"""
    private const val OB_ORIGINAL =
        """if(F.players[e].stats==undefined){sb(e)}F.players[e].stats.cum[t]+=i}"""
    private const val OB_PATCHED =
        """if(typeof F.players[e]!=="object"){return}if(F.players[e].stats==undefined){sb(e)}if(!F.players[e].stats||!F.players[e].stats.cum){return}F.players[e].stats.cum[t]+=i}"""
    private const val MT_ORIGINAL =
        """function mt(){Tr=Ln;if(O){Tr=Object.keys(F.players).length}if(mode=="editor"){Tr=4}"""
    private const val MT_PATCHED =
        """function mt(){Tr=Ln;if(O||mode=="editor"){Tr=4}"""
    private const val PC_ORIGINAL =
        """playerColors[a].hex="0x"+playerColors[a].hex}}gameTypes="""
    private const val PC_PATCHED =
        """playerColors[a].hex="0x"+playerColors[a].hex}for(var ca=5;ca<=32;ca++){playerColors[ca]=playerColors[(ca-1)%4+1]}}gameTypes="""
    private const val PC0_ORIGINAL =
        """playerColors={1:{hue:.2,saturation:null,lighting:null,num:1,hex:"0x0072ff"}};"""
    private const val PC0_PATCHED =
        """playerColors={0:{hue:0,saturation:null,lighting:null,num:0,hex:"0x8ea9c4"},1:{hue:.2,saturation:null,lighting:null,num:1,hex:"0x0072ff"}};"""
    private const val SPRITE_KEY_ORIGINAL =
        """if(e.player==1){h="all"}else{h="all"+"-"+e.player}"""
    private const val SPRITE_KEY_PATCHED =
        """var _ci=((Math.max(1,parseInt(e.player,10)||1)-1)%4)+1;if(_ci==1){h="all"}else{h="all"+"-"+_ci}"""
    private const val MINIMAP_HEX_ORIGINAL =
        """var o=playerColors[e.player].hex;if(e.selected){o="0xFFFFFF"}"""
    private const val MINIMAP_HEX_PATCHED =
        """var o=(playerColors[e.player]||playerColors[((Math.max(1,parseInt(e.player,10)||1)-1)%4)+1]).hex;if(e.selected){o="0xFFFFFF"}"""
    private const val REMOVE_HANDLER_ORIGINAL =
        """$("#"+g).on("click",function(){delete E[F.index].players[h];$(this).parent().parent().remove();Y.emit("004",$(this).parent().parent().data("playerkey"))})"""
    private const val REMOVE_HANDLER_PATCHED =
        """$("#"+g).on("click",function(){var _pk=$(this).parent().parent().data("playerkey");if(_pk===playerName){Y.emit("change_team",_pk,0);return}if(E&&E[F.index]&&E[F.index].players){delete E[F.index].players[_pk]}$(this).parent().parent().remove();Y.emit("004",_pk)})"""
    private const val CLEANUP_TR_ORIGINAL =
        """$("#"+o+" tr").each(function(){var e=$(this).data("playerkey");var t=false;for(var i in F.players){if(i==e){t=true}}if(!t){$(this).remove()}if(F.index==0){$(this).find("select").remove()}});"""
    private const val CLEANUP_TR_PATCHED =
        """$("#"+o+" tr:not(.empty_player)").each(function(){var e=$(this).data("playerkey");var t=false;for(var i in F.players){if(i==e&&F.players[i]&&typeof F.players[i]==="object"&&F.players[i].team!=0){t=true}}if(!t){$(this).remove()}if(F.index==0){$(this).find("select").remove()}});"""
    private const val UX_OBS_ORIGINAL =
        """if(F.players[h]=="placeholder"){continue}var u=".player_"+Lx(h);"""
    private const val UX_OBS_PATCHED =
        """if(F.players[h]=="placeholder"||typeof F.players[h]!=="object"||F.players[h].team==0){continue}var u=".player_"+Lx(h);"""
    private const val MW_FN_ORIGINAL =
        """function mw(e){var t=0;for(var i in e.players){if(e.players[i].playerKey!="x"&&e.players[i].playerKey!="placeholder"){t++}}var n=e.maxPlayers;var a=$(".empty_player").length;"""
    private const val MW_FN_PATCHED =
        """function mw(e){var t=0;for(var i in e.players){var _p=e.players[i];if(_p&&typeof _p==="object"&&_p.playerKey!="x"&&_p.playerKey!="placeholder"&&_p.team!=0){t++}}var n=e.maxPlayers;var a=$(".empty_player").length;"""
    private const val MW_LOOP_ORIGINAL =
        """while(a<s&&$(".player_list tbody").length>0){$(".player_list tr:not(.empty_player):last").after(r);a=$("tr.empty_player").length}"""
    private const val MW_LOOP_PATCHED =
        """while(a<s&&$(".player_list").length>0){var _tb=$(".player_list tbody").length>0?$(".player_list tbody"):$(".player_list");var _last=_tb.find("tr:not(.empty_player):last");if(_last.length>0){_last.after(r)}else{_tb.append(r)}a=$("tr.empty_player").length}"""
    private const val DG_PAINT_ORIGINAL =
        """if(z.input.activePointer.leftButton.isDown){var r;if(ji[0]!=undefined){r=Phaser.Math.distance(a[0],a[1],ji[0],ji[1])}else{r=999999}"""
    private const val DG_PAINT_PATCHED =
        """if(z.input.activePointer.leftButton.isDown&&(!window.__ST_MOBILE_MODE||window.__ST_MOBILE_PLACE_CONFIRM)){var r;if(ji[0]!=undefined){r=Phaser.Math.distance(a[0],a[1],ji[0],ji[1])}else{r=999999}"""
    private const val NW_TEX_ORIGINAL =
        """var d=I[i].unitType;var c="all";if(r!=1){c="all-"+r}"""
    private const val NW_TEX_PATCHED =
        """var d=I[i].unitType;var _cr=((Math.max(1,parseInt(r,10)||1)-1)%4)+1;var c=_cr==1?"all":"all-"+_cr;"""
    private const val XE_FN_ORIGINAL =
        """function xe(e,t){var i=e.toFixed(t),"""
    private const val XE_FN_PATCHED =
        """function xe(e,t){if(typeof e!=="number"||!isFinite(e)){e=Number(e);if(!isFinite(e))e=0}var i=e.toFixed(t),"""
    private const val PHASER_DOC_TM_ORIGINAL =
        """this._documentTouchMove=function(e){e.preventDefault()}"""
    private const val PHASER_DOC_TM_PATCHED =
        """this._documentTouchMove=function(e){if(e.cancelable)e.preventDefault()}"""
    private const val PHASER_TOUCH_PD_ORIGINAL =
        """if(this.preventDefault){e.preventDefault()}"""
    private const val PHASER_TOUCH_PD_PATCHED =
        """if(this.preventDefault&&e.cancelable){e.preventDefault()}"""
    private const val AI_LOOP_ORIGINAL =
        """function s_(b){var x=0;var w=setInterval(function(){x++;var e=F.players[b].difficulty;"""
    private const val AI_LOOP_PATCHED =
        """function s_(b){var x=0;var w=setInterval(function(){if(!O||!F||!F.players||!F.players[b]){clearInterval(w);return}x++;var e=F.players[b].difficulty||"medium";"""
    private const val GUN_ROT_ORIGINAL =
        """var a=[i,e.guns[i].sprite.rotation.toFixed(3),e.guns[i].targetingGround,n];"""
    private const val GUN_ROT_PATCHED =
        """var a=[i,(e.guns[i].sprite&&typeof e.guns[i].sprite.rotation==="number"?e.guns[i].sprite.rotation:0).toFixed(3),e.guns[i].targetingGround,n];"""
    private const val END_GAME_ON_ORIGINAL =
        """Y.on("end_game_from_server",function(e){if(F==undefined||F.index==0){return}setTimeout(function(){wb(e)},2e3)});"""
    private const val END_GAME_ON_PATCHED =
        """Y.on("end_game_from_server",function(e){if(F==undefined||F.index==0){return}var _ev=(typeof e==="string"&&(e.charAt(0)==="{"||e==="unranked"))?e:"unranked";setTimeout(function(){wb(_ev)},2e3)});Y.on("st_kicked",function(msg){if(typeof window.__ST_onKicked==="function"){window.__ST_onKicked(msg||"Removed by host")}else{qw()}});Y.on("st_spectate_snapshot",function(snapJson){if(window.STEngine&&window.STEngine.applyBattleSnapshot){try{window.STEngine.applyBattleSnapshot(JSON.parse(snapJson))}catch(e){}}if(window.STEngine&&window.STEngine.revealAllFog){window.STEngine.revealAllFog()}});Y.on("st_ai_takeover",function(pk,authName,diff){if(!O||!F||!F.players||!F.players[pk])return;var _d=diff||"medium";var _an=authName||F.authority||playerName;F.players[pk].isAI=true;F.players[pk].difficulty=_d;F.players[pk].auth=_an;if(!F.players[pk].globals){F.players[pk].globals={ranStartActions:true,finishedStartActions:true}}if(!F.players[pk].resources){F.players[pk].resources={ore:100,carbon:200,energy:200}}if(F.players[pk].playerName&&F.players[pk].playerName.indexOf("(AI)")===-1){F.players[pk].playerName+=" (AI)"}U.forEachAlive(function(u){if(u.playerKey==pk){u.isAI=true;if(_an==playerName){u.isAuth=true}}});if(_an==playerName&&typeof s_==="function"){s_(pk)}if(typeof _==="function"){_(F.players[pk].playerName+" took over (Medium AI)")}});"""
    private const val DW_FN_ORIGINAL =
        """var t="players_in_room";if($("#"+t).length>0){if(e){if($("#"+t).dialog("isOpen")){$("#"+t).dialog("close")}else{$("#"+t).dialog("open")}return}else{$("#"+t).dialog("open")}return}"""
    private const val DW_FN_PATCHED =
        """var t="players_in_room";if($("#"+t).length>0){if(e&&$("#"+t).dialog("isOpen")){$("#"+t).dialog("close");return}var _tb="<table><thead><th>Player</th><th>Team</th><th>Ping</th><th>Status</th></thead><tbody>";for(var _pa in F.players){var _po=F.players[_pa];if(!_po||typeof _po!=="object")continue;var _pr=_po.ping;if(_pa===playerName||_pa=="/#"+Y.id||_po.isAI){_pr="N/A"}var _pc=(playerColors[_po.player]||playerColors[0]).hex.split("x")[1];var _ps=_po.isAI?("AI ("+(_po.difficulty||"med")+")"):(_po.team==0?"Observer":"Connected");_tb+='<tr id="'+Lx(_pa)+'_player"><td><span style="color: #'+_pc+'">'+(_po.playerName||_pa)+"</span></td><td>"+(_po.team==0?"Obs":_po.team)+'</td><td id="'+Lx(_pa)+'_ping">'+Jx(_pr)+'</td><td class="connected">'+_ps+"</td></tr>"}_tb+="</tbody></table>";$("#"+t).html(_tb).dialog("open");return}"""
    private const val JX_SAFE_ORIGINAL =
        """function Jx(e){var t="";if(e==undefined){t="N/A";return t}else{var i="";e=parseInt(e);if(e<=125){i="ping_green"}else if(e>125&&e<=250){i="ping_yellow"}else{i="ping_red"}}t='<span class="'+i+'">'+e+"</span>";return t}"""
    private const val JX_SAFE_PATCHED =
        """function Jx(e){if(e==undefined||e===null||e===""||e==="N/A"){return"N/A"}var n=parseInt(e,10);if(isNaN(n)){return String(e)}var i="";if(n<=125){i="ping_green"}else if(n>125&&n<=250){i="ping_yellow"}else{i="ping_red"}return'<span class="'+i+'">'+n+"</span>"}"""
    private const val DW_INIT_PING_ORIGINAL =
        """for(var a in F.players){var r=F.players[a].ping;if(a=="/#"+Y.id){r="N/A"}"""
    private const val DW_INIT_PING_PATCHED =
        """for(var a in F.players){var r=F.players[a].ping;if(a===playerName||a=="/#"+Y.id||F.players[a].isAI){r="N/A"}"""
    private const val OBS_AI_BASE_ORIGINAL =
        """if(T==false){if(B=="Standard"){for(var e in F.players){if(F.players[e].isAI){if(F.players[e].auth==playerName){if(F.players[e].startPosition==undefined){F.players[e].startPosition=g1(e)}g_(F.players[e].startPosition[0],F.players[e].startPosition[1],"command_center",e)}}}g_(F.players[playerName].startPosition[0],F.players[playerName].startPosition[1],"command_center",playerName);var t="droid";var i=0;startInt=setInterval(function(){i++;if(i>Me){window.clearInterval(startInt);return}Y.emit("002",t,playerName)},50)}else if(B=="Deathmatch"){qy()}}"""
    private const val OBS_AI_BASE_PATCHED =
        """if(B=="Standard"){for(var e in F.players){if(F.players[e].isAI&&F.players[e].team!=0){if(F.players[e].auth==playerName||(!F.players[e].auth&&es)){F.players[e].auth=playerName;if(F.players[e].startPosition==undefined){F.players[e].startPosition=g1(e)}g_(F.players[e].startPosition[0],F.players[e].startPosition[1],"command_center",e)}}}if(T==false){g_(F.players[playerName].startPosition[0],F.players[playerName].startPosition[1],"command_center",playerName);var t="droid";var i=0;startInt=setInterval(function(){i++;if(i>Me){window.clearInterval(startInt);return}Y.emit("002",t,playerName)},50)}}else if(B=="Deathmatch"){qy()}"""
    private const val W_I18N_ORIGINAL =
        """function w(e){switch(e){"""
    private const val W_I18N_PATCHED =
        """function w(e){if(window.STI18N&&typeof window.STI18N.t==="function"){var _tr=window.STI18N.t(e);if(_tr!==e)return _tr;if(window.STI18N.getLang&&window.STI18N.getLang()==="en")return e}switch(e){"""
    private const val TUT_BOX_ORIGINAL =
        """function Ab(){var e="Tutorial";var t="tutorial_box";var i='<ul id="tutorial_ul"><li id="tutorial_build_silo" class="active">Step 1: Click a worker and tell it to build a silo near some trees.<p class="tuttip" style="display:none;">TIP: Now left-click on the ground next to some trees to place the silo.</p></li><li id="tutorial_gather_carbon">Step 2: Select a worker and order it to collect ore by right-clicking on an ore plot (look for the yellow rectangles on the mini map)</li><li id="tutorial_build_factory">Step 3: Select a worker and tell it to build a mech factory.</li><li id="tutorial_build_unit">Step 4: After the factory has completed, left-click the factory and build a unit from the production menu.</li><li id="tutorial_move_unit">Step 5: After your unit is constructed, tell it to move somewhere on the map by selecting the unit and right-clicking somewhere on the map.<p class="tuttip" style="display:none;">Now right-click somewhere on the map.</p></li><li id="tutorial_attack_enemy">Step 6: Find the enemy command center in the upper right and destroy it with your unit!<p class="tuttip tutarrow">TIP: Look around the map with the arrow or WASD keys.</p><p class="tuttip tutclick">TIP: Continually click the ground with your unit selected to explore the map and find the enemy.</p></li><li id="tutorial_build_worker">Step 6: Select your command center and build a droid (worker unit) from the production menu (hotkey ['+I["droid"].hotKey.toUpperCase()+"]).</li></ul>";"""
    private const val TUT_BOX_PATCHED =
        """function Ab(){var e=(window.STI18N?window.STI18N.t("Tutorial"):"Tutorial");var t="tutorial_box";var i=(window.STI18N&&window.STI18N.getTutorialHtml)?window.STI18N.getTutorialHtml():'<ul id="tutorial_ul"><li id="tutorial_build_silo" class="active">Step 1: Tap a worker droid, choose Silo, tap near trees to preview, then double-tap to build.<p class="tuttip" style="display:none;">TIP: Double-tap to confirm building placement.</p></li><li id="tutorial_gather_carbon">Step 2: Tap a worker droid, then tap an ore plot (yellow on minimap) to harvest.</li><li id="tutorial_build_factory">Step 3: Select a worker droid and build a mech factory (tap to preview, double-tap to build).</li><li id="tutorial_build_unit">Step 4: Tap the completed factory and build a unit from the production menu.</li><li id="tutorial_move_unit">Step 5: Tap your unit (or 2-finger box select) and tap the map to move it.<p class="tuttip" style="display:none;">Now tap a spot on the map.</p></li><li id="tutorial_attack_enemy">Step 6: Drag with 1 finger to pan, find the enemy base in the upper right, and tap to destroy it!</li><li id="tutorial_build_worker">Step 7: Tap your command center and build a worker droid.</li></ul>';"""
    private const val TUT_DONE_ORIGINAL =
        """function Mb(){console.log("tut over");$("#tutorial_ul").empty();$("#tutorial_ul").append('<li style="display: list-item"><p class="tuttip animate-flicker">Congratulations, you have completed the tutorial!</p></li><li>What now?</li><li style="display: list-item"><a href="/account/register?ref=tutorial" style="text-decoration:underline;">Create a free account</a> to play games against other players or AI!</li></ul>');"""
    private const val TUT_DONE_PATCHED =
        """function Mb(){console.log("tut over");$("#tutorial_ul").empty();$("#tutorial_ul").append((window.STI18N&&window.STI18N.getTutorialDoneHtml)?window.STI18N.getTutorialDoneHtml():'<li style="display: list-item"><p class="tuttip animate-flicker">Congratulations, you have completed the tutorial!</p></li></ul>');"""
    private const val TUT_SKIP_ORIGINAL =
        """function kb(){$("body").append('<p class="hideable" id="skip_tut">Skip Tutorial »</p>');$("#skip_tut").on("click",function(){var e=confirm("Are you sure you want to skip the tutorial? This is not recommended if you have not played an RTS game before. ");"""
    private const val TUT_SKIP_PATCHED =
        """function kb(){$("body").append('<p class="hideable" id="skip_tut">'+(window.STI18N?window.STI18N.t("Skip Tutorial »"):"Skip Tutorial »")+'</p>');$("#skip_tut").on("click",function(){var e=confirm((window.STI18N&&window.STI18N.getSkipConfirmText)?window.STI18N.getSkipConfirmText():"Are you sure you want to skip the tutorial?");"""
    private const val SAFE_DIALOG_DESTROY_ORIGINAL =
        """$("#end_game_screen").dialog("destroy");"""
    private const val SAFE_DIALOG_DESTROY_PATCHED =
        """if($("#end_game_screen").hasClass("ui-dialog-content")){$("#end_game_screen").dialog("destroy")}"""
    private const val START_POS_SETTINGS_ORIGINAL =
        """var i=c1(L[F.url].settings.start_positions).length;"""
    private const val START_POS_SETTINGS_PATCHED =
        """var _ms=(L[F.url]&&L[F.url].settings)||F.mapSettings;var _spLen=(_ms&&_ms.start_positions)?c1(_ms.start_positions).length:0;var i=Math.max(_spLen,Number(F.maxPlayers)||0,(F.players&&F.players[e]&&Number(F.players[e].team))||0,2);"""
    private const val LOBBY_HEX_1_ORIGINAL =
        """else{m=playerColors[F.players[h].player].hex}m=m.split("x");"""
    private const val LOBBY_HEX_1_PATCHED =
        """else{var _pc1=playerColors[F.players[h].player]||playerColors[((Math.max(1,parseInt(F.players[h].player,10)||1)-1)%4)+1]||playerColors[0];m=(_pc1&&_pc1.hex)||"0x8ea9c4"}m=m.split("x");"""
    private const val LOBBY_HEX_2_ORIGINAL =
        """var m=playerColors[F.players[h].player].hex;m=m.split("x");"""
    private const val LOBBY_HEX_2_PATCHED =
        """var _pc2=playerColors[F.players[h].player]||playerColors[((Math.max(1,parseInt(F.players[h].player,10)||1)-1)%4)+1]||playerColors[0];var m=(_pc2&&_pc2.hex)||"0x8ea9c4";m=m.split("x");"""
    private const val CHAT_HEX_ORIGINAL =
        """var o=playerColors[r.player].hex;o=o.split("x");"""
    private const val CHAT_HEX_PATCHED =
        """var _pc3=playerColors[r.player]||playerColors[0];var o=(_pc3&&_pc3.hex)||"0x8ea9c4";o=o.split("x");"""
    private const val STATS_HEX_1_ORIGINAL =
        """var c="#"+playerColors[u].hex.substr(2);"""
    private const val STATS_HEX_1_PATCHED =
        """var c="#"+((playerColors[u]||playerColors[0]).hex||"0x8ea9c4").substr(2);"""
    private const val STATS_HEX_2_ORIGINAL =
        """var o="#"+playerColors[s].hex.substr(2);"""
    private const val STATS_HEX_2_PATCHED =
        """var o="#"+((playerColors[s]||playerColors[0]).hex||"0x8ea9c4").substr(2);"""
    private const val TABLE_HEX_ORIGINAL =
        """var s=playerColors[F.players[a].player].hex;s=s.split("x");"""
    private const val TABLE_HEX_PATCHED =
        """var _pc4=playerColors[F.players[a].player]||playerColors[0];var s=(_pc4&&_pc4.hex)||"0x8ea9c4";s=s.split("x");"""
    private const val UX_NO_AUTOKICK_ORIGINAL =
        """function Ux(){if(F==undefined&&An==true){Wx();return}"""
    private const val UX_NO_AUTOKICK_PATCHED =
        """function Ux(){if(F==undefined){return""}"""
    private const val XX_GUARD_ORIGINAL =
        """function Xx(t){if(!En){alert("Unable to join. Network games are currently disabled.");return}E[t].isFull=Object.keys(E[t].players).length>=E[t].maxPlayers;"""
    private const val XX_GUARD_PATCHED =
        """function Xx(t){if(!En){alert("Unable to join. Network games are currently disabled.");return}if(!E||!E[t]||!E[t].players){return}E[t].isFull=Object.keys(E[t].players).length>=E[t].maxPlayers;"""
    private const val XX_ALLOW_SPECTATE_ORIGINAL =
        """if(E[t].running){alert("Cannot join a game that is in session.");return}"""
    private const val XX_ALLOW_SPECTATE_PATCHED =
        """/* Allow joining running rooms as spectator (observer) */"""
    private const val NX_DIFF_SELECT_ORIGINAL =
        """$(".difficulty_select").selectmenu({width:62,change:"""
    private const val NX_DIFF_SELECT_PATCHED =
        """$(".difficulty_select").selectmenu({width:76,appendTo:"body",position:{my:"left bottom",at:"left top",collision:"flipfit"},change:"""
    private const val FX_TEAM_SELECT_ORIGINAL =
        """$(".team_select").selectmenu({width:60,change:"""
    private const val FX_TEAM_SELECT_PATCHED =
        """$(".team_select").selectmenu({width:66,appendTo:"body",position:{my:"left bottom",at:"left top",collision:"flipfit"},change:"""
    private const val ANIM_GUARD_1_ORIGINAL =
        """if(n){if(e.animations.currentAnim.name==t+i&&e.animations.isPlaying){return}}"""
    private const val ANIM_GUARD_1_PATCHED =
        """if(n){if(e.animations.currentAnim&&e.animations.currentAnim.name==t+i&&e.animations.isPlaying){return}}"""
    private const val ANIM_GUARD_2_ORIGINAL =
        """else{if(e.animations.currentAnim.isPlaying){return}if(e.attributes.animSpeed!=undefined){vv(e,"legs","""
    private const val ANIM_GUARD_2_PATCHED =
        """else{if(e.animations.currentAnim&&e.animations.currentAnim.isPlaying){return}if(e.attributes.animSpeed!=undefined){vv(e,"legs","""
    private const val ANIM_GUARD_3_ORIGINAL =
        """Gv(e);if(!e.animations.currentAnim.isPlaying){var l=e.x-e.lastDestination.x;"""
    private const val ANIM_GUARD_3_PATCHED =
        """Gv(e);if(!e.animations.currentAnim||!e.animations.currentAnim.isPlaying){var l=e.x-e.lastDestination.x;"""
    private const val ANIM_GUARD_4_ORIGINAL =
        """if(e.animations._anims.down!=undefined){if(e.animations.currentAnim.isPlaying==false){"""
    private const val ANIM_GUARD_4_PATCHED =
        """if(e.animations._anims.down!=undefined){if(!e.animations.currentAnim||e.animations.currentAnim.isPlaying==false){"""
    private const val G1_ORIGINAL =
        """function g1(e){var t=F.players[e].player;var i=F.players[e].team;if(F.players[e].team==0){return[z.world.centerX,z.world.centerY]}var n=L[F.url].settings.start_positions;var a=n.length;var r=f1(F);p1();var s=false;for(var o=0;o<n.length;o++){var l=n[o].length;var h=0;for(var u in F.players){if(F.players[u].teamIndex==o){h++}}if(h>l){s=true}}if(r>a||s){var d=c1(n);var c=d[t-1]}else{var f=F.players[e].teamIndex;var p=0;for(var g in F.players){if(g==e){break}if(F.players[g].team==i){p++}}var c=n[f][p]}return c}"""
    private const val G1_PATCHED =
        """function g1(e){if(!F||!F.players||!F.players[e]||F.players[e].team==0){return[z.world.centerX,z.world.centerY]}var t=parseInt(F.players[e].player,10)||1;var i=F.players[e].team;var _ms=(L[F.url]&&L[F.url].settings)||F.mapSettings;var n=_ms&&_ms.start_positions;if(!n||!n.length){return[z.world.centerX,z.world.centerY]}var a=n.length;var r=f1(F);p1();var s=false;for(var o=0;o<n.length;o++){var l=n[o].length;var h=0;for(var u in F.players){if(F.players[u]&&F.players[u].team!=0&&F.players[u].teamIndex==o){h++}}if(h>l){s=true}}var c;if(r>a||s){var d=c1(n);c=d[(Math.max(1,t)-1)%d.length]}else{var f=F.players[e].teamIndex||0;var mates=[];for(var g in F.players){if(F.players[g]&&F.players[g].team==i){mates.push(g)}}mates.sort(function(x,y){var px=parseInt(F.players[x].player,10)||0;var py=parseInt(F.players[y].player,10)||0;if(px!==py)return px-py;return x<y?-1:(x>y?1:0)});var p=Math.max(0,mates.indexOf(e));var grp=n[f%n.length];c=(grp&&grp.length)?grp[p%grp.length]:c1(n)[0]}return c||[z.world.centerX,z.world.centerY]}"""
    private const val GAME_ROOMS_LIVE_SYNC_ORIGINAL =
        """Y.on("game_rooms",function(e){if(!O){"""
    private const val GAME_ROOMS_LIVE_SYNC_PATCHED =
        """Y.on("game_rooms",function(e){if(O){try{var _er=JSON.parse(e);if(F&&F.index&&_er[F.index]&&_er[F.index].players){var _rp=_er[F.index].players;var _chg=false;for(var _pk in _rp){var _np=_rp[_pk];if(!_np||typeof _np!=="object")continue;if(!F.players[_pk]){F.players[_pk]=_np;if(!F.players[_pk].resources){F.players[_pk].resources={ore:0,carbon:0,energy:0}}if(F.players[_pk].dm==undefined)F.players[_pk].dm=1;if(F.players[_pk].dr==undefined)F.players[_pk].dr=1;_chg=true}else{if(_np.isObserver!==undefined&&F.players[_pk].isObserver!==_np.isObserver){F.players[_pk].isObserver=_np.isObserver;_chg=true}if(_np.disconnected!==undefined){F.players[_pk].disconnected=_np.disconnected}}if(!_np.isAI&&_pk!==playerName){if(!Ia||!C){Ia=true;C=true;window.__ST_keyframeUntil=Date.now()+3500;if(window.__STLog){window.__STLog("NET","Enabled live sync (Ia/C=true) for "+_pk)}}}}if(_chg&&typeof Dw==="function"&&$("#players_in_room").length>0&&$("#players_in_room").hasClass("ui-dialog-content")&&$("#players_in_room").dialog("isOpen")){Dw(false)}}}catch(_ge){}return}if(!O){"""
    private const val IW_PING_GUARD_ORIGINAL =
        """function Iw(e){if(F==undefined||F.index==0){return}F.players[e.playerKey].ping=e.ping;"""
    private const val IW_PING_GUARD_PATCHED =
        """function Iw(e){if(!e||!e.playerKey||F==undefined||F.index==0||!F.players||!F.players[e.playerKey]){return}F.players[e.playerKey].ping=e.ping;"""
    private const val PING_SELF_GUARD_ORIGINAL =
        """if(O){Oi=Date.now();F.players[playerName].ping=Ii;$("#"+Lx(playerName)+"_ping").empty();$("#"+Lx(playerName)+"_ping").append(Jx(Ii))"""
    private const val PING_SELF_GUARD_PATCHED =
        """if(O&&F&&F.players&&F.players[playerName]){Oi=Date.now();var _hasRem=!!(window.STP2P&&window.STP2P.hasRemotePeers&&window.STP2P.hasRemotePeers());var _sp=_hasRem?Ii:"N/A";F.players[playerName].ping=_sp;$("#"+Lx(playerName)+"_ping").empty();$("#"+Lx(playerName)+"_ping").append(Jx(_sp))"""
    private const val WX_RELOAD_ORIGINAL =
        """function Wx(e){if(k){$("#tutorial_box_parent").remove();k=false}F={index:0};gs=true;c="default";Y.emit("join_game",0)}"""
    private const val WX_RELOAD_PATCHED =
        """function Wx(e){if(k){$("#tutorial_box_parent").remove();k=false}F={index:0};gs=true;c="default";try{Y.emit("join_game",0)}catch(_e){}try{if(window.STP2P&&window.STP2P.isActive())window.STP2P.leaveRoom()}catch(_e2){}setTimeout(function(){window.location.replace(window.__ST_ASSET_DOWNLOADER_MODE?"/play?mode=editor":"/play")},180)}"""
    private const val QW_RELOAD_ORIGINAL =
        """function qw(){window.location="/play"}"""
    private const val QW_RELOAD_PATCHED =
        """function qw(){try{if(window.STP2P&&window.STP2P.isActive())window.STP2P.leaveRoom()}catch(_e){}setTimeout(function(){window.location.replace(window.__ST_ASSET_DOWNLOADER_MODE?"/play?mode=editor":"/play")},150)}"""
    private const val SAFE_SPAWN_ORIGINAL =
        """Y.on("spawn_from_server",function(e){Oi=Date.now();e=JSON.parse(e);var t=e.team;var i=e.playerKey;var n=e.playerNum;var a=e.autoBuild;var r=e.owner;var s=U.iterate("uid",r,2);var o=I[e.unitName].unitType;"""
    private const val SAFE_SPAWN_PATCHED =
        """Y.on("spawn_from_server",function(e){Oi=Date.now();try{e=JSON.parse(e)}catch(_se){return}if(!e||!e.unitName||typeof I==="undefined"||!I[e.unitName]||typeof U==="undefined"||!U||typeof enemyPlayers==="undefined"||!O){return}var t=e.team;var i=e.playerKey;var n=e.playerNum;var a=e.autoBuild;var r=e.owner;if(i&&F&&F.players&&!F.players[i]){F.players[i]={isAI:false,isObserver:false,player:n||1,team:t!=null?t:(n||1),playerName:i,playerKey:i,dm:1,dr:1,resources:{ore:0,carbon:0,energy:0}}}var s=(r!=null)?U.iterate("uid",r,2):null;var o=I[e.unitName].unitType;"""
    private const val SAFE_MOVE_ORIGINAL =
        """Y.on("move_from_server",function(e){Oi=Date.now();if(e==""){return}if(e==null){return}e=JSON.parse(e);Pw(e);Yw(e.units);Iw(e.meta)});"""
    private const val SAFE_MOVE_PATCHED =
        """Y.on("move_from_server",function(e){Oi=Date.now();if(!O||e==""||e==null){return}try{e=JSON.parse(e)}catch(_me){return}if(!e){return}if(e.damageDone){Pw(e)}if(e.units&&typeof enemyPlayers!=="undefined"){Yw(e.units)}if(e.meta){Iw(e.meta)}});"""
    private const val SAFE_GAME_STATE_ORIGINAL =
        """if(L[F.url].settings.start_positions.length!=t.mapSettings.start_positions.length){_("There are more players than player start positions defined in the map file. Some players will spawn at random locations.")}L[F.url].settings=t.mapSettings;F.players[playerName].startPosition=g1(playerName);"""
    private const val SAFE_GAME_STATE_PATCHED =
        """if(L[F.url]&&L[F.url].settings&&L[F.url].settings.start_positions&&t.mapSettings&&t.mapSettings.start_positions&&L[F.url].settings.start_positions.length!=t.mapSettings.start_positions.length){_("There are more players than player start positions defined in the map file. Some players will spawn at random locations.")}if(L[F.url]&&t.mapSettings){L[F.url].settings=t.mapSettings}if(F&&F.players&&!F.players[playerName]){F.players[playerName]={isAI:false,isObserver:nl===0,player:nl,team:nl,playerName:playerName,playerKey:playerName,dm:1,dr:1,resources:{ore:0,carbon:0,energy:0}}}if(F&&F.players&&F.players[playerName]){F.players[playerName].startPosition=g1(playerName)}"""
    private const val SAFE_FIN_BLDG_ORIGINAL =
        """Y.on("finished_building_server",function(e){if(enemyPlayers[e].isAuth){return}n1(enemyPlayers[e])});"""
    private const val SAFE_FIN_BLDG_PATCHED =
        """Y.on("finished_building_server",function(e){if(typeof enemyPlayers==="undefined"||!enemyPlayers[e]||enemyPlayers[e].isAuth){return}n1(enemyPlayers[e])});"""
    private const val SAFE_LVL_UP_ORIGINAL =
        """Y.on("level_up_from_server",function(e,t){Sw(enemyPlayers[e],t)});"""
    private const val SAFE_LVL_UP_PATCHED =
        """Y.on("level_up_from_server",function(e,t){if(typeof enemyPlayers==="undefined"||!enemyPlayers[e]){return}Sw(enemyPlayers[e],t)});"""
    private const val SAFE_HW_ORIGINAL =
        """function Hw(e){for(var t=0;t<e.length;t++){"""
    private const val SAFE_HW_PATCHED =
        """function Hw(e){if(!e||!e.length){return}for(var t=0;t<e.length;t++){"""
    private const val SAFE_PW_ORIGINAL =
        """function Pw(e){var t=e.damageDone;Hw(t)}"""
    private const val SAFE_PW_PATCHED =
        """function Pw(e){if(!e){return}var t=e.damageDone;Hw(t)}"""
    private const val SAFE_UW_ORIGINAL =
        """function Uw(e){if(e==undefined){return}var t={};for(var i=0;i<e.length;i++){var n=e[i][0];var a=enemyPlayers[n];if(As==false&&a.isAuth){return}"""
    private const val SAFE_UW_PATCHED =
        """function Uw(e){if(e==undefined){return}var t={};for(var i=0;i<e.length;i++){var n=e[i][0];var a=enemyPlayers[n];if(!a){continue}if(As==false&&a.isAuth){continue}"""
    private const val SAFE_JW_ORIGINAL =
        """function jw(e,t){if(enemyPlayers[e].isAuth){return}if(t==undefined){return}if(t!==false){for(var i=0;i<t.length;i++){var n=t[i][0];var a=t[i][1];var r=t[i][3];if(isNaN(r)){continue}if(enemyPlayers[e].guns[n].sprite==undefined){continue}"""
    private const val SAFE_JW_PATCHED =
        """function jw(e,t){if(!enemyPlayers[e]||enemyPlayers[e].isAuth){return}if(t==undefined){return}if(t!==false){for(var i=0;i<t.length;i++){var n=t[i][0];var a=t[i][1];var r=t[i][3];if(isNaN(r)){continue}if(!enemyPlayers[e].guns||!enemyPlayers[e].guns[n]||enemyPlayers[e].guns[n].sprite==undefined){continue}"""
    private const val SAFE_ITERATE_BLDG_ORIGINAL =
        """var h=U.iterate("uid",e.goToTarget.uid,2);if(h.finishedBuilding){Jd(e)}"""
    private const val SAFE_ITERATE_BLDG_PATCHED =
        """var h=U.iterate("uid",e.goToTarget.uid,2);if(h&&h.finishedBuilding){Jd(e)}"""
    private const val SAFE_XW_LASER_ORIGINAL =
        """if(a!=null){if(e.laserImage.widthTween.isRunning==false){e.laserImage.widthTween.start()}else{e.laserImage.widthTween.resume()}Hm(true,e.laserImage)}else{if(e.laserImage.widthTween!=undefined){e.laserImage.widthTween.pause()}if(e.unitToBuild==undefined){Hm(false,e.laserImage)}}"""
    private const val SAFE_XW_LASER_PATCHED =
        """if(e.laserImage){if(a!=null){if(e.laserImage.widthTween){if(e.laserImage.widthTween.isRunning==false){e.laserImage.widthTween.start()}else{e.laserImage.widthTween.resume()}}Hm(true,e.laserImage)}else{if(e.laserImage.widthTween!=undefined){e.laserImage.widthTween.pause()}if(e.unitToBuild==undefined){Hm(false,e.laserImage)}}}"""
    private const val SAFE_YW_GUN_ORIGINAL =
        """if(enemyPlayers[w]!=undefined){enemyPlayers[o].guns[0].targetingUnit=enemyPlayers[w]}"""
    private const val SAFE_YW_GUN_PATCHED =
        """if(enemyPlayers[w]!=undefined&&enemyPlayers[o].guns&&enemyPlayers[o].guns[0]){enemyPlayers[o].guns[0].targetingUnit=enemyPlayers[w]}"""
    private const val SAFE_YW_MISSING_ORIGINAL =
        """if(enemyPlayers[o]==undefined){console.log("trying to move a gameObject that does not exist: uid: "+o);continue}"""
    private const val SAFE_YW_MISSING_PATCHED =
        """if(enemyPlayers[o]==undefined){if(typeof window.__ST_onMissingUnit==="function"){window.__ST_onMissingUnit(o)}continue}"""
    private const val SAFE_YW_ALIVE_ORIGINAL =
        """if(enemyPlayers[o].alive==false){Y.emit("001",o);continue}"""
    private const val SAFE_YW_ALIVE_PATCHED =
        """if(enemyPlayers[o].alive==false){if(!T){Y.emit("001",o)}continue}"""
    private const val SAFE_YW_POS_ORIGINAL =
        """if(enemyPlayers[o].inCamera==false){enemyPlayers[o].x=f;enemyPlayers[o].y=p}if(m!=undefined){var R=Phaser.Math.distance(enemyPlayers[o].x,enemyPlayers[o].y,f,p);if(enemyPlayers[o].appliedFirstPosition==false||R>500){enemyPlayers[o].appliedFirstPosition=true;enemyPlayers[o].x=f;enemyPlayers[o].y=p}Vw(enemyPlayers[o],m,f,p)}"""
    private const val SAFE_YW_POS_PATCHED =
        """if(enemyPlayers[o].inCamera==false&&isFinite(f)&&isFinite(p)){enemyPlayers[o].x=f;enemyPlayers[o].y=p}if(m!=undefined){if(isFinite(f)&&isFinite(p)){var R=Phaser.Math.distance(enemyPlayers[o].x,enemyPlayers[o].y,f,p);if(enemyPlayers[o].appliedFirstPosition==false||R>500){enemyPlayers[o].appliedFirstPosition=true;if(enemyPlayers[o].networkMoveTween){enemyPlayers[o].networkMoveTween.stop()}enemyPlayers[o].x=f;enemyPlayers[o].y=p}}Vw(enemyPlayers[o],m,f,p)}else if(T==null&&isFinite(f)&&isFinite(p)){var _r2=Phaser.Math.distance(enemyPlayers[o].x,enemyPlayers[o].y,f,p);if(enemyPlayers[o].appliedFirstPosition==false||_r2>420){enemyPlayers[o].appliedFirstPosition=true;if(enemyPlayers[o].networkMoveTween){enemyPlayers[o].networkMoveTween.stop()}enemyPlayers[o].x=f;enemyPlayers[o].y=p}else if(_r2>65||(_r2>18&&(!enemyPlayers[o].networkMoveTween||!enemyPlayers[o].networkMoveTween.isRunning))){enemyPlayers[o].lastNetworkGoTo=[NaN,NaN];Vw(enemyPlayers[o],[f,p],f,p)}}"""
    private const val SAFE_VW_ORIGINAL =
        """function Vw(e,t,i,n,a){if(t[0]!=undefined&&t[1]!=undefined){var r=t[0]!=e.lastNetworkGoTo[0]||t[1]!=e.lastNetworkGoTo[1];"""
    private const val SAFE_VW_PATCHED =
        """function Vw(e,t,i,n,a){if(!e||!t){return}if(!Array.isArray(e.lastNetworkGoTo)){e.lastNetworkGoTo=[NaN,NaN]}if(t[0]!=undefined&&t[1]!=undefined){var r=t[0]!=e.lastNetworkGoTo[0]||t[1]!=e.lastNetworkGoTo[1];"""
    private const val SAFE_GW_POS_ORIGINAL =
        """if(!c){e.x=t;e.y=i}"""
    private const val SAFE_GW_POS_PATCHED =
        """if(!c||!e.appliedFirstPosition||(isFinite(t)&&isFinite(i)&&Phaser.Math.distance(e.x,e.y,t,i)>180)){if(isFinite(t)&&isFinite(i)){e.x=t;e.y=i;e.appliedFirstPosition=true}}"""
    private const val SAFE_LW_DELTA_ORIGINAL =
        """if(e.lastSentNetworkMessage!=undefined){for(var S in T){if(S!=0&&S!=1){if(Array.isArray(T[S])&&Array.isArray(e.lastSentNetworkMessage[S])){if(ye(T[S],e.lastSentNetworkMessage[S])){delete T[S]}}else{if(T[S]===e.lastSentNetworkMessage[S]){delete T[S]}}}}}e.lastSentNetworkMessage=P;"""
    private const val SAFE_LW_DELTA_PATCHED =
        """var _stNow=Date.now();var _stKf=(window.__ST_keyframeUntil&&_stNow<window.__ST_keyframeUntil)||((((parseInt(e.uid,10)||0)%10)+10)%10===(Math.floor(_stNow/250)%10));if(!_stKf&&e.lastSentNetworkMessage!=undefined){for(var S in T){if(S!=0&&S!=1){if(Array.isArray(T[S])&&Array.isArray(e.lastSentNetworkMessage[S])){if(ye(T[S],e.lastSentNetworkMessage[S])){delete T[S]}}else{if(T[S]===e.lastSentNetworkMessage[S]){delete T[S]}}}}}e.lastSentNetworkMessage=P;"""
    private const val SAFE_YW_TRY_ORIGINAL =
        """function Yw(e){for(var t=0;t<e.length;t++){var i=e[t];"""
    private const val SAFE_YW_TRY_PATCHED =
        """window.__ST_ensureNetworkSync=function(){try{if(typeof O!=="undefined"&&O&&typeof F!=="undefined"&&F&&F.players){for(var _nk in F.players){var _np=F.players[_nk];if(_np&&typeof _np==="object"&&!_np.isAI&&_nk!==playerName){if(!Ia||!C){Ia=true;C=true;window.__ST_keyframeUntil=Date.now()+3500;if(window.__STLog){window.__STLog("NET","Enabled live sync (Ia/C=true) for "+_nk)}}return true}}}}catch(_ne){}return false};window.__ST_triggerKeyframe=function(_ms){window.__ST_keyframeUntil=Date.now()+(_ms||3000)};function Yw(e){if(!Array.isArray(e)){return}for(var t=0;t<e.length;t++){try{var i=e[t];"""
    private const val SAFE_YW_END_ORIGINAL =
        """if(!enemyPlayers[o].isAuth){var L=i.bulletsShot;Uw(L)}}}function Vw("""
    private const val SAFE_YW_END_PATCHED =
        """if(!enemyPlayers[o].isAuth){var L=i.bulletsShot;Uw(L)}}catch(_ywe){}}}function Vw("""
    private const val SAFE_CW_PAUSE_ORIGINAL =
        """if(c=="default"&&Li&&Ma){if(Date.now()-Oi>5e3){"""
    private const val SAFE_CW_PAUSE_PATCHED =
        """if(c=="default"&&Li&&Ma&&!T){if(Date.now()-Oi>30e3){"""
    private const val SAFE_WW_OBS_ORIGINAL =
        """function Ww(e){if(!O){return true}if(F.players[e.playerKey]==undefined){console.log("the playerKey this unit was set to is no longer in the room.");return false}if(F.players[e.playerKey].isAI&&F.players[e.playerKey].auth==playerName){return true}if(e.player==F.players[playerName].player){return true}else{return false}}"""
    private const val SAFE_WW_OBS_PATCHED =
        """function Ww(e){if(!O||!e){return true}if(!F||!F.players||!e.playerKey||F.players[e.playerKey]==undefined){return false}if(F.players[e.playerKey].isAI&&F.players[e.playerKey].auth==playerName){return true}if(T||!F.players[playerName]||F.players[playerName].team==0){return false}if(e.player==F.players[playerName].player){return true}return false}"""
    private const val SAFE_LOOP_PK_ORIGINAL =
        """if(O){if(v.unitName=="droid"){F.players[v.playerKey].droidCount++}"""
    private const val SAFE_LOOP_PK_PATCHED =
        """if(O){if(v.playerKey&&!F.players[v.playerKey]){F.players[v.playerKey]={isAI:false,isObserver:false,player:v.player||1,team:v.team!=null?v.team:(v.player||1),playerName:v.playerKey,playerKey:v.playerKey,dm:1,dr:1,droidCount:0,militaryCount:0,numLivingUnitsForPlayer:0,popLimit:0,resources:{ore:0,carbon:0,energy:0}}}if(v.unitName=="droid"){F.players[v.playerKey].droidCount++}"""
    private const val SAFE_ECO_ON_ORIGINAL =
        """Y.on("eco_stats_from_server",function(e){if(F==undefined||F.index==0){return}e=JSON.parse(e);for(var t in e){if(F.players[t]==undefined){console.log("player does not exist nstats");continue}for(var i in e[t].chron){for(var n in e[t].chron[i]){F.players[t].stats.chron[i][n]=e[t].chron[i][n]}}for(var i in e[t].cum){F.players[t].stats.cum[i]=e[t].cum[i]}}});"""
    private const val SAFE_ECO_ON_PATCHED =
        """Y.on("eco_stats_from_server",function(e){if(F==undefined||F.index==0||!F.players){return}try{e=JSON.parse(e)}catch(_ee){return}if(!e||typeof e!=="object"){return}for(var t in e){var _sp=F.players[t];if(!_sp||typeof _sp!=="object"||!e[t]){continue}if(!_sp.stats){sb(t)}if(!_sp.stats||!_sp.stats.chron||!_sp.stats.cum){continue}for(var i in e[t].chron){if(!_sp.stats.chron[i]){_sp.stats.chron[i]={}}for(var n in e[t].chron[i]){_sp.stats.chron[i][n]=e[t].chron[i][n]}}for(var i in e[t].cum){_sp.stats.cum[i]=e[t].cum[i]}}});"""
    private const val SAFE_VB_ORIGINAL =
        """function vb(e){if(!C){return}if(c!="default"){return}var t={};for(var i in F.players){t[i]={};t[i].chron={};t[i].cum={};if(F.players[i].isAI&&F.players[i].auth==playerName||i==playerName){if(F.players[i].stats==undefined){sb(i)}var n=F.players[i].stats;for(var a in n.chron){if(mb(a)){t[i].chron[a]={};t[i].chron[a][e]=n.chron[a][e]}}for(var a in n.cum){if(mb(a)){t[i].cum[a]=n.cum[a]}}}}var r=JSON.stringify(t);Y.emit("eco_stats",r)}"""
    private const val SAFE_VB_PATCHED =
        """function vb(e){if(!C||!F||!F.players){return}if(c!="default"){return}var t={};for(var i in F.players){var _vp=F.players[i];if(!_vp||typeof _vp!=="object"){continue}t[i]={};t[i].chron={};t[i].cum={};if(_vp.isAI&&_vp.auth==playerName||i==playerName){if(!_vp.stats){sb(i)}var n=_vp.stats;if(!n||!n.chron||!n.cum){continue}for(var a in n.chron){if(mb(a)){t[i].chron[a]={};t[i].chron[a][e]=n.chron[a][e]}}for(var a in n.cum){if(mb(a)){t[i].cum[a]=n.cum[a]}}}}var r=JSON.stringify(t);Y.emit("eco_stats",r)}"""
    private const val SAFE_STATS_TICK_ORIGINAL =
        """if(F.players[playerName].stats==undefined){sb(playerName)}e=e/60;e=e.toFixed(1);if(F.players[playerName].stats.chron["Droid Count"][e]!=undefined){return}for(var t in F.players){if(F.players[t].stats==undefined){sb(t)}var i=F.players[t].isAI&&F.players[t].auth==playerName||t==playerName;F.players[t].stats.chron["Droid Count"][e]=F.players[t].droidCount;F.players[t].stats.chron["Military Count"][e]=F.players[t].militaryCount;for(var n in F.players[t].stats.cum){if(!i&&mb(n)){}else{F.players[t].stats.chron[n][e]=F.players[t].stats.cum[n]}}vb(e)}"""
    private const val SAFE_STATS_TICK_PATCHED =
        """if(!F||!F.players||!F.players[playerName]){return}if(!F.players[playerName].stats){sb(playerName)}if(!F.players[playerName].stats||!F.players[playerName].stats.chron){return}e=e/60;e=e.toFixed(1);if(!F.players[playerName].stats.chron["Droid Count"]){F.players[playerName].stats.chron["Droid Count"]={}}if(F.players[playerName].stats.chron["Droid Count"][e]!=undefined){return}for(var t in F.players){var _tp=F.players[t];if(!_tp||typeof _tp!=="object"){continue}if(!_tp.stats){sb(t)}if(!_tp.stats||!_tp.stats.chron||!_tp.stats.cum){continue}var i=_tp.isAI&&_tp.auth==playerName||t==playerName;if(!_tp.stats.chron["Droid Count"]){_tp.stats.chron["Droid Count"]={}}if(!_tp.stats.chron["Military Count"]){_tp.stats.chron["Military Count"]={}}_tp.stats.chron["Droid Count"][e]=_tp.droidCount;_tp.stats.chron["Military Count"][e]=_tp.militaryCount;for(var n in _tp.stats.cum){if(!i&&mb(n)){}else{if(!_tp.stats.chron[n]){_tp.stats.chron[n]={}}_tp.stats.chron[n][e]=_tp.stats.cum[n]}}vb(e)}"""
    private const val SAFE_END_TBL_HEAD_ORIGINAL =
        """var o=F.players[playerName].stats.cum;"""
    private const val SAFE_END_TBL_HEAD_PATCHED =
        """if(F&&F.players&&F.players[playerName]&&!F.players[playerName].stats){sb(playerName)}var o=(F&&F.players&&F.players[playerName]&&F.players[playerName].stats&&F.players[playerName].stats.cum)||{};"""
    private const val SAFE_END_TBL_ROW_ORIGINAL =
        """for(var h in F.players){var o=F.players[h].stats.cum;"""
    private const val SAFE_END_TBL_ROW_PATCHED =
        """for(var h in F.players){if(!F.players[h]||typeof F.players[h]!=="object"){continue}if(!F.players[h].stats){sb(h)}var o=(F.players[h].stats&&F.players[h].stats.cum)||{};"""
    private const val SAFE_CHART_SELF_ORIGINAL =
        """var n=F.players[playerName].stats.chron[e];"""
    private const val SAFE_CHART_SELF_PATCHED =
        """if(F&&F.players&&F.players[playerName]&&!F.players[playerName].stats){sb(playerName)}var n=(F&&F.players&&F.players[playerName]&&F.players[playerName].stats&&F.players[playerName].stats.chron&&F.players[playerName].stats.chron[e])||{};"""
    private const val SAFE_CHART_ROW_ORIGINAL =
        """if(F.players[r].stats.chron[e]==undefined){continue}"""
    private const val SAFE_CHART_ROW_PATCHED =
        """if(!F.players[r]||!F.players[r].stats||!F.players[r].stats.chron||F.players[r].stats.chron[e]==undefined){continue}"""
    private const val SAFE_ZW_ORIGINAL =
        """function Zw(){if(!O||mode=="editor"){return}for(var e in F.players){if(!C&&F.players[e].isAI||F.players[e].auth==playerName&&F.players[e].isAI){var t=F.players[e].difficulty;if(F.players[e].auth==undefined){F.players[e].auth=playerName}else{}F.players[e].globals={};F.players[e].globals.ranStartActions=false;F.players[e].globals.finishedStartActions=false;F.players[e].resources=ai[t].startResources;F.players[e].population=0;F.players[e].lastSendAllToAttack=0;F.players[e].lastMilitaryUnitBuilt=null;s_(e);if(F.gameType!="Survival"){Jw(e)}else{w_()}}}}"""
    private const val SAFE_ZW_PATCHED =
        """function Zw(){if(!O||mode=="editor"||!F||!F.players){return}for(var e in F.players){var _zp=F.players[e];if(!_zp||typeof _zp!=="object"||!_zp.isAI){continue}if(_zp.auth==playerName||(!_zp.auth&&(es||!O))){var t=_zp.difficulty||"medium";var _ac=(typeof ai!=="undefined"&&(ai[t]||ai.medium))||null;var _sr=(_ac&&_ac.startResources)?_ac.startResources:{ore:100,carbon:200,energy:200};_zp.auth=playerName;_zp.globals={ranStartActions:false,finishedStartActions:false};_zp.resources={ore:_sr.ore||0,carbon:_sr.carbon||0,energy:_sr.energy||0};_zp.population=0;_zp.lastSendAllToAttack=0;_zp.lastMilitaryUnitBuilt=null;s_(e);if(F.gameType!="Survival"){Jw(e)}else{w_()}}}}"""
    private const val SAFE_PX_ORDER_ORIGINAL =
        """if(B=="Survival"){setTimeout(function(){Zw()},5e3)}else{Zw()}e0();et();kx();Tx();Pc(true);"""
    private const val SAFE_PX_ORDER_PATCHED =
        """kx();if(B=="Survival"){setTimeout(function(){Zw()},5e3)}else{Zw()}e0();et();Tx();Pc(true);"""
    private const val SAFE_MV_ORIGINAL =
        """function Mv(e,t,i){var n=Si;if(t>n){var a=i.unitName!=undefined;"""
    private const val SAFE_MV_PATCHED =
        """function Mv(e,t,i){if(!e||!i){if(e)zv(e);return}var n=Si;if(t>n){var a=i.unitName!=undefined;"""
    private const val SAFE_E0_ORIGINAL =
        """if(O){if(d.unitName=="gladiator"&&l.bulletType=="explosive"&&d.techs["pulsar_cannons"]!=undefined){"""
    private const val SAFE_E0_PATCHED =
        """if(O&&d){if(d.unitName=="gladiator"&&l.bulletType=="explosive"&&d.techs&&d.techs["pulsar_cannons"]!=undefined){"""
    private const val SAFE_D_ORIGINAL =
        """function D_(e){if(I[e.unitName]==undefined){return}"""
    private const val SAFE_D_PATCHED =
        """function D_(e){if(!e||I[e.unitName]==undefined){return}"""
    private const val SAFE_H0_ORIGINAL =
        """function h0(e,t,i,n){t=false;if(e.unitName=="manta"||e.unitName=="harpy"||e.unitName=="droid"){t=true}if(!e.alive){return}"""
    private const val SAFE_H0_PATCHED =
        """function h0(e,t,i,n){if(!e){return}t=false;if(e.unitName=="manta"||e.unitName=="harpy"||e.unitName=="droid"){t=true}if(!e.alive){return}"""
    private const val SAFE_N1_ORIGINAL =
        """function n1(s){if(s.finishedBuilding){return}"""
    private const val SAFE_N1_PATCHED =
        """function n1(s){if(!s||s.finishedBuilding){return}"""
    private const val SAFE_JM_ORIGINAL =
        """function Jm(e,t){if(e.alive==false||e.crashing){return}if(t.finishedBuilding){e.qPaths.shift();Jd(e);return}"""
    private const val SAFE_JM_PATCHED =
        """function Jm(e,t){if(!e||!t||e.alive==false||e.crashing){return}if(t.finishedBuilding){e.qPaths.shift();Jd(e);return}"""
    private const val SAFE_P_ORIGINAL =
        """function p_(n,t,e,i,a){var r=false;var s;U.forEachAlive(function(e){if(s!=undefined){return}if(e.playerKey==n.playerKey&&e.unitName=="droid"){"""
    private const val SAFE_P_PATCHED =
        """function p_(n,t,e,i,a){if(!n){return}var r=false;var s;U.forEachAlive(function(e){if(s!=undefined){return}if(e.playerKey==n.playerKey&&e.unitName=="droid"){"""
    private const val SAFE_DEATH_ON_ORIGINAL =
        """Y.on("death_from_server",function(e,t){if(enemyPlayers[e]==undefined){return}if(enemyPlayers[e].alive==false||enemyPlayers[e].crashing){return}h0(enemyPlayers[e],undefined,enemyPlayers[t])});"""
    private const val SAFE_DEATH_ON_PATCHED =
        """Y.on("death_from_server",function(e,t){if(typeof enemyPlayers==="undefined"||!enemyPlayers[e]||enemyPlayers[e].alive==false||enemyPlayers[e].crashing){return}h0(enemyPlayers[e],undefined,enemyPlayers[t])});"""
    private const val SAFE_YW_UNITNAME_ORIGINAL =
        """if(enemyPlayers[o].unitName=="droid"&&enemyPlayers[o].isAuth==false){"""
    private const val SAFE_YW_UNITNAME_PATCHED =
        """if(enemyPlayers[o]&&enemyPlayers[o].unitName=="droid"&&enemyPlayers[o].isAuth==false){"""
    private const val SAFE_SERVER_INFO_ORIGINAL =
        """o={us_1:{alias:"US 1",location:"Dallas, Texas",url:"ws://localhost:8080/"}};"""
    private const val SAFE_SERVER_INFO_PATCHED =
        """o={us_1:{alias:"P2P",location:"WebRTC Direct",url:"ws://localhost:8080/"}};"""
    private const val SAFE_TOTAL_PLAYERS_ORIGINAL =
        """if(e>gi){gi=e}$("#total_players").text(gi+" players online")"""
    private const val SAFE_TOTAL_PLAYERS_PATCHED =
        """gi=e;$("#total_players").text(gi+" players online")"""
    private const val MAP_STATIC_TAG_ORIGINAL =
        """for(var r=0;r<f.length;r++){staticGrid.nodes[f[r][0]][f[r][1]].walkable=false}"""
    private const val MAP_STATIC_TAG_PATCHED =
        """for(var r=0;r<f.length;r++){if(staticGrid.nodes[f[r][0]]&&staticGrid.nodes[f[r][0]][f[r][1]]){staticGrid.nodes[f[r][0]][f[r][1]].walkable=false;staticGrid.nodes[f[r][0]][f[r][1]].isMapStatic=true}}"""
    private const val HF_SAFE_ORIGINAL =
        """if(e.nextWalkToNode.x==staticGrid.nodes[i][n].x&&e.nextWalkToNode.y==staticGrid.nodes[i][n].y){continue}"""
    private const val HF_SAFE_PATCHED =
        """if(e.nextWalkToNode&&e.nextWalkToNode.x==staticGrid.nodes[i][n].x&&e.nextWalkToNode.y==staticGrid.nodes[i][n].y){continue}"""
    private const val LP_SAFE_ORIGINAL =
        """function lp(e){staticGrid.nodes[e[1]][e[0]].walkable=true}"""
    private const val LP_SAFE_PATCHED =
        """function lp(e){if(!e||typeof staticGrid==="undefined"||!staticGrid.nodes||!staticGrid.nodes[e[1]]||!staticGrid.nodes[e[1]][e[0]]){return}if(window.__ST_releaseNode){window.__ST_releaseNode(staticGrid.nodes[e[1]][e[0]])}else{staticGrid.nodes[e[1]][e[0]].walkable=true}}"""
    private const val HP_SAFE_ORIGINAL =
        """function hp(t){if(t.path[0]!=undefined){var i=staticGrid;var e=G;if(I[t.unitName].size=="lg"){var e=Yo;var i=Hf(t)}var n=V((t.path[0]-e/2)/e);var a=V((t.path[1]-e/2)/e);if(i.nodes[a][n].walkable||Us){"""
    private const val HP_SAFE_PATCHED =
        """function hp(t){if(t.waitInt){clearInterval(t.waitInt);t.waitInt=undefined}if(t.path[0]!=undefined){var i=staticGrid;var e=G;if(I[t.unitName].size=="lg"){var e=Yo;var i=Hf(t)}var n=V((t.path[0]-e/2)/e);var a=V((t.path[1]-e/2)/e);if(!i.nodes[a]||!i.nodes[a][n]){return}if(i.nodes[a][n].walkable||Us){"""
    private const val YF_CLEAN_ORIGINAL =
        """e.path=[];if(e.moveTween!=undefined){e.moveTween.stop()}Xv(e,true);if(e.goToMatrixNode!=undefined){e.goToMatrixNode.walkable=true;var h=e.goToMatrixNode;e.goToTarget=undefined;clearInterval(e.findPathInterval)}if(e.finalNode!=undefined){e.finalNode.walkable=true}var u=q(Phaser.Math.snapToFloor(i,l)/l);var d=q(Phaser.Math.snapToFloor(t,l)/l);if(n.nodes[u]==undefined){e.animations.currentAnim.stop();return}if(n.nodes[u][d]==undefined){e.animations.currentAnim.stop();return}"""
    private const val YF_CLEAN_PATCHED =
        """e.path=[];if(e.waitInt){clearInterval(e.waitInt);e.waitInt=undefined}if(e.moveTween!=undefined){e.moveTween.stop()}Xv(e,true);if(e.goToMatrixNode!=undefined){if(window.__ST_releaseNode){window.__ST_releaseNode(e.goToMatrixNode)}else{e.goToMatrixNode.walkable=true}var h=e.goToMatrixNode;e.goToMatrixNode=undefined;e.goToTarget=undefined;clearInterval(e.findPathInterval)}if(e.finalNode!=undefined){if(window.__ST_releaseNode){window.__ST_releaseNode(e.finalNode)}else{e.finalNode.walkable=true}e.finalNode=undefined}if(e.nextWalkToNode!=undefined){if(window.__ST_releaseNode){window.__ST_releaseNode(e.nextWalkToNode)}else{e.nextWalkToNode.walkable=true}e.nextWalkToNode=undefined}var u=q(Phaser.Math.snapToFloor(i,l)/l);var d=q(Phaser.Math.snapToFloor(t,l)/l);if(n.nodes[u]==undefined||n.nodes[u][d]==undefined){if(e.animations&&e.animations.currentAnim){e.animations.currentAnim.stop()}return}"""
    private const val YF_GHOST_ORIGINAL =
        """if(n.nodes[g][p].walkable==false){var m=zp(p,g,n,undefined,undefined,true,e);if(m==undefined){console.log("there are none");return}g=m[1];p=m[0]}if(e.nextWalkToNode!=undefined){e.nextWalkToNode.walkable=true}if(n.nodes[g]!=undefined&&n.nodes[g][p]!=undefined){n.nodes[g][p].walkable=false;e.goToMatrixNode=n.nodes[g][p]}"""
    private const val YF_GHOST_PATCHED =
        """if(l===G&&window.__ST_clearIfGhostNode){window.__ST_clearIfGhostNode(p,g,e);window.__ST_clearIfGhostNode(c,f,e)}if(n.nodes[g][p].walkable==false){var m=zp(p,g,n,undefined,undefined,true,e);if(m==undefined){console.log("there are none");return}g=m[1];p=m[0]}if(l===G&&window.__ST_isTileOccupiedByGround&&window.__ST_findFreeTile&&window.__ST_isTileOccupiedByGround(p,g,e)){var _stFt=window.__ST_findFreeTile(p,g,e,n);if(_stFt){p=_stFt[0];g=_stFt[1]}}if(e.nextWalkToNode!=undefined){if(window.__ST_releaseNode){window.__ST_releaseNode(e.nextWalkToNode)}else{e.nextWalkToNode.walkable=true}e.nextWalkToNode=undefined}if(l===G&&n.nodes[g]!=undefined&&n.nodes[g][p]!=undefined&&!n.nodes[g][p].isWater&&!n.nodes[g][p].isMapStatic){n.nodes[g][p].walkable=false;e.goToMatrixNode=n.nodes[g][p];if(window.__ST_lockNode){window.__ST_lockNode(n.nodes[g][p])}}"""
    private const val VF_RETRY_ORIGINAL =
        """var u=dh.findPath(a,r,o,s,h);if(u[0]==undefined){tp(n);np(n);n.animations.currentAnim.stop();return;"""
    private const val VF_RETRY_PATCHED =
        """var _stBlk=(t===G&&window.__ST_markStandingUnits)?window.__ST_markStandingUnits(h,n,a,r,o,s):false;var u=dh.findPath(a,r,o,s,h);if(u[0]==undefined&&_stBlk){h=l.clone();h=Xf(h);if(h.nodes[r]&&h.nodes[r][a]){h.nodes[r][a].walkable=true}if(h.nodes[s]&&h.nodes[s][o]){h.nodes[s][o].walkable=true}u=dh.findPath(a,r,o,s,h)}if(u[0]==undefined){var _stC=0;if(t===G&&window.__ST_scrubGhostGrid){_stC=window.__ST_scrubGhostGrid(true)}var _stFix=(h.nodes[r]&&h.nodes[r][a]&&!h.nodes[r][a].walkable)||(h.nodes[s]&&h.nodes[s][o]&&!h.nodes[s][o].walkable);if(_stC>0||_stFix){if(_stC>0&&t===G){h=staticGrid.clone();h=Xf(h)}if(h.nodes[r]&&h.nodes[r][a]){h.nodes[r][a].walkable=true}if(h.nodes[s]&&h.nodes[s][o]){h.nodes[s][o].walkable=true}u=dh.findPath(a,r,o,s,h)}}if(u[0]==undefined){tp(n);np(n);if(n.animations&&n.animations.currentAnim){n.animations.currentAnim.stop()}return;"""
    private const val VF_FINAL_NODE_ORIGINAL =
        """var y=q(Phaser.Math.snapToFloor(n.endOfPath[1],t)/t);var b=q(Phaser.Math.snapToFloor(n.endOfPath[0],t)/t);if(staticGrid.nodes[y]!=undefined&&staticGrid.nodes[y][b]!=undefined){staticGrid.nodes[y][b].walkable=false;n.finalNode=staticGrid.nodes[y][b]}"""
    private const val VF_FINAL_NODE_PATCHED =
        """var _fs=(typeof G==="number"&&G>0)?G:t;var y=q(Phaser.Math.snapToFloor(n.endOfPath[1],_fs)/_fs);var b=q(Phaser.Math.snapToFloor(n.endOfPath[0],_fs)/_fs);if(staticGrid.nodes[y]!=undefined&&staticGrid.nodes[y][b]!=undefined&&staticGrid.nodes[y][b].walkable&&!staticGrid.nodes[y][b].isWater&&!staticGrid.nodes[y][b].isMapStatic){staticGrid.nodes[y][b].walkable=false;n.finalNode=staticGrid.nodes[y][b];if(window.__ST_lockNode){window.__ST_lockNode(staticGrid.nodes[y][b])}}"""
    private const val TP_RELEASE_ORIGINAL =
        """e.timesWaited=0;clearInterval(e.waitInt);"""
    private const val TP_RELEASE_PATCHED =
        """e.timesWaited=0;if(e.waitInt){clearInterval(e.waitInt);e.waitInt=undefined}if(e.goToMatrixNode!=undefined){if(window.__ST_releaseNode){window.__ST_releaseNode(e.goToMatrixNode)}e.goToMatrixNode=undefined}if(e.finalNode!=undefined){if(window.__ST_releaseNode){window.__ST_releaseNode(e.finalNode)}e.finalNode=undefined}if(e.nextWalkToNode!=undefined){if(window.__ST_releaseNode){window.__ST_releaseNode(e.nextWalkToNode)}e.nextWalkToNode=undefined}"""
    private const val ND_FIX_ORIGINAL =
        """zo=false;Go=0;X=[]}function Bd(e){"""
    private const val ND_FIX_PATCHED =
        """zo=false;Go=0;X=[];f=undefined;if(typeof window.__ST_clearMenuArm==="function"){window.__ST_clearMenuArm()}if(!Sr&&typeof $==="function"){$("#command_window_container").css({visibility:"hidden"});$(".unit_menu").css({display:"none"});$("#unit_info").hide()}}function Bd(e){"""
    private const val DOLLAR0_FIX_ORIGINAL =
        """var i=true;if(f!=undefined){if(f.unitName==e.unitName){i=false}}if(i){$("#"+t).css({width:0,visibility:"hidden"})}$("#"+t).show();"""
    private const val DOLLAR0_FIX_PATCHED =
        """var i=true;if(typeof f!=="undefined"&&f&&f.alive!==false&&f.selected&&typeof X!=="undefined"&&X&&X.length>0&&X.indexOf(f)!==-1&&f.unitName==e.unitName){i=false}if(i){$("#"+t).css({display:"none",width:0,visibility:"hidden"})}else{$("#"+t).css({display:"block",visibility:"visible",width:"auto"})}"""
    private const val HP_LOCK_ORIGINAL =
        """staticGrid.nodes[o][s].walkable=false;t.nextWalkToNode=staticGrid.nodes[o][s]}else{i.nodes[a][n].walkable=false;t.nextWalkToNode=i.nodes[a][n]}"""
    private const val HP_LOCK_PATCHED =
        """if(staticGrid.nodes[o]&&staticGrid.nodes[o][s]){staticGrid.nodes[o][s].walkable=false;t.nextWalkToNode=staticGrid.nodes[o][s];if(window.__ST_lockNode){window.__ST_lockNode(staticGrid.nodes[o][s])}}}else{i.nodes[a][n].walkable=false;t.nextWalkToNode=i.nodes[a][n];if(window.__ST_lockNode){window.__ST_lockNode(i.nodes[a][n])}}"""
    private const val HP_WAIT_LOCK_ORIGINAL =
        """if(i.nodes[a][n].walkable){if(t.nextWalkToNode!=undefined){t.nextWalkToNode.walkable=true}t.timesWaited=0;i.nodes[a][n].walkable=false;t.nextWalkToNode=i.nodes[a][n];clearInterval(t.waitInt);up(t);${'$'}f(t)}"""
    private const val HP_WAIT_LOCK_PATCHED =
        """if(i.nodes[a][n].walkable){if(t.nextWalkToNode!=undefined){if(window.__ST_releaseNode){window.__ST_releaseNode(t.nextWalkToNode)}else{t.nextWalkToNode.walkable=true}}t.timesWaited=0;i.nodes[a][n].walkable=false;t.nextWalkToNode=i.nodes[a][n];if(window.__ST_lockNode){window.__ST_lockNode(i.nodes[a][n])}clearInterval(t.waitInt);up(t);${'$'}f(t)}"""
    private const val SPAWN_LOCK_ORIGINAL =
        """g.nextWalkToNode=staticGrid.nodes[y][v];g.nextWalkToNode.walkable=false"""
    private const val SPAWN_LOCK_PATCHED =
        """g.nextWalkToNode=staticGrid.nodes[y][v];g.nextWalkToNode.walkable=false;if(window.__ST_lockNode){window.__ST_lockNode(g.nextWalkToNode)}"""
    private const val HM_NO_LEAK_ORIGINAL =
        """function Hm(e,t){if(t.parent==null){return}if(t.parent.isAuth==false||${'$'}n==false){if(e){t.visible=true}else{t.visible=false}return}if(e){var i=z.add.tween(t).to({alpha:1},300,Phaser.Easing.Linear.None,false);i.onComplete.add(function(){t.visible=true})}else{var i=z.add.tween(t).to({alpha:0},300,Phaser.Easing.Linear.None,false);i.onComplete.add(function(){t.visible=false})}i.start()}"""
    private const val HM_NO_LEAK_PATCHED =
        """function Hm(e,t){if(!t||t.parent==null){return}var _v=!!e;if(t.__stVisTarget===_v&&t.visible===_v&&t.alpha===(_v?1:0)){return}t.__stVisTarget=_v;t.visible=_v;t.alpha=_v?1:0}"""
    private const val PY_NO_TWEEN_ORIGINAL =
        """var l=z.rnd.between(6,10)/50*(r+o)*-1;z.add.tween(e.burners[s].scale).to({x:l},100,Phaser.Easing.Linear.None,true)"""
    private const val PY_NO_TWEEN_PATCHED =
        """if(!e.inCamera||!e.visible){continue}var l=z.rnd.between(6,10)/50*(r+o)*-1;if(e.burners[s]&&e.burners[s].scale){e.burners[s].scale.x=l}"""
    private const val SP_SAFE_ORIGINAL =
        """var n=setInterval(function(){var e=Phaser.Math.distance(t.x,t.y,i.x,i.y);if(e>80){clearInterval(n);t.isWaiting=false;t.moveTween.resume();up(t)}},500)"""
    private const val SP_SAFE_PATCHED =
        """var n=setInterval(function(){if(!t||t.alive===false||!t.moveTween||!i||i.alive===false){clearInterval(n);if(t){t.isWaiting=false}return}var e=Phaser.Math.distance(t.x,t.y,i.x,i.y);if(e>80){clearInterval(n);t.isWaiting=false;t.moveTween.resume();up(t)}},500)"""
    private const val EV_DROID_ORIGINAL =
        """if(e.targetingSilo!=undefined){e.distanceToStop=10}var o=e.unitToBuild==undefined&&e.plantPoint==undefined;e.isIdle=o;if(o&&e.goToTarget==undefined){e.goToTarget={x:e.x,y:e.y}}var l=e.distanceToStop;if(e.goToTarget!=undefined){var a=Phaser.Math.distance(e.x,e.y,e.goToTarget.x,e.goToTarget.y)}if(a>l&&e.goToTarget!=undefined){e.hovering=false;e.body.maxVelocity.setTo(e.attributes.maxVelocity);e.isIdle=false;wv(e,e.goToTarget);z.physics.arcade.velocityFromRotation(e.rotation,e.attributes.maxVelocity,e.body.velocity)}else{zv(e)}"""
    private const val EV_DROID_PATCHED =
        """if(e.targetingSilo!=undefined&&e.targetingSilo.alive===false){e.targetingSilo=undefined;e.goToTarget=undefined}if(e.targetingSilo!=undefined){e.distanceToStop=42}var o=e.unitToBuild==undefined&&e.plantPoint==undefined;e.isIdle=o;if(o&&e.goToTarget==undefined){e.goToTarget={x:e.x,y:e.y}}var l=e.distanceToStop;if(e.goToTarget!=undefined){var a=Phaser.Math.distance(e.x,e.y,e.goToTarget.x,e.goToTarget.y)}if(a>l&&e.goToTarget!=undefined){e.hovering=false;var _mv=e.attributes.maxVelocity;e.body.maxVelocity.setTo(_mv);e.isIdle=false;if((e.targetingSilo!=undefined||e.plantPoint!=undefined)&&a<150){e.body.angularVelocity=0;e.timeTurningLeft=0;e.timeTurningRight=0;e.rotation=Phaser.Math.angleBetween(e.x,e.y,e.goToTarget.x,e.goToTarget.y);if(e.targetingSilo!=undefined&&a<95){_mv=Math.min(_mv,Math.max(48,a*1.15))}}else{wv(e,e.goToTarget)}z.physics.arcade.velocityFromRotation(e.rotation,_mv,e.body.velocity)}else{zv(e)}"""
    private const val RV_DROID_ORIGINAL =
        """if(e.plantPoint!=undefined&&e.isAuth){var i=e.plantPoint.plant.resourceType;if(e[i]>=Re[i].capacity){nv(e,i,true);if(e.targetingSilo!=undefined){var t=Phaser.Math.distance(e.x,e.y,e.targetingSilo.x,e.targetingSilo.y);if(t<50){if(F.players[e.playerKey]!=undefined){F.players[e.playerKey].resources[i]+=e[i]}ob(e.playerKey,m(i)+" Collected",e[i]);e[i]=0;lv(e,i);e.targetingSilo=undefined;nv(e,i,false);return}}Hm(false,e.laserImage);e.goToTarget=Xm(e);return}}"""
    private const val RV_DROID_PATCHED =
        """if(e.plantPoint!=undefined&&e.plantPoint.plant&&e.isAuth){var i=e.plantPoint.plant.resourceType;if(e[i]>=Re[i].capacity){nv(e,i,true);if(e.targetingSilo!=undefined&&e.targetingSilo.alive===false){e.targetingSilo=undefined}if(e.targetingSilo!=undefined){var t=Phaser.Math.distance(e.x,e.y,e.targetingSilo.x,e.targetingSilo.y);if(t<72){if(F.players[e.playerKey]!=undefined){F.players[e.playerKey].resources[i]+=e[i]}ob(e.playerKey,m(i)+" Collected",e[i]);e[i]=0;lv(e,i);e.targetingSilo=undefined;nv(e,i,false);return}Hm(false,e.laserImage);e.goToTarget=e.targetingSilo;return}Hm(false,e.laserImage);e.goToTarget=Xm(e);return}}"""
    private const val WV_CLAMP_ORIGINAL =
        """if(Cp(e.rotation,a)&&e.timeTurningRight<500){e.body.angularVelocity+=P;e.timeTurningRight++;"""
    private const val WV_CLAMP_PATCHED =
        """if(Cp(e.rotation,a)&&e.timeTurningRight<500){e.body.angularVelocity=Math.min(220,e.body.angularVelocity+P);e.timeTurningRight++;"""
    private const val WV_CLAMP_L_ORIGINAL =
        """else if(e.timeTurningLeft<500){e.body.angularVelocity-=P;e.timeTurningLeft++;"""
    private const val WV_CLAMP_L_PATCHED =
        """else if(e.timeTurningLeft<500){e.body.angularVelocity=Math.max(-220,e.body.angularVelocity-P);e.timeTurningLeft++;"""
    private const val WEBGL_AA_OFF_ORIGINAL =
        """var Jn=true;var Zn=false;"""
    private const val WEBGL_AA_OFF_PATCHED =
        """var Jn=false;var Zn=false;"""
    private const val WEBGL_OPAQUE_ORIGINAL =
        """renderer:Phaser.AUTO,parent:"game",antialias:Jn,resolution:1,transparent:true,clearBeforeRender:false,multiTexture:true"""
    private const val WEBGL_OPAQUE_PATCHED =
        """renderer:Phaser.AUTO,parent:"game",antialias:Jn,resolution:1,transparent:false,clearBeforeRender:false,multiTexture:true"""
    private const val SHADOW_RT_INIT_ORIGINAL =
        """if(Kn){shadowRenderTextureScale=1;Ca=z.add.renderTexture(z.camera.width*shadowRenderTextureScale,z.camera.height*shadowRenderTextureScale);shadowsRenderTextureSprite=z.add.sprite(0,0,Ca);shadowsRenderTextureSprite.fixedToCamera=true;shadowsRenderTextureSprite.tint=0;shadowsRenderTextureSprite.alpha=Ps}"""
    private const val SHADOW_RT_INIT_PATCHED =
        """if(Kn){shadowRenderTextureScale=1;var _sw=window.__ST_mobileNoShadows?16:z.camera.width*shadowRenderTextureScale;var _sh=window.__ST_mobileNoShadows?16:z.camera.height*shadowRenderTextureScale;Ca=z.add.renderTexture(_sw,_sh);shadowsRenderTextureSprite=z.add.sprite(0,0,Ca);shadowsRenderTextureSprite.fixedToCamera=true;shadowsRenderTextureSprite.tint=0;shadowsRenderTextureSprite.alpha=Ps;if(window.__ST_mobileNoShadows){shadowsRenderTextureSprite.visible=false}}"""
    private const val SHADOW_KN_MODE_ORIGINAL =
        """var ${'$'}n=false;var Kn=true;"""
    private const val SHADOW_KN_MODE_PATCHED =
        """var ${'$'}n=false;var Kn=false;"""
    private const val SHADOW_GROUP_ORIGINAL =
        """shadows=z.add.spriteBatch();"""
    private const val SHADOW_GROUP_PATCHED =
        """shadows=z.add.group();"""
    private const val SHADOW_CG_NO_RESIZE_ORIGINAL =
        """if(Kn&&Ca!=undefined){Ca.resize(e,t,true)}"""
    private const val SHADOW_CG_NO_RESIZE_PATCHED =
        """if(Kn&&Ca!=undefined&&!window.__ST_mobileNoShadows){Ca.resize(e,t,true)}"""
    private const val SHADOW_CLEAR_SKIP_ORIGINAL =
        """if(Kn&&e){Ca.clear()}"""
    private const val SHADOW_CLEAR_SKIP_PATCHED =
        """if(Kn&&e&&!window.__ST_mobileNoShadows){Ca.clear()}"""
    private const val SHADOW_CORPSE_SKIP_ORIGINAL =
        """if(e){for(var d in on){if(on[d].visible){fv(on[d])}}}"""
    private const val SHADOW_CORPSE_SKIP_PATCHED =
        """if(e&&!window.__ST_mobileNoShadows&&Kn){for(var d in on){if(on[d].visible){fv(on[d])}}}"""
    private const val SHADOW_FV_SKIP_ORIGINAL =
        """function fv(e){if(!e.alive){if(!cv(z,e)){return}}else{if(!e.inCamera)return}if(Kn){Ca.renderXY(e,e.x-shadowsRenderTextureSprite.x+e.shadow.distanceX,e.y-shadowsRenderTextureSprite.y+e.shadow.distanceY)}else{var t=e.x;var i=e.y;if(Gr){t=0;i=0}if(e.shadow!=undefined){e.shadow.x=t+e.shadow.distanceX;e.shadow.y=i+e.shadow.distanceY;if(!Gr){e.shadow.rotation=e.rotation}}for(var n=0;n<e.children.length;n++){if(e.children[n].shadow!=undefined){e.children[n].shadow.x=t+e.children[n].shadow.distanceX;e.children[n].shadow.y=i+e.children[n].shadow.distanceY;if(!Gr){e.children[n].shadow.rotation=e.children[n].rotation}}}}}"""
    private const val SHADOW_FV_SKIP_PATCHED =
        """function fv(e){if(!e||window.__ST_mobileNoShadows){return}if(!e.alive){if(!cv(z,e)){if(!Kn&&e.shadow&&(e.__stShVis||e.shadow.visible)){e.shadow.visible=false;if(e.children){for(var _hc=0;_hc<e.children.length;_hc++){if(e.children[_hc]&&e.children[_hc].shadow){e.children[_hc].shadow.visible=false}}}e.__stShVis=false;e.__stShDirty=true}return}}else{if(!e.inCamera||!e.visible){if(!Kn&&e.shadow&&(e.__stShVis||e.shadow.visible)){e.shadow.visible=false;if(e.children){for(var _hc2=0;_hc2<e.children.length;_hc2++){if(e.children[_hc2]&&e.children[_hc2].shadow){e.children[_hc2].shadow.visible=false}}}e.__stShVis=false;e.__stShDirty=true}return}}if(window.__ST_shadowZoomingUntil&&Date.now()<window.__ST_shadowZoomingUntil){return}if(Kn){Ca.renderXY(e,e.x-shadowsRenderTextureSprite.x+e.shadow.distanceX,e.y-shadowsRenderTextureSprite.y+e.shadow.distanceY);return}var _sh=e.shadow;var _isStatic=(e.unitType==="building"&&e.subType!=="turret")||e.objectType==="plant"||!e.alive;var _vis=!!e.visible;var _f=e.frame;var _rot=e.rotation;var _sx=e.scale?e.scale.x:1;var _sy=e.scale?e.scale.y:1;var _dx=_sh?_sh.distanceX:0;var _dy=_sh?_sh.distanceY:0;if(_sh&&!e.__stShDirty&&e.__stShVis===_vis&&e.__stShX===e.x&&e.__stShY===e.y&&e.__stShRot===_rot&&e.__stShFrame===_f&&e.__stShDx===_dx&&e.__stShDy===_dy&&e.__stShSx===_sx&&e.__stShSy===_sy){if(_isStatic){e.__stShBaked=true}return}var t=e.x;var i=e.y;if(Gr){t=0;i=0}if(_sh!=undefined){_sh.visible=_vis;_sh.x=t+_dx;_sh.y=i+_dy;if(!Gr){_sh.rotation=_rot}if(_f!==undefined&&_sh.frame!==_f){_sh.frame=_f}if(_sh.scale&&(_sh.scale.x!==_sx||_sh.scale.y!==_sy)){_sh.scale.setTo(_sx,_sy)}}for(var n=0;n<e.children.length;n++){var _ch=e.children[n];if(_ch&&_ch.shadow!=undefined){var _cs=_ch.shadow;_cs.visible=_vis;_cs.x=t+_cs.distanceX;_cs.y=i+_cs.distanceY;if(!Gr){_cs.rotation=_ch.rotation}}}e.__stShX=e.x;e.__stShY=e.y;e.__stShRot=_rot;e.__stShFrame=_f;e.__stShDx=_dx;e.__stShDy=_dy;e.__stShSx=_sx;e.__stShSy=_sy;e.__stShVis=_vis;e.__stShDirty=false;if(_isStatic){e.__stShBaked=true}}"""
    private const val SHADOW_VV_DIRTY_ORIGINAL =
        """if(r==undefined){if(e.shadow!=undefined&&!Kn){e.shadow.animations.play(t,i,n)}}"""
    private const val SHADOW_VV_DIRTY_PATCHED =
        """if(r==undefined){e.__stShDirty=true;e.__stShBaked=false;if(e.shadow!=undefined&&!Kn&&e.shadow.animations){e.shadow.animations.play(t,i,n)}}"""
    private const val SHADOW_YV_DIRTY_ORIGINAL =
        """if(n==undefined){if(e.shadow!=undefined&&!Kn){e.shadow.animations.stop(t)}}"""
    private const val SHADOW_YV_DIRTY_PATCHED =
        """if(n==undefined){e.__stShDirty=true;e.__stShBaked=false;if(e.shadow!=undefined&&!Kn&&e.shadow.animations){e.shadow.animations.stop(t)}}"""
    private const val SHADOW_LOOP_BAKE_ORIGINAL =
        """if(v.visible&&v.inCamera&&e){fv(v)}"""
    private const val SHADOW_LOOP_BAKE_PATCHED =
        """if(v.visible&&v.inCamera&&e){if(!v.__stShBaked||v.__stShDirty||v.__stShX!==v.x||v.__stShY!==v.y||v.__stShRot!==v.rotation||v.__stShFrame!==v.frame||v.__stShVis!==v.visible){fv(v)}}else if((!v.visible||!v.inCamera)&&!Kn&&v.shadow&&(v.__stShVis||v.shadow.visible)){v.shadow.visible=false;if(v.children){for(var _sc=0;_sc<v.children.length;_sc++){if(v.children[_sc]&&v.children[_sc].shadow){v.children[_sc].shadow.visible=false}}}v.__stShVis=false;v.__stShDirty=true;v.__stShBaked=false}"""
    private const val SHADOW_REVIVE_ORIGINAL =
        """if(!Kn){g.shadow.revive();g.shadow.alpha=Ps}g.shadow.distanceX=g.attributes.shadowXY[0];g.shadow.distanceY=g.attributes.shadowXY[1];"""
    private const val SHADOW_REVIVE_PATCHED =
        """if(!Kn&&g.shadow){g.shadow.revive();g.shadow.alpha=Ps;g.shadow.visible=true}if(g.shadow){g.shadow.distanceX=g.attributes.shadowXY[0];g.shadow.distanceY=g.attributes.shadowXY[1]}g.__stShBaked=false;g.__stShDirty=true;"""
    private const val SHADOW_KILL_ORIGINAL =
        """if(!Kn){e.shadow.kill();if(Xt){e.shadow.visible=true;e.shadow.renderable=true}}"""
    private const val SHADOW_KILL_PATCHED =
        """if(!Kn&&e.shadow){e.shadow.kill();if(Xt){e.shadow.visible=true;e.shadow.renderable=true}else{e.shadow.visible=false}}if(!Kn&&e.children){for(var _kc=0;_kc<e.children.length;_kc++){if(e.children[_kc]&&e.children[_kc].shadow){e.children[_kc].shadow.visible=false}}}e.__stShVis=false;e.__stShBaked=false;e.__stShDirty=true;"""
    private const val TREE_TWEEN_SKIP_ORIGINAL =
        """function Wg(e,t){var i=zl.between(0,3e3);var n=3500;var a=1.3;e.smoothed=true;e.angle=a*-1;var r=z.add.tween(e).to({rotation:a*(Math.PI/180)},n,Phaser.Easing.Quadratic.InOut,t,i,-1,true);e.treeTween=r}function Xg(){setTimeout(function(){U.forEach(function(e){if(e.objectType=="plant"){e.treeTween.start()}})},3e3)}"""
    private const val TREE_TWEEN_SKIP_PATCHED =
        """function Wg(e,t){if(window.__ST_MOBILE_MODE){e.smoothed=false;return}var i=zl.between(0,3e3);var n=3500;var a=1.3;e.smoothed=true;e.angle=a*-1;var r=z.add.tween(e).to({rotation:a*(Math.PI/180)},n,Phaser.Easing.Quadratic.InOut,t,i,-1,true);e.treeTween=r}function Xg(){if(window.__ST_MOBILE_MODE){return}setTimeout(function(){U.forEach(function(e){if(e.objectType=="plant"&&e.treeTween){e.treeTween.start()}})},3e3)}"""
    private const val BOP_TWEEN_SKIP_ORIGINAL =
        """function Gv(e){if(I[e.unitName].bopOptions==undefined){return}"""
    private const val BOP_TWEEN_SKIP_PATCHED =
        """function Gv(e){if(window.__ST_MOBILE_MODE){return}if(I[e.unitName].bopOptions==undefined){return}"""
    private const val UNIT_DOTS_THROTTLE_ORIGINAL =
        """if(tr==1){if(or){unitDots.clear();Pg()}"""
    private const val UNIT_DOTS_THROTTLE_PATCHED =
        """if(tr==1){if(or){var _dn=z.time.now;window.__ST_drawDots=!window.__ST_lastDotMs||_dn<window.__ST_lastDotMs||(_dn-window.__ST_lastDotMs>=150);if(window.__ST_drawDots){window.__ST_lastDotMs=_dn;unitDots.clear();Pg()}}"""
    private const val FOW_FILL_SYNC_ORIGINAL =
        """if(Zn&&jn&&or){var n=true;if(n){miniMap.fow.fill(0,0,0)}}"""
    private const val FOW_FILL_SYNC_PATCHED =
        """if(Zn&&jn&&or){var n=true;if(n&&window.__ST_drawDots){miniMap.fow.fill(0,0,0)}}"""
    private const val UNIT_DOTS_SG_ORIGINAL =
        """if(tr==1){if(or){Sg(v,n)}}"""
    private const val UNIT_DOTS_SG_PATCHED =
        """if(tr==1){if(or&&window.__ST_drawDots){Sg(v,n)}}"""
    private const val RV_SMOKE_THROTTLE_ORIGINAL =
        """if(e.inCamera&&e.visible){Bb(undefined,"whiteSmokeEmitter",0,"smoke.png","ADD",true,e.plantPoint.x,e.plantPoint.y,{scale:.1})}"""
    private const val RV_SMOKE_THROTTLE_PATCHED =
        """if(e.inCamera&&e.visible&&window.STEngine&&window.STEngine.getZoom()<=1.45&&((e.__stSmk=((e.__stSmk||0)+1))%8===0)){Bb(undefined,"whiteSmokeEmitter",0,"smoke.png","ADD",true,e.plantPoint.x,e.plantPoint.y,{scale:.1})}"""
    private const val SV_SMOKE_THROTTLE_ORIGINAL =
        """e.laserImage.widthTweenLine.fromAngle(e.x,e.y,e.rotation,e.laserImage.width);Bb(undefined,"whiteSmokeEmitter",0,"smoke.png","ADD",true,e.laserImage.widthTweenLine.end.x,e.laserImage.widthTweenLine.end.y,{scale:.1})"""
    private const val SV_SMOKE_THROTTLE_PATCHED =
        """if(window.STEngine&&window.STEngine.getZoom()<=1.45&&((e.__stSmk=((e.__stSmk||0)+1))%10===0)){e.laserImage.widthTweenLine.fromAngle(e.x,e.y,e.rotation,e.laserImage.width);Bb(undefined,"whiteSmokeEmitter",0,"smoke.png","ADD",true,e.laserImage.widthTweenLine.end.x,e.laserImage.widthTweenLine.end.y,{scale:.1})}"""
    private const val C0_PARTICLE_CAP_ORIGINAL =
        """var h=e*7e-4;var t=5;if(s==undefined){var s=3}var u=0;var d=setInterval(function(){u++;if(u>h){clearInterval(d)}"""
    private const val C0_PARTICLE_CAP_PATCHED =
        """var h=Math.min(10,Math.ceil(e*3e-4));var t=45;if(s==undefined){var s=2}else{s=Math.min(2,s)}var u=0;var d=setInterval(function(){u++;if(u>h){clearInterval(d);return}"""
    private const val L0_THROTTLE_ORIGINAL =
        """function l0(i){var n=setInterval(function(){if(!i.alive){clearInterval(n);return}var e={lifespan:{min:500,max:1e3},scale:{min:.1,max:.7}};var t;Bb(undefined,"blackSmokeEmitter2",0,"smoke2.png",t,true,i.x,i.y,e)},50)}"""
    private const val L0_THROTTLE_PATCHED =
        """function l0(i){var n=setInterval(function(){if(!i||!i.alive){clearInterval(n);return}if(!i.inCamera||(window.STEngine&&window.STEngine.getZoom()>1.65)){return}var e={lifespan:{min:500,max:900},scale:{min:.1,max:.6}};var t;Bb(undefined,"blackSmokeEmitter2",0,"smoke2.png",t,true,i.x,i.y,e)},180)}"""
    private const val TV_SOUND_THROTTLE_ORIGINAL =
        """function tv(e){var t=e.laserImage!=undefined&&e.laserImage.visible;var i=.3;if(e.elecSound!=undefined){if(e.elecSound.isPlaying&&!t){e.elecSound.stop()}else if(!e.elecSound.isPlaying&&t){var n=D("elec2",3e3,i,false,e);if(n!=undefined){e.elecSound=n}}if(t){e.elecSound.volume=Ze(e)*i*bu}}else{if(t){var n=D("elec2",3e3,i,false,e);if(n!=undefined){e.elecSound=n}}}}"""
    private const val TV_SOUND_THROTTLE_PATCHED =
        """function tv(e){var t=e.laserImage!=undefined&&e.laserImage.visible;if(!t){if(e.elecSound&&e.elecSound.isPlaying){e.elecSound.stop()}return}if(window.__ST_MOBILE_MODE&&!e.selected&&window.STEngine&&window.STEngine.getZoom()>1.45){if(e.elecSound&&e.elecSound.isPlaying){e.elecSound.stop()}return}var _nowT=z.time.now;if(e.__stTvMs&&_nowT-e.__stTvMs<350){return}e.__stTvMs=_nowT;var i=.3;if(e.elecSound!=undefined){if(!e.elecSound.isPlaying){var _sn=D("elec2",3e3,i,false,e);if(_sn!=undefined){e.elecSound=_sn}}e.elecSound.volume=Ze(e)*i*bu}else{var _sn2=D("elec2",3e3,i,false,e);if(_sn2!=undefined){e.elecSound=_sn2}}}"""
    private const val UB_ROCKET_CLAMP_ORIGINAL =
        """function Ub(e,t,i){e.rocketInt=setInterval(function(){if(e.alive==false||e==null||e==undefined||e.crashing){window.clearInterval(e.rocketInt);return}if(z.paused){return}if(e.inCamera&&e.visible){rocketTrailEmitter.emit(t,e.x,e.y)}},i);La.push(e.rocketInt)}"""
    private const val UB_ROCKET_CLAMP_PATCHED =
        """function Ub(e,t,i){e.rocketInt=setInterval(function(){if(!e||e.alive==false||e.crashing){window.clearInterval(e.rocketInt);return}if(z.paused){return}if(e.inCamera&&e.visible&&(!window.STEngine||window.STEngine.getZoom()<=1.85)){rocketTrailEmitter.emit(t,e.x,e.y)}},Math.max(40,i||40));La.push(e.rocketInt)}"""
    private const val YG_KEEP_ZOOM_ORIGINAL =
        """function yg(){if(!z.isRunning){return}var e=$(window).height();var t=$(window).width();n=1;cg(t,e);z.renderer.resize(t,e);_g()}"""
    private const val YG_KEEP_ZOOM_PATCHED =
        """function yg(){if(!z.isRunning){return}if(window.__ST_menuOpen){return}var e=Math.max(200,$(window).height()||window.innerHeight||400);var t=Math.max(320,$(window).width()||window.innerWidth||800);var curN=(typeof n==="number"&&isFinite(n)&&n>0)?Math.max(0.55,Math.min(2.5,n)):1;n=curN;var w=Math.max(320,Math.round(t*curN));var h=Math.max(200,Math.round(e*curN));if(z.renderer){var tr=Math.max(0.42,Math.min(2.0,1.05/curN));z.renderer.resolution=tr;if(z.renderer.renderSession){z.renderer.renderSession.resolution=tr}}cg(w,h);z.renderer.resize(w,h);_g();if(typeof wg==="function"){wg()}}"""
    private const val WEBGL_RESIZE_SYNC_RES_ORIGINAL =
        """O.WebGLRenderer.prototype.resize=function(e,t){this.width=e*this.resolution;this.height=t*this.resolution;"""
    private const val WEBGL_RESIZE_SYNC_RES_PATCHED =
        """O.WebGLRenderer.prototype.resize=function(e,t){if(this.renderSession){this.renderSession.resolution=this.resolution}this.width=e*this.resolution;this.height=t*this.resolution;"""
    private const val GRAY_CORPSE_1_ORIGINAL =
        """l.frame=i.frame;l.filters=[gray];"""
    private const val GRAY_CORPSE_1_PATCHED =
        """l.frame=i.frame;l.filters=null;l.tint=5789784;l.alpha=.68;"""
    private const val GRAY_CORPSE_2_ORIGINAL =
        """e.filters=[gray];e.crashing=true;"""
    private const val GRAY_CORPSE_2_PATCHED =
        """e.filters=null;e.tint=5789784;e.alpha=.68;e.crashing=true;"""
    private const val GRAY_LOCKED_ORIGINAL =
        """s.filters=[gray];s.locked=true;"""
    private const val GRAY_LOCKED_PATCHED =
        """s.filters=null;s.tint=7368816;s.alpha=.7;s.locked=true;"""
    private const val REVIVE_UNTINT_ORIGINAL =
        """g.crashing=false;g.filters=null;"""
    private const val REVIVE_UNTINT_PATCHED =
        """g.crashing=false;g.filters=null;g.tint=16777215;g.alpha=1;"""
    private const val UNLOCK_UNTINT_ORIGINAL =
        """enemyPlayers[n].filters=null;"""
    private const val UNLOCK_UNTINT_PATCHED =
        """enemyPlayers[n].filters=null;enemyPlayers[n].tint=16777215;enemyPlayers[n].alpha=1;"""
    private const val H0_PY_OBS_ORIGINAL =
        """if(O){if(e.player==F.players[playerName].player){Py(e.unitName,false)}}"""
    private const val H0_PY_OBS_PATCHED =
        """if(O){if(T||(F&&F.players&&F.players[playerName]&&e.player==F.players[playerName].player)){Py(e.unitName,false,e.player)}}"""
    private const val PY_SAFE_ORIGINAL =
        """function Py(e,t,i){if(T){var n="#unit_types_"+i+" "}else{var n=""}var a=$(n+"."+e+"_count").text();if(t){a++}else{a--}if(a==0){$("#unit_types "+n+"."+e).remove();return}$(n+"."+e+"_count").text(a)}"""
    private const val PY_SAFE_PATCHED =
        """function Py(e,t,i){if(T){var n="#unit_types_"+i+" "}else{var n=""}var el=$(n+"."+e+"_count");if(el.length<1){return}var a=parseInt(el.text(),10)||0;if(t){a++}else{a--}if(a<=0){$("#unit_types "+n+"."+e).remove();return}el.text(a)}"""
    private const val ID_PAUSE_MENU_ORIGINAL =
        """open:function(e,t){if(!C&&O){z.paused=true}},close:function(e,t){if(!C&&O){z.paused=false}}"""
    private const val ID_PAUSE_MENU_PATCHED =
        """open:function(e,t){window.__ST_menuOpen=true;window.__ST_savedZoomN=(typeof n==="number"&&isFinite(n)&&n>0)?n:1;try{document.body.classList.add("st-menu-open");if(typeof rr!=="undefined"&&rr){rr.visible=false}if(window.$)$("#mini_map_container").hide()}catch(_oe){}if(!C&&O){z.paused=true}},close:function(e,t){window.__ST_menuOpen=false;try{document.body.classList.remove("st-menu-open");if(typeof or!=="undefined"&&or){if(typeof rr!=="undefined"&&rr){rr.visible=true}if(window.$)$("#mini_map_container").show()}}catch(_ce){}if(!C&&O){z.paused=false}try{var _sz=window.__ST_savedZoomN;if(O&&typeof _sz==="number"&&isFinite(_sz)&&_sz>0&&Math.abs((n||1)-_sz)>0.02&&window.STEngine&&window.STEngine.setZoom){window.STEngine.setZoom(_sz)}else{if(typeof _g==="function")_g();if(typeof wg==="function")wg()}}catch(_ze){}}"""
    private const val UX_INIT_SELECTS_ORIGINAL =
        """$("#"+o).append(b);$(".difficulty_select").val(ha);Nx();Fx();"""
    private const val UX_INIT_SELECTS_PATCHED =
        """$("#"+o).append(b);if(F.players[h].isAI){$("."+f+" select.difficulty_select").val(c||ha)}Nx();Fx();jx(u,d,c);"""
    private const val MW_SORT_ROWS_ORIGINAL =
        """while(a>s){$("tr.empty_player").first().remove();a=$("tr.empty_player").length}}"""
    private const val MW_SORT_ROWS_PATCHED =
        """while(a>s){$("tr.empty_player").first().remove();a=$("tr.empty_player").length}var _stb=$(".player_list tbody").length>0?$(".player_list tbody"):$(".player_list");if(_stb.length>0){var _used={};_stb.find("tr:not(.empty_player)").each(function(){var _pn=parseInt($(this).find(".player_num").text(),10);if(_pn>0)_used[_pn]=true});var _free=[];for(var _sl=1;_sl<=n;_sl++){if(!_used[_sl])_free.push(_sl)}var _ei=0;_stb.find("tr.empty_player").each(function(){var _fs=_free[_ei]!=null?_free[_ei]:(n+_ei+1);_ei++;$(this).attr("data-slot",String(_fs));$(this).find(".player_num").text(String(_fs))});var _rows=_stb.children("tr").get();var _sorted=_rows.slice().sort(function(_ra,_rb){var _sa=parseInt($(_ra).hasClass("empty_player")?$(_ra).attr("data-slot"):$(_ra).find(".player_num").text(),10)||999;var _sb=parseInt($(_rb).hasClass("empty_player")?$(_rb).attr("data-slot"):$(_rb).find(".player_num").text(),10)||999;return _sa-_sb});var _diff=false;for(var _ri=0;_ri<_rows.length;_ri++){if(_rows[_ri]!==_sorted[_ri]){_diff=true;break}}if(_diff){for(var _rj=0;_rj<_sorted.length;_rj++){_stb.append(_sorted[_rj])}}}}"""
    private const val PLAY_UPDATE_SEP_ORIGINAL =
        """update:function(){yc();if(${'$'}s!=undefined){${'$'}s()}}"""
    private const val PLAY_UPDATE_SEP_PATCHED =
        """update:function(){yc();if(${'$'}s!=undefined){${'$'}s()}if(O&&!z.paused&&window.__ST_tickUnitSeparation){window.__ST_tickUnitSeparation()}}"""
    private const val AI_FAIR_RESOURCES_ORIGINAL =
        """medium:{targetCommandCenterCount:1,targetDroidsHarvestingPer50Seconds:1,targetMaxDroidsHarvesting:20,targetGeneratorCount:0,targetLaserTurrets:3,targetBombards:2,targetMilitaryCount:20,targetAirstripCount:1,targetFactoryCount:2,targetTankFactoryCount:1,targetTechLabCount:1,randomSendToAttack:.5,sendAllToAttackTime:100,targetDisruptorCount:1,startResources:{ore:100,carbon:300,energy:300},minFirstAttackTime:200,minFirstAllAttackTime:300},hard:{targetCommandCenterCount:1,targetDroidsHarvestingPer50Seconds:1,targetMaxDroidsHarvesting:30,targetGeneratorCount:0,targetLaserTurrets:3,targetBombards:2,targetMilitaryCount:35,targetAirstripCount:2,targetFactoryCount:2,targetTankFactoryCount:2,targetTechLabCount:1,randomSendToAttack:.6,sendAllToAttackTime:100,startResources:{ore:500,carbon:700,energy:700},minFirstAttackTime:0,minFirstAllAttackTime:200,targetDisruptorCount:2}"""
    private const val AI_FAIR_RESOURCES_PATCHED =
        """medium:{targetCommandCenterCount:1,targetDroidsHarvestingPer50Seconds:1,targetMaxDroidsHarvesting:20,targetGeneratorCount:0,targetLaserTurrets:3,targetBombards:2,targetMilitaryCount:20,targetAirstripCount:1,targetFactoryCount:2,targetTankFactoryCount:1,targetTechLabCount:1,randomSendToAttack:.5,sendAllToAttackTime:100,targetDisruptorCount:1,startResources:Fe,minFirstAttackTime:200,minFirstAllAttackTime:300},hard:{targetCommandCenterCount:1,targetDroidsHarvestingPer50Seconds:1,targetMaxDroidsHarvesting:30,targetGeneratorCount:0,targetLaserTurrets:3,targetBombards:2,targetMilitaryCount:35,targetAirstripCount:2,targetFactoryCount:2,targetTankFactoryCount:2,targetTechLabCount:1,randomSendToAttack:.6,sendAllToAttackTime:100,startResources:Fe,minFirstAttackTime:0,minFirstAllAttackTime:200,targetDisruptorCount:2}"""
    private const val AI_POP_HONEST_ORIGINAL =
        """if((v.unitName=="silo"||v.unitName=="command_center")&&(v.finishedBuilding||F.players[v.playerKey].isAI))"""
    private const val AI_POP_HONEST_PATCHED =
        """if((v.unitName=="silo"||v.unitName=="command_center")&&v.finishedBuilding)"""
    private const val AI_DRONE_BATCH_FIX_ORIGINAL =
        """if(l.unitName=="command_center"&&!l.computerCreatingUnit){var u=Math.floor(z.time.totalElapsedSeconds()/50);var d=Me+u*ai[e].targetDroidsHarvestingPer50Seconds;var c=d-t.all_droids.length;if(t.all_droids.length<h&&c>0&&C_(l,"droid")){for(var n=0;n<c;n++){f_(l,I["droid"].buildTime,b,"droid")}}}"""
    private const val AI_DRONE_BATCH_FIX_PATCHED =
        """if(l.unitName=="command_center"&&!l.computerCreatingUnit){var _u=Math.floor(z.time.totalElapsedSeconds()/50);var _d=Me+_u*ai[e].targetDroidsHarvestingPer50Seconds;if(t.all_droids.length<h&&t.all_droids.length<_d&&C_(l,"droid")){f_(l,I["droid"].buildTime,b,"droid")}}"""
    private const val AI_SURRENDER_HOOK_ORIGINAL =
        """if(k&&t.all_command_centers.length<1||x>35&&t.buildings.length<5&&t.all_droids.length<5&&t.militaryUnits.length<5){r_(b);clearInterval(w);return}"""
    private const val AI_SURRENDER_HOOK_PATCHED =
        """if(k&&t.all_command_centers.length<1){r_(b);clearInterval(w);return}if(window.__ST_AI&&window.__ST_AI.tick(b,t)){clearInterval(w);return}"""
    private const val AI_ATTACK_FOW_ORIGINAL =
        """function c_(e,t){if(k){return}var i=z.time.totalElapsedSeconds();if(i<t){return}e.goToTarget=v0(e,U.children,false,999999,undefined,true);if(e.goToTarget!=undefined){e.followingUnit=e.goToTarget}}"""
    private const val AI_ATTACK_FOW_PATCHED =
        """function c_(e,t){if(window.__ST_AI){window.__ST_AI.commandAttack(e,t);return}if(k){return}var i=z.time.totalElapsedSeconds();if(i<t){return}e.goToTarget=v0(e,U.children,false,999999,undefined,true);if(e.goToTarget!=undefined){e.followingUnit=e.goToTarget}}"""
    private const val AI_SCOUT_READY_ORIGINAL =
        """if(n<=i*10||B=="Survival"){var a=ai[t].minFirstAttackTime;if(B=="Survival"){var a=0}c_(e,a)}else{i_(e,4e3)}"""
    private const val AI_SCOUT_READY_PATCHED =
        """if(B!="Survival"&&window.__ST_AI){window.__ST_AI.onUnitReady(e,t)}else if(n<=i*10||B=="Survival"){var a=ai[t].minFirstAttackTime;if(B=="Survival"){var a=0}c_(e,a)}else{i_(e,4e3)}"""
    private const val AI_DYN_ECO_ORIGINAL =
        """if(t.idleDroids.length>1){if(r>=percentCarbonToHarvest){var y="ore"}else{var y="carbon"}if(t.idleDroids[n].plantPoint==undefined)l_(t.idleDroids[n],y)}"""
    private const val AI_DYN_ECO_PATCHED =
        """if(t.idleDroids.length>0){var y=(window.__ST_AI&&window.__ST_AI.pickResource)?window.__ST_AI.pickResource(b,t):(r>=percentCarbonToHarvest?"ore":"carbon");if(t.idleDroids[n].plantPoint==undefined)l_(t.idleDroids[n],y)}"""
    private val missingAllShiftedRegex = Regex("""^game_vx/assets/game_objects/all_shifted/all-(\d+)\.png$""")
    private val techIconFallbacks = mapOf(
        "game_vx/css/images/dt/sort_both.png" to """<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 18 18"><path d="M9 3l4 5H5zM9 15l4-5H5z" fill="#8ea9c4" opacity="0.65"/></svg>""",
        "game_vx/css/images/dt/sort_asc.png" to """<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 18 18"><path d="M9 3l4 5H5z" fill="#ffe693"/><path d="M9 15l4-5H5z" fill="#8ea9c4" opacity="0.3"/></svg>""",
        "game_vx/css/images/dt/sort_desc.png" to """<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 18 18"><path d="M9 3l4 5H5z" fill="#8ea9c4" opacity="0.3"/><path d="M9 15l4-5H5z" fill="#ffe693"/></svg>""",
        "game_vx/assets/ui/tech_icons/attack.png" to """<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="8" fill="#1b1214" stroke="#ff5e6c" stroke-width="3"/><path d="M18 46L44 20M34 18h12v12M16 38l10 10M24 30l10 10" stroke="#ffb3ba" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round" fill="none"/><circle cx="46" cy="18" r="3" fill="#ffdf7a"/></svg>""",
        "game_vx/assets/ui/tech_icons/armor.png" to """<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="8" fill="#101e2b" stroke="#6ec4ff" stroke-width="3"/><path d="M32 10L50 17v15c0 11-8 19-18 23-10-4-18-12-18-23V17l18-7z" fill="#1f4e78" stroke="#bde3ff" stroke-width="3.5" stroke-linejoin="round"/><path d="M32 17v31M21 26h22" stroke="#ffe693" stroke-width="3" stroke-linecap="round"/></svg>""",
        "game_vx/assets/ui/tech_icons/stealth.png" to """<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="8" fill="#141824" stroke="#9b8cff" stroke-width="3"/><path d="M10 32s9-14 22-14 22 14 22 14-9 14-22 14-22-14-22-14z" fill="none" stroke="#c8beff" stroke-width="3.5"/><circle cx="32" cy="32" r="6" fill="#9b8cff"/><path d="M16 48L48 16" stroke="#ffdf7a" stroke-width="4" stroke-linecap="round"/></svg>""",
        "game_vx/assets/ui/tech_icons/super.png" to """<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="8" fill="#241b0c" stroke="#ffcc4d" stroke-width="3"/><circle cx="32" cy="32" r="16" fill="none" stroke="#ffe693" stroke-width="3" stroke-dasharray="6 4"/><circle cx="32" cy="32" r="8" fill="#ff9d2e"/><path d="M32 8v10M32 46v10M8 32h10M46 32h10" stroke="#ffe693" stroke-width="3.5" stroke-linecap="round"/></svg>""",
        "game_vx/assets/ui/tech_icons/cannon.png" to """<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="8" fill="#16202a" stroke="#42e8ff" stroke-width="3"/><path d="M14 42l22-22 8 8-22 22z" fill="#2d7ea3" stroke="#9cf5ff" stroke-width="3"/><circle cx="46" cy="18" r="6" fill="#e6ffff" stroke="#42e8ff" stroke-width="2.5"/><path d="M14 48h28" stroke="#8ea9c4" stroke-width="4" stroke-linecap="round"/></svg>""",
        "game_vx/assets/ui/tech_icons/ionic_thrusters.png" to """<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="8" fill="#0d2226" stroke="#2ee59d" stroke-width="3"/><path d="M16 40l14-24h10L28 32h14L24 52l4-12H16z" fill="#2ee59d" stroke="#d8fff0" stroke-width="2" stroke-linejoin="round"/></svg>""",
        "game_vx/assets/ui/tech_icons/radar.png" to """<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="8" fill="#0e2218" stroke="#53f08c" stroke-width="3"/><circle cx="32" cy="32" r="20" fill="none" stroke="#53f08c" stroke-width="2.5" opacity="0.65"/><circle cx="32" cy="32" r="12" fill="none" stroke="#53f08c" stroke-width="2" opacity="0.65"/><path d="M32 32L47 17" stroke="#c8ffd9" stroke-width="3.5" stroke-linecap="round"/><circle cx="40" cy="24" r="3" fill="#ffe693"/><circle cx="24" cy="39" r="2.5" fill="#53f08c"/></svg>"""
    )

    fun intercept(
        context: Context,
        request: WebResourceRequest,
        onLog: ((String, String) -> Unit)? = null
    ): WebResourceResponse {
        val uri = request.url
        val host = uri.host?.lowercase(Locale.US)

        if (host != VIRTUAL_HOST) {
            if (host == "pagead2.googlesyndication.com") {
                return WebResourceResponse(
                    "application/javascript",
                    "UTF-8",
                    200,
                    "OK",
                    emptyMap(),
                    ByteArrayInputStream(ByteArray(0))
                )
            }
            onLog?.invoke("WARN", "Blocked external: $uri")
            return emptyResponse(404, "Offline blocked")
        }

        val rawPath = uri.encodedPath ?: "/"
        val decodedPath = (Uri.decode(rawPath) ?: "/").trimStart('/')

        if (decodedPath.startsWith("cdn-cgi/") || decodedPath.startsWith(".well-known/")) {
            return emptyResponse(404, "Not Found")
        }

        if (decodedPath.split('/').any { it == ".." }) {
            onLog?.invoke("ERR", "Blocked traversal: $decodedPath")
            return emptyResponse(403, "Forbidden")
        }

        val assetPath = resolveAssetPath(decodedPath, uri)
            ?: return emptyResponse(404, "Not Found")

        // Dynamically patch entry HTML & st16.js in memory so strike-mock/site stays untouched in Git
        if (assetPath == "play") {
            return servePatchedPlay(context, onLog)
        }
        if (assetPath == "game_vx/js/cc/st16.js") {
            return servePatchedSt16(context, onLog)
        }
        return try {
            val stream = context.assets.open(assetPath)
            val mime = guessMimeType(assetPath)
            val encoding = if (isTextMime(mime)) "UTF-8" else null
            WebResourceResponse(
                mime,
                encoding,
                200,
                "OK",
                mapOf(
                    "Access-Control-Allow-Origin" to "https://$VIRTUAL_HOST",
                    "Cache-Control" to "public, max-age=86400"
                ),
                stream
            )
        } catch (_: IOException) {
            if (BuildConfig.ASSET_DOWNLOADER_MODE) {
                val cached = AssetDownloader.openCachedAsset(context, decodedPath)
                if (cached != null) {
                    val mime = guessMimeType(decodedPath)
                    val encoding = if (isTextMime(mime)) "UTF-8" else null
                    return WebResourceResponse(
                        mime,
                        encoding,
                        200,
                        "OK",
                        mapOf(
                            "Access-Control-Allow-Origin" to "https://$VIRTUAL_HOST",
                            "Cache-Control" to "no-store"
                        ),
                        cached
                    )
                }
                val fetched = AssetDownloader.fetchAndSave(context, decodedPath, onLog)
                if (fetched != null) {
                    val mime = fetched.contentType.ifBlank { guessMimeType(decodedPath) }
                    val encoding = if (isTextMime(mime)) "UTF-8" else null
                    return WebResourceResponse(
                        mime,
                        encoding,
                        200,
                        "OK",
                        mapOf(
                            "Access-Control-Allow-Origin" to "https://$VIRTUAL_HOST",
                            "Cache-Control" to "no-store"
                        ),
                        AssetDownloader.bytesToStream(fetched.bytes)
                    )
                }
            }
            val techSvg = techIconFallbacks[assetPath]
            if (techSvg != null) {
                WebResourceResponse(
                    "image/svg+xml",
                    "UTF-8",
                    200,
                    "OK",
                    mapOf(
                        "Access-Control-Allow-Origin" to "https://$VIRTUAL_HOST",
                        "Cache-Control" to "public, max-age=86400"
                    ),
                    ByteArrayInputStream(techSvg.toByteArray(Charsets.UTF_8))
                )
            } else {
                onLog?.invoke("WARN", "404 asset: /$decodedPath")
                emptyResponse(404, "Not Found")
            }
        }
    }

    private fun servePatchedPlay(
        context: Context,
        onLog: ((String, String) -> Unit)?
    ): WebResourceResponse {
        return try {
            var html = context.assets.open("play").bufferedReader(Charsets.UTF_8).use { it.readText() }
            val downloaderHeadScript = if (BuildConfig.ASSET_DOWNLOADER_MODE) {
                """<script>window.__ST_ASSET_DOWNLOADER_MODE=true;if(!/[?&]mode=editor/.test(location.search)){location.replace('/play?mode=editor');}</script>"""
            } else {
                ""
            }
            val headInject = """
                <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover" />
                $downloaderHeadScript
            """.trimIndent()
            val tailCssInject = """<link rel="stylesheet" href="/android/mobile_patch.css?v=2" />"""

            if (!html.contains("viewport-fit=cover")) {
                html = html.replaceFirst("</head>", "$headInject\n</head>")
            }
            html = gaScriptRegex.replace(html, "")
            html = socketIoScriptRegex.replace(html, "")
            html = cloudflareScriptRegex.replace(html, "")
            if (!html.contains("mock_ws.js")) {
                val target = """<script src="/game_vx/js/cc/st16.js"></script>"""
                val replacement = """
                    <script src="/android/p2p_client.js"></script>
                    <script src="/android/mock_ws.js"></script>
                    <script src="/android/i18n.js"></script>
                    <script src="/android/touch_bridge.js"></script>
                    <script src="/game_vx/js/cc/st16.js"></script>
                """.trimIndent()
                html = html.replaceFirst(target, replacement)
            }
            if (!html.contains("mobile_patch.css")) {
                html = html.replaceFirst("</body>", "$tailCssInject\n</body>")
            }

            WebResourceResponse(
                "text/html",
                "UTF-8",
                200,
                "OK",
                mapOf("Access-Control-Allow-Origin" to "https://$VIRTUAL_HOST"),
                ByteArrayInputStream(html.toByteArray(Charsets.UTF_8))
            )
        } catch (e: IOException) {
            onLog?.invoke("ERR", "Failed to load play: ${e.message}")
            emptyResponse(500, "Failed to load play")
        }
    }

    private fun servePatchedSt16(
        context: Context,
        onLog: ((String, String) -> Unit)?
    ): WebResourceResponse {
        val bytes = cachedPatchedSt16 ?: synchronized(this) {
            cachedPatchedSt16 ?: try {
                var js = context.assets.open("game_vx/js/cc/st16.js")
                    .bufferedReader(Charsets.UTF_8).use { it.readText() }
                val apiJs = context.assets.open("android/engine_api.js")
                    .bufferedReader(Charsets.UTF_8).use { it.readText() }

                val hnPatched = js.contains(HN_ORIGINAL)
                val edPatched = js.contains(EDITOR_ORIGINAL)
                val mmPatched = js.contains(MINIMAP_POS_ORIGINAL) && js.contains(CG_SCALE_ORIGINAL)
                val fsPatched = js.contains(FULLSCREEN_BTN_ORIGINAL)
                val zxPatched = js.contains(ZX_ORIGINAL)
                val sbPatched = js.contains(SB_ORIGINAL)
                val obPatched = js.contains(OB_ORIGINAL)
                val mtPatched = js.contains(MT_ORIGINAL)
                val pcPatched = js.contains(PC_ORIGINAL)
                val pc0Patched = js.contains(PC0_ORIGINAL)
                val skPatched = js.contains(SPRITE_KEY_ORIGINAL)
                val mhPatched = js.contains(MINIMAP_HEX_ORIGINAL)
                val rmPatched = js.contains(REMOVE_HANDLER_ORIGINAL)
                val clPatched = js.contains(CLEANUP_TR_ORIGINAL)
                val uoPatched = js.contains(UX_OBS_ORIGINAL)
                val mwPatched = js.contains(MW_FN_ORIGINAL) && js.contains(MW_LOOP_ORIGINAL)
                val dgPatched = js.contains(DG_PAINT_ORIGINAL)
                val nwPatched = js.contains(NW_TEX_ORIGINAL)
                val xePatched = js.contains(XE_FN_ORIGINAL)
                val touchPatched = js.contains(PHASER_DOC_TM_ORIGINAL) && js.contains(PHASER_TOUCH_PD_ORIGINAL)
                val aiPatched = js.contains(AI_LOOP_ORIGINAL)
                val gunPatched = js.contains(GUN_ROT_ORIGINAL)
                val egPatched = js.contains(END_GAME_ON_ORIGINAL)
                val dwPatched = js.contains(DW_FN_ORIGINAL)
                val obsAiPatched = js.contains(OBS_AI_BASE_ORIGINAL)
                val wI18nPatched = js.contains(W_I18N_ORIGINAL)
                val tutBoxPatched = js.contains(TUT_BOX_ORIGINAL)
                val tutDonePatched = js.contains(TUT_DONE_ORIGINAL)
                val tutSkipPatched = js.contains(TUT_SKIP_ORIGINAL)
                val dlgPatched = js.contains(SAFE_DIALOG_DESTROY_ORIGINAL)
                val safeJoinPatched = js.contains(START_POS_SETTINGS_ORIGINAL) && js.contains(LOBBY_HEX_1_ORIGINAL) && js.contains(LOBBY_HEX_2_ORIGINAL) && js.contains(CHAT_HEX_ORIGINAL) && js.contains(STATS_HEX_1_ORIGINAL) && js.contains(STATS_HEX_2_ORIGINAL) && js.contains(TABLE_HEX_ORIGINAL)
                val joinGuardPatched = js.contains(UX_NO_AUTOKICK_ORIGINAL) && js.contains(XX_GUARD_ORIGINAL)
                val uxExtrasPatched = js.contains(XX_ALLOW_SPECTATE_ORIGINAL) && js.contains(NX_DIFF_SELECT_ORIGINAL) && js.contains(FX_TEAM_SELECT_ORIGINAL)
                val animGuardPatched = js.contains(ANIM_GUARD_1_ORIGINAL) && js.contains(ANIM_GUARD_2_ORIGINAL) && js.contains(ANIM_GUARD_3_ORIGINAL) && js.contains(ANIM_GUARD_4_ORIGINAL)
                val g1Patched = js.contains(G1_ORIGINAL)
                val specSyncPatched = js.contains(GAME_ROOMS_LIVE_SYNC_ORIGINAL) && js.contains(IW_PING_GUARD_ORIGINAL) && js.contains(PING_SELF_GUARD_ORIGINAL)
                val reloadPatched = js.contains(WX_RELOAD_ORIGINAL) && js.contains(QW_RELOAD_ORIGINAL)
                val netSafePatched = js.contains(SAFE_SPAWN_ORIGINAL) && js.contains(SAFE_MOVE_ORIGINAL) && js.contains(SAFE_GAME_STATE_ORIGINAL) && js.contains(SAFE_FIN_BLDG_ORIGINAL) && js.contains(SAFE_LVL_UP_ORIGINAL) && js.contains(SAFE_HW_ORIGINAL) && js.contains(SAFE_PW_ORIGINAL) && js.contains(SAFE_UW_ORIGINAL) && js.contains(SAFE_JW_ORIGINAL) && js.contains(SAFE_ITERATE_BLDG_ORIGINAL) && js.contains(SAFE_XW_LASER_ORIGINAL) && js.contains(SAFE_YW_GUN_ORIGINAL)
                val syncArchPatched = js.contains(SAFE_YW_MISSING_ORIGINAL) && js.contains(SAFE_YW_ALIVE_ORIGINAL) && js.contains(SAFE_YW_POS_ORIGINAL) && js.contains(SAFE_VW_ORIGINAL) && js.contains(SAFE_GW_POS_ORIGINAL) && js.contains(SAFE_LW_DELTA_ORIGINAL) && js.contains(SAFE_YW_TRY_ORIGINAL) && js.contains(SAFE_YW_END_ORIGINAL) && js.contains(SAFE_CW_PAUSE_ORIGINAL) && js.contains(SAFE_WW_OBS_ORIGINAL) && js.contains(SAFE_LOOP_PK_ORIGINAL)
                val safeStatsPatched = js.contains(SAFE_ECO_ON_ORIGINAL) && js.contains(SAFE_VB_ORIGINAL) && js.contains(SAFE_STATS_TICK_ORIGINAL) && js.contains(SAFE_END_TBL_HEAD_ORIGINAL) && js.contains(SAFE_END_TBL_ROW_ORIGINAL) && js.contains(SAFE_CHART_SELF_ORIGINAL) && js.contains(SAFE_CHART_ROW_ORIGINAL)
                val safeZwPatched = js.contains(SAFE_ZW_ORIGINAL) && js.contains(SAFE_PX_ORDER_ORIGINAL)
                val safeUnitNamePatched = js.contains(SAFE_MV_ORIGINAL) && js.contains(SAFE_E0_ORIGINAL) && js.contains(SAFE_D_ORIGINAL) && js.contains(SAFE_H0_ORIGINAL) && js.contains(SAFE_N1_ORIGINAL) && js.contains(SAFE_JM_ORIGINAL) && js.contains(SAFE_P_ORIGINAL) && js.contains(SAFE_DEATH_ON_ORIGINAL) && js.contains(SAFE_YW_UNITNAME_ORIGINAL)
                val lobbyP2pPatched = js.contains(SAFE_SERVER_INFO_ORIGINAL) && js.contains(SAFE_TOTAL_PLAYERS_ORIGINAL)
                val pathFixPatched = js.contains(MAP_STATIC_TAG_ORIGINAL) && js.contains(HF_SAFE_ORIGINAL) && js.contains(LP_SAFE_ORIGINAL) && js.contains(HP_SAFE_ORIGINAL) && js.contains(YF_CLEAN_ORIGINAL) && js.contains(YF_GHOST_ORIGINAL) && js.contains(VF_RETRY_ORIGINAL) && js.contains(VF_FINAL_NODE_ORIGINAL) && js.contains(TP_RELEASE_ORIGINAL)
                val ghostMenuPatched = js.contains(ND_FIX_ORIGINAL) && js.contains(DOLLAR0_FIX_ORIGINAL)
                val perfWorkerPatched = js.contains(HP_LOCK_ORIGINAL) && js.contains(HP_WAIT_LOCK_ORIGINAL) && js.contains(SPAWN_LOCK_ORIGINAL) && js.contains(HM_NO_LEAK_ORIGINAL) && js.contains(PY_NO_TWEEN_ORIGINAL) && js.contains(SP_SAFE_ORIGINAL) && js.contains(EV_DROID_ORIGINAL) && js.contains(RV_DROID_ORIGINAL) && js.contains(WV_CLAMP_ORIGINAL) && js.contains(WV_CLAMP_L_ORIGINAL)
                val renderPerfPatched = js.contains(WEBGL_AA_OFF_ORIGINAL) && js.contains(WEBGL_OPAQUE_ORIGINAL) && js.contains(SHADOW_RT_INIT_ORIGINAL) && js.contains(SHADOW_KN_MODE_ORIGINAL) && js.contains(SHADOW_GROUP_ORIGINAL) && js.contains(SHADOW_CG_NO_RESIZE_ORIGINAL) && js.contains(SHADOW_CLEAR_SKIP_ORIGINAL) && js.contains(SHADOW_CORPSE_SKIP_ORIGINAL) && js.contains(SHADOW_FV_SKIP_ORIGINAL) && js.contains(SHADOW_VV_DIRTY_ORIGINAL) && js.contains(SHADOW_YV_DIRTY_ORIGINAL) && js.contains(SHADOW_LOOP_BAKE_ORIGINAL) && js.contains(SHADOW_REVIVE_ORIGINAL) && js.contains(SHADOW_KILL_ORIGINAL) && js.contains(TREE_TWEEN_SKIP_ORIGINAL) && js.contains(BOP_TWEEN_SKIP_ORIGINAL) && js.contains(UNIT_DOTS_THROTTLE_ORIGINAL) && js.contains(FOW_FILL_SYNC_ORIGINAL) && js.contains(UNIT_DOTS_SG_ORIGINAL) && js.contains(RV_SMOKE_THROTTLE_ORIGINAL) && js.contains(SV_SMOKE_THROTTLE_ORIGINAL) && js.contains(C0_PARTICLE_CAP_ORIGINAL) && js.contains(L0_THROTTLE_ORIGINAL) && js.contains(TV_SOUND_THROTTLE_ORIGINAL) && js.contains(UB_ROCKET_CLAMP_ORIGINAL)
                val uiZoomFixPatched = js.contains(YG_KEEP_ZOOM_ORIGINAL) && js.contains(ID_PAUSE_MENU_ORIGINAL) && js.contains(WEBGL_RESIZE_SYNC_RES_ORIGINAL) && js.contains(GRAY_CORPSE_1_ORIGINAL) && js.contains(GRAY_CORPSE_2_ORIGINAL) && js.contains(GRAY_LOCKED_ORIGINAL) && js.contains(REVIVE_UNTINT_ORIGINAL) && js.contains(UNLOCK_UNTINT_ORIGINAL) && js.contains(H0_PY_OBS_ORIGINAL) && js.contains(PY_SAFE_ORIGINAL)
                val pingFixPatched = js.contains(JX_SAFE_ORIGINAL) && js.contains(DW_INIT_PING_ORIGINAL) && js.contains(PING_SELF_GUARD_ORIGINAL)
                val lobbyUiFixPatched = js.contains(UX_INIT_SELECTS_ORIGINAL) && js.contains(MW_SORT_ROWS_ORIGINAL) && js.contains(PLAY_UPDATE_SEP_ORIGINAL) && pingFixPatched
                val aiOverhaulPatched = js.contains(AI_FAIR_RESOURCES_ORIGINAL) && js.contains(AI_POP_HONEST_ORIGINAL) && js.contains(AI_DRONE_BATCH_FIX_ORIGINAL) && js.contains(AI_SURRENDER_HOOK_ORIGINAL) && js.contains(AI_ATTACK_FOW_ORIGINAL) && js.contains(AI_SCOUT_READY_ORIGINAL) && js.contains(AI_DYN_ECO_ORIGINAL)
                js = js.replace(HN_ORIGINAL, HN_PATCHED)
                js = js.replace(EDITOR_ORIGINAL, EDITOR_PATCHED)
                js = js.replace(FULLSCREEN_BTN_ORIGINAL, FULLSCREEN_BTN_PATCHED)
                js = js.replace(MINIMAP_POS_ORIGINAL, MINIMAP_POS_PATCHED)
                js = js.replace(CG_SCALE_ORIGINAL, CG_SCALE_PATCHED)
                js = js.replace(VC_ORIGINAL, VC_PATCHED)
                js = js.replace(BC_ORIGINAL, BC_PATCHED)
                js = js.replace(ZX_ORIGINAL, ZX_PATCHED)
                js = js.replace(SB_ORIGINAL, SB_PATCHED)
                js = js.replace(OB_ORIGINAL, OB_PATCHED)
                js = js.replace(MT_ORIGINAL, MT_PATCHED)
                js = js.replace(PC_ORIGINAL, PC_PATCHED)
                js = js.replace(PC0_ORIGINAL, PC0_PATCHED)
                js = js.replace(SPRITE_KEY_ORIGINAL, SPRITE_KEY_PATCHED)
                js = js.replace(MINIMAP_HEX_ORIGINAL, MINIMAP_HEX_PATCHED)
                js = js.replace(REMOVE_HANDLER_ORIGINAL, REMOVE_HANDLER_PATCHED)
                js = js.replace(CLEANUP_TR_ORIGINAL, CLEANUP_TR_PATCHED)
                js = js.replace(UX_OBS_ORIGINAL, UX_OBS_PATCHED)
                js = js.replace(MW_FN_ORIGINAL, MW_FN_PATCHED)
                js = js.replace(MW_LOOP_ORIGINAL, MW_LOOP_PATCHED)
                js = js.replace(DG_PAINT_ORIGINAL, DG_PAINT_PATCHED)
                js = js.replace(NW_TEX_ORIGINAL, NW_TEX_PATCHED)
                js = js.replace(XE_FN_ORIGINAL, XE_FN_PATCHED)
                js = js.replace(PHASER_DOC_TM_ORIGINAL, PHASER_DOC_TM_PATCHED)
                js = js.replace(PHASER_TOUCH_PD_ORIGINAL, PHASER_TOUCH_PD_PATCHED)
                js = js.replace(AI_LOOP_ORIGINAL, AI_LOOP_PATCHED)
                js = js.replace(GUN_ROT_ORIGINAL, GUN_ROT_PATCHED)
                js = js.replace(END_GAME_ON_ORIGINAL, END_GAME_ON_PATCHED)
                js = js.replace(DW_FN_ORIGINAL, DW_FN_PATCHED)
                js = js.replace(JX_SAFE_ORIGINAL, JX_SAFE_PATCHED)
                js = js.replace(DW_INIT_PING_ORIGINAL, DW_INIT_PING_PATCHED)
                js = js.replace(OBS_AI_BASE_ORIGINAL, OBS_AI_BASE_PATCHED)
                js = js.replace(W_I18N_ORIGINAL, W_I18N_PATCHED)
                js = js.replace(TUT_BOX_ORIGINAL, TUT_BOX_PATCHED)
                js = js.replace(TUT_DONE_ORIGINAL, TUT_DONE_PATCHED)
                js = js.replace(TUT_SKIP_ORIGINAL, TUT_SKIP_PATCHED)
                js = js.replace(SAFE_DIALOG_DESTROY_ORIGINAL, SAFE_DIALOG_DESTROY_PATCHED)
                js = js.replace(START_POS_SETTINGS_ORIGINAL, START_POS_SETTINGS_PATCHED)
                js = js.replace(LOBBY_HEX_1_ORIGINAL, LOBBY_HEX_1_PATCHED)
                js = js.replace(LOBBY_HEX_2_ORIGINAL, LOBBY_HEX_2_PATCHED)
                js = js.replace(CHAT_HEX_ORIGINAL, CHAT_HEX_PATCHED)
                js = js.replace(STATS_HEX_1_ORIGINAL, STATS_HEX_1_PATCHED)
                js = js.replace(STATS_HEX_2_ORIGINAL, STATS_HEX_2_PATCHED)
                js = js.replace(TABLE_HEX_ORIGINAL, TABLE_HEX_PATCHED)
                js = js.replace(UX_NO_AUTOKICK_ORIGINAL, UX_NO_AUTOKICK_PATCHED)
                js = js.replace(XX_GUARD_ORIGINAL, XX_GUARD_PATCHED)
                js = js.replace(XX_ALLOW_SPECTATE_ORIGINAL, XX_ALLOW_SPECTATE_PATCHED)
                js = js.replace(NX_DIFF_SELECT_ORIGINAL, NX_DIFF_SELECT_PATCHED)
                js = js.replace(FX_TEAM_SELECT_ORIGINAL, FX_TEAM_SELECT_PATCHED)
                js = js.replace(ANIM_GUARD_1_ORIGINAL, ANIM_GUARD_1_PATCHED)
                js = js.replace(ANIM_GUARD_2_ORIGINAL, ANIM_GUARD_2_PATCHED)
                js = js.replace(ANIM_GUARD_3_ORIGINAL, ANIM_GUARD_3_PATCHED)
                js = js.replace(ANIM_GUARD_4_ORIGINAL, ANIM_GUARD_4_PATCHED)
                js = js.replace(G1_ORIGINAL, G1_PATCHED)
                js = js.replace(GAME_ROOMS_LIVE_SYNC_ORIGINAL, GAME_ROOMS_LIVE_SYNC_PATCHED)
                js = js.replace(IW_PING_GUARD_ORIGINAL, IW_PING_GUARD_PATCHED)
                js = js.replace(PING_SELF_GUARD_ORIGINAL, PING_SELF_GUARD_PATCHED)
                js = js.replace(WX_RELOAD_ORIGINAL, WX_RELOAD_PATCHED)
                js = js.replace(QW_RELOAD_ORIGINAL, QW_RELOAD_PATCHED)
                js = js.replace(SAFE_SPAWN_ORIGINAL, SAFE_SPAWN_PATCHED)
                js = js.replace(SAFE_MOVE_ORIGINAL, SAFE_MOVE_PATCHED)
                js = js.replace(SAFE_GAME_STATE_ORIGINAL, SAFE_GAME_STATE_PATCHED)
                js = js.replace(SAFE_FIN_BLDG_ORIGINAL, SAFE_FIN_BLDG_PATCHED)
                js = js.replace(SAFE_LVL_UP_ORIGINAL, SAFE_LVL_UP_PATCHED)
                js = js.replace(SAFE_HW_ORIGINAL, SAFE_HW_PATCHED)
                js = js.replace(SAFE_PW_ORIGINAL, SAFE_PW_PATCHED)
                js = js.replace(SAFE_UW_ORIGINAL, SAFE_UW_PATCHED)
                js = js.replace(SAFE_JW_ORIGINAL, SAFE_JW_PATCHED)
                js = js.replace(SAFE_ITERATE_BLDG_ORIGINAL, SAFE_ITERATE_BLDG_PATCHED)
                js = js.replace(SAFE_XW_LASER_ORIGINAL, SAFE_XW_LASER_PATCHED)
                js = js.replace(SAFE_YW_GUN_ORIGINAL, SAFE_YW_GUN_PATCHED)
                js = js.replace(SAFE_YW_MISSING_ORIGINAL, SAFE_YW_MISSING_PATCHED)
                js = js.replace(SAFE_YW_ALIVE_ORIGINAL, SAFE_YW_ALIVE_PATCHED)
                js = js.replace(SAFE_YW_POS_ORIGINAL, SAFE_YW_POS_PATCHED)
                js = js.replace(SAFE_VW_ORIGINAL, SAFE_VW_PATCHED)
                js = js.replace(SAFE_GW_POS_ORIGINAL, SAFE_GW_POS_PATCHED)
                js = js.replace(SAFE_LW_DELTA_ORIGINAL, SAFE_LW_DELTA_PATCHED)
                js = js.replace(SAFE_YW_TRY_ORIGINAL, SAFE_YW_TRY_PATCHED)
                js = js.replace(SAFE_YW_END_ORIGINAL, SAFE_YW_END_PATCHED)
                js = js.replace(SAFE_CW_PAUSE_ORIGINAL, SAFE_CW_PAUSE_PATCHED)
                js = js.replace(SAFE_WW_OBS_ORIGINAL, SAFE_WW_OBS_PATCHED)
                js = js.replace(SAFE_LOOP_PK_ORIGINAL, SAFE_LOOP_PK_PATCHED)
                js = js.replace(SAFE_ECO_ON_ORIGINAL, SAFE_ECO_ON_PATCHED)
                js = js.replace(SAFE_VB_ORIGINAL, SAFE_VB_PATCHED)
                js = js.replace(SAFE_STATS_TICK_ORIGINAL, SAFE_STATS_TICK_PATCHED)
                js = js.replace(SAFE_END_TBL_HEAD_ORIGINAL, SAFE_END_TBL_HEAD_PATCHED)
                js = js.replace(SAFE_END_TBL_ROW_ORIGINAL, SAFE_END_TBL_ROW_PATCHED)
                js = js.replace(SAFE_CHART_SELF_ORIGINAL, SAFE_CHART_SELF_PATCHED)
                js = js.replace(SAFE_CHART_ROW_ORIGINAL, SAFE_CHART_ROW_PATCHED)
                js = js.replace(SAFE_ZW_ORIGINAL, SAFE_ZW_PATCHED)
                js = js.replace(SAFE_PX_ORDER_ORIGINAL, SAFE_PX_ORDER_PATCHED)
                js = js.replace(SAFE_MV_ORIGINAL, SAFE_MV_PATCHED)
                js = js.replace(SAFE_E0_ORIGINAL, SAFE_E0_PATCHED)
                js = js.replace(SAFE_D_ORIGINAL, SAFE_D_PATCHED)
                js = js.replace(SAFE_H0_ORIGINAL, SAFE_H0_PATCHED)
                js = js.replace(SAFE_N1_ORIGINAL, SAFE_N1_PATCHED)
                js = js.replace(SAFE_JM_ORIGINAL, SAFE_JM_PATCHED)
                js = js.replace(SAFE_P_ORIGINAL, SAFE_P_PATCHED)
                js = js.replace(SAFE_DEATH_ON_ORIGINAL, SAFE_DEATH_ON_PATCHED)
                js = js.replace(SAFE_YW_UNITNAME_ORIGINAL, SAFE_YW_UNITNAME_PATCHED)
                js = js.replace(SAFE_SERVER_INFO_ORIGINAL, SAFE_SERVER_INFO_PATCHED)
                js = js.replace(SAFE_TOTAL_PLAYERS_ORIGINAL, SAFE_TOTAL_PLAYERS_PATCHED)
                js = js.replace(MAP_STATIC_TAG_ORIGINAL, MAP_STATIC_TAG_PATCHED)
                js = js.replace(HF_SAFE_ORIGINAL, HF_SAFE_PATCHED)
                js = js.replace(LP_SAFE_ORIGINAL, LP_SAFE_PATCHED)
                js = js.replace(HP_SAFE_ORIGINAL, HP_SAFE_PATCHED)
                js = js.replace(YF_CLEAN_ORIGINAL, YF_CLEAN_PATCHED)
                js = js.replace(YF_GHOST_ORIGINAL, YF_GHOST_PATCHED)
                js = js.replace(VF_RETRY_ORIGINAL, VF_RETRY_PATCHED)
                js = js.replace(VF_FINAL_NODE_ORIGINAL, VF_FINAL_NODE_PATCHED)
                js = js.replace(TP_RELEASE_ORIGINAL, TP_RELEASE_PATCHED)
                js = js.replace(ND_FIX_ORIGINAL, ND_FIX_PATCHED)
                js = js.replace(DOLLAR0_FIX_ORIGINAL, DOLLAR0_FIX_PATCHED)
                js = js.replace(HP_LOCK_ORIGINAL, HP_LOCK_PATCHED)
                js = js.replace(HP_WAIT_LOCK_ORIGINAL, HP_WAIT_LOCK_PATCHED)
                js = js.replace(SPAWN_LOCK_ORIGINAL, SPAWN_LOCK_PATCHED)
                js = js.replace(HM_NO_LEAK_ORIGINAL, HM_NO_LEAK_PATCHED)
                js = js.replace(PY_NO_TWEEN_ORIGINAL, PY_NO_TWEEN_PATCHED)
                js = js.replace(SP_SAFE_ORIGINAL, SP_SAFE_PATCHED)
                js = js.replace(EV_DROID_ORIGINAL, EV_DROID_PATCHED)
                js = js.replace(RV_DROID_ORIGINAL, RV_DROID_PATCHED)
                js = js.replace(WV_CLAMP_ORIGINAL, WV_CLAMP_PATCHED)
                js = js.replace(WV_CLAMP_L_ORIGINAL, WV_CLAMP_L_PATCHED)
                js = js.replace(WEBGL_AA_OFF_ORIGINAL, WEBGL_AA_OFF_PATCHED)
                js = js.replace(WEBGL_OPAQUE_ORIGINAL, WEBGL_OPAQUE_PATCHED)
                js = js.replace(SHADOW_RT_INIT_ORIGINAL, SHADOW_RT_INIT_PATCHED)
                js = js.replace(SHADOW_KN_MODE_ORIGINAL, SHADOW_KN_MODE_PATCHED)
                js = js.replace(SHADOW_GROUP_ORIGINAL, SHADOW_GROUP_PATCHED)
                js = js.replace(SHADOW_CG_NO_RESIZE_ORIGINAL, SHADOW_CG_NO_RESIZE_PATCHED)
                js = js.replace(SHADOW_CLEAR_SKIP_ORIGINAL, SHADOW_CLEAR_SKIP_PATCHED)
                js = js.replace(SHADOW_CORPSE_SKIP_ORIGINAL, SHADOW_CORPSE_SKIP_PATCHED)
                js = js.replace(SHADOW_FV_SKIP_ORIGINAL, SHADOW_FV_SKIP_PATCHED)
                js = js.replace(SHADOW_VV_DIRTY_ORIGINAL, SHADOW_VV_DIRTY_PATCHED)
                js = js.replace(SHADOW_YV_DIRTY_ORIGINAL, SHADOW_YV_DIRTY_PATCHED)
                js = js.replace(SHADOW_LOOP_BAKE_ORIGINAL, SHADOW_LOOP_BAKE_PATCHED)
                js = js.replace(SHADOW_REVIVE_ORIGINAL, SHADOW_REVIVE_PATCHED)
                js = js.replace(SHADOW_KILL_ORIGINAL, SHADOW_KILL_PATCHED)
                js = js.replace(TREE_TWEEN_SKIP_ORIGINAL, TREE_TWEEN_SKIP_PATCHED)
                js = js.replace(BOP_TWEEN_SKIP_ORIGINAL, BOP_TWEEN_SKIP_PATCHED)
                js = js.replace(UNIT_DOTS_THROTTLE_ORIGINAL, UNIT_DOTS_THROTTLE_PATCHED)
                js = js.replace(FOW_FILL_SYNC_ORIGINAL, FOW_FILL_SYNC_PATCHED)
                js = js.replace(UNIT_DOTS_SG_ORIGINAL, UNIT_DOTS_SG_PATCHED)
                js = js.replace(RV_SMOKE_THROTTLE_ORIGINAL, RV_SMOKE_THROTTLE_PATCHED)
                js = js.replace(SV_SMOKE_THROTTLE_ORIGINAL, SV_SMOKE_THROTTLE_PATCHED)
                js = js.replace(C0_PARTICLE_CAP_ORIGINAL, C0_PARTICLE_CAP_PATCHED)
                js = js.replace(L0_THROTTLE_ORIGINAL, L0_THROTTLE_PATCHED)
                js = js.replace(TV_SOUND_THROTTLE_ORIGINAL, TV_SOUND_THROTTLE_PATCHED)
                js = js.replace(UB_ROCKET_CLAMP_ORIGINAL, UB_ROCKET_CLAMP_PATCHED)
                js = js.replace(YG_KEEP_ZOOM_ORIGINAL, YG_KEEP_ZOOM_PATCHED)
                js = js.replace(WEBGL_RESIZE_SYNC_RES_ORIGINAL, WEBGL_RESIZE_SYNC_RES_PATCHED)
                js = js.replace(GRAY_CORPSE_1_ORIGINAL, GRAY_CORPSE_1_PATCHED)
                js = js.replace(GRAY_CORPSE_2_ORIGINAL, GRAY_CORPSE_2_PATCHED)
                js = js.replace(GRAY_LOCKED_ORIGINAL, GRAY_LOCKED_PATCHED)
                js = js.replace(REVIVE_UNTINT_ORIGINAL, REVIVE_UNTINT_PATCHED)
                js = js.replace(UNLOCK_UNTINT_ORIGINAL, UNLOCK_UNTINT_PATCHED)
                js = js.replace(H0_PY_OBS_ORIGINAL, H0_PY_OBS_PATCHED)
                js = js.replace(PY_SAFE_ORIGINAL, PY_SAFE_PATCHED)
                js = js.replace(ID_PAUSE_MENU_ORIGINAL, ID_PAUSE_MENU_PATCHED)
                js = js.replace(UX_INIT_SELECTS_ORIGINAL, UX_INIT_SELECTS_PATCHED)
                js = js.replace(MW_SORT_ROWS_ORIGINAL, MW_SORT_ROWS_PATCHED)
                js = js.replace(PLAY_UPDATE_SEP_ORIGINAL, PLAY_UPDATE_SEP_PATCHED)
                js = js.replace(AI_FAIR_RESOURCES_ORIGINAL, AI_FAIR_RESOURCES_PATCHED)
                js = js.replace(AI_POP_HONEST_ORIGINAL, AI_POP_HONEST_PATCHED)
                js = js.replace(AI_DRONE_BATCH_FIX_ORIGINAL, AI_DRONE_BATCH_FIX_PATCHED)
                js = js.replace(AI_SURRENDER_HOOK_ORIGINAL, AI_SURRENDER_HOOK_PATCHED)
                js = js.replace(AI_ATTACK_FOW_ORIGINAL, AI_ATTACK_FOW_PATCHED)
                js = js.replace(AI_SCOUT_READY_ORIGINAL, AI_SCOUT_READY_PATCHED)
                js = js.replace(AI_DYN_ECO_ORIGINAL, AI_DYN_ECO_PATCHED)

                val closingIdx = js.lastIndexOf("})();")
                if (closingIdx != -1) {
                    js = js.substring(0, closingIdx) + "\n" + apiJs + "\n})();\n"
                    onLog?.invoke("INFO", "Patched st16.js (hn=$hnPatched, ed=$edPatched, mm=$mmPatched, fs=$fsPatched, zx=$zxPatched, sb=$sbPatched, ob=$obPatched, mt=$mtPatched, pc=$pcPatched, pc0=$pc0Patched, sk=$skPatched, mh=$mhPatched, rm=$rmPatched, cl=$clPatched, uo=$uoPatched, mw=$mwPatched, dg=$dgPatched, nw=$nwPatched, xe=$xePatched, tp=$touchPatched, ai=$aiPatched, gr=$gunPatched, eg=$egPatched, dw=$dwPatched, obs=$obsAiPatched, i18n=$wI18nPatched, tut=$tutBoxPatched/$tutDonePatched/$tutSkipPatched, dlg=$dlgPatched, sj=$safeJoinPatched, jg=$joinGuardPatched, ux=$uxExtrasPatched, ag=$animGuardPatched, g1=$g1Patched, ss=$specSyncPatched, rl=$reloadPatched, ns=$netSafePatched, sa=$syncArchPatched, st=$safeStatsPatched, zw=$safeZwPatched, un=$safeUnitNamePatched, lp=$lobbyP2pPatched, pf=$pathFixPatched, gm=$ghostMenuPatched, pw=$perfWorkerPatched, rp=$renderPerfPatched, uz=$uiZoomFixPatched, lf=$lobbyUiFixPatched, aio=$aiOverhaulPatched)")
                } else {
                    onLog?.invoke("WARN", "st16.js closing IIFE not found; appending STEngine at EOF")
                    js = js + "\n" + apiJs
                }

                js.toByteArray(Charsets.UTF_8).also { cachedPatchedSt16 = it }
            } catch (e: IOException) {
                onLog?.invoke("ERR", "Failed to patch st16.js: ${e.message}")
                return emptyResponse(500, "Failed to load engine")
            }
        }

        return WebResourceResponse(
            "application/javascript",
            "UTF-8",
            200,
            "OK",
            mapOf(
                "Access-Control-Allow-Origin" to "https://$VIRTUAL_HOST",
                "Cache-Control" to "no-store"
            ),
            ByteArrayInputStream(bytes)
        )
    }

    private fun resolveAssetPath(decodedPath: String, uri: Uri): String? {
        return when {
            decodedPath.isEmpty() || decodedPath == "play" -> {
                val page = uri.getQueryParameter("page")
                if (page.isNullOrEmpty() || page == "0") {
                    "play"
                } else {
                    val sanitized = page.filter { it.isDigit() }
                    if (sanitized.isEmpty()) "play" else "play_page_$sanitized.html"
                }
            }
            missingAllShiftedRegex.matches(decodedPath) -> {
                if (BuildConfig.ASSET_DOWNLOADER_MODE) {
                    decodedPath
                } else {
                    val n = missingAllShiftedRegex.matchEntire(decodedPath)?.groupValues?.get(1)?.toIntOrNull() ?: 1
                    if (n in 2..4) {
                        decodedPath
                    } else {
                        val ci = ((n.coerceAtLeast(1) - 1) % 4) + 1
                        if (ci == 1) {
                            "game_vx/assets/game_objects/all.png"
                        } else {
                            "game_vx/assets/game_objects/all_shifted/all-$ci.png"
                        }
                    }
                }
            }
            else -> decodedPath
        }
    }

    private fun guessMimeType(assetPath: String): String {
        if (assetPath == "play" || assetPath.endsWith(".html")) return "text/html"
        if (assetPath == "views/ajax") return "application/json"
        val dot = assetPath.lastIndexOf('.')
        if (dot == -1 || dot == assetPath.length - 1) return "application/octet-stream"
        val ext = assetPath.substring(dot + 1).lowercase(Locale.US)
        return mimeTypes[ext] ?: "application/octet-stream"
    }

    private fun isTextMime(mime: String): Boolean {
        return mime.startsWith("text/") ||
            mime == "application/javascript" ||
            mime == "application/json" ||
            mime == "image/svg+xml"
    }

    private fun emptyResponse(code: Int, reason: String): WebResourceResponse {
        return WebResourceResponse(
            "text/plain",
            "UTF-8",
            code,
            reason,
            emptyMap(),
            ByteArrayInputStream(ByteArray(0))
        )
    }
}
