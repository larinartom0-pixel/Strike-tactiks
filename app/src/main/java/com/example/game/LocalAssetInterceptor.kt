package com.example.game

import android.content.Context
import android.net.Uri
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import java.io.ByteArrayInputStream
import java.io.IOException
import java.util.Locale

object LocalAssetInterceptor {
    const val VIRTUAL_HOST = "striketactics.local"
    const val ENTRY_URL = "https://$VIRTUAL_HOST/play"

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
        """function _g(){if(rr==undefined){return}var ms=(typeof window.__ST_getMinimapScale==="function")?window.__ST_getMinimapScale():1;var s=n*ms;rr.scale.setTo(s);if(rr.fixedToCamera){rr.cameraOffset.setTo(0,z.camera.height-340*s)}else{rr.x=0;rr.y=z.camera.height-340*s}rr.forEach(function(e){if(miniMapUI.height==undefined||e.doNotPosition){return}e.y=e.needsOffset?124:0})}"""
    private const val CG_SCALE_ORIGINAL =
        """if(or&&rr!=undefined){rr.scale.setTo(n)}"""
    private const val CG_SCALE_PATCHED =
        """if(or&&rr!=undefined){_g()}"""
    private const val VC_ORIGINAL =
        """function vc(){if(!or){return false}if(z.input.activePointer.x<200*n+miniMap.x&&z.input.activePointer.y>miniMap.y*n){return true}else{return false}}"""
    private const val VC_PATCHED =
        """function vc(){if(!or||typeof rr==="undefined"||!rr||typeof miniMap==="undefined"||!miniMap){return false}var ms=(typeof window.__ST_getMinimapScale==="function")?window.__ST_getMinimapScale():1;var s=n*ms;var ox=rr.fixedToCamera?rr.cameraOffset.x:rr.x;var oy=rr.fixedToCamera?rr.cameraOffset.y:rr.y;var mx=ox+miniMap.x*s;var my=oy+miniMap.y*s;var rw=(typeof renderWH==="number"?renderWH:180)*s;return z.input.activePointer.x>=mx-12*s&&z.input.activePointer.x<=mx+rw+12*s&&z.input.activePointer.y>=my-12*s&&z.input.activePointer.y<=my+rw+12*s}"""
    private const val BC_ORIGINAL =
        """var e=z.input.activePointer.x-miniMap.x*n;var t=z.input.activePointer.y-miniMap.y*n;ar=true;var e=Math.abs(e)/(resolution*n);var t=Math.abs(t)/(resolution*n);"""
    private const val BC_PATCHED =
        """var ms=(typeof window.__ST_getMinimapScale==="function")?window.__ST_getMinimapScale():1;var s=n*ms;var ox=rr.fixedToCamera?rr.cameraOffset.x:rr.x;var oy=rr.fixedToCamera?rr.cameraOffset.y:rr.y;var e=z.input.activePointer.x-(ox+miniMap.x*s);var t=z.input.activePointer.y-(oy+miniMap.y*s);ar=true;var e=Math.abs(e)/(resolution*s);var t=Math.abs(t)/(resolution*s);"""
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
        """function mt(){Tr=Ln;if(O){var mc=1;for(var pk in F.players){var po=F.players[pk];if(po&&typeof po==="object"){var pi=parseInt(po.player,10)||1;var ci=((Math.max(1,pi)-1)%4)+1;if(ci>mc){mc=ci}}}Tr=mc}if(mode=="editor"){Tr=4}"""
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
    private val missingAllShiftedRegex = Regex("""^game_vx/assets/game_objects/all_shifted/all-(\d+)\.png$""")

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
            onLog?.invoke("WARN", "404 asset: /$decodedPath")
            emptyResponse(404, "Not Found")
        }
    }

    private fun servePatchedPlay(
        context: Context,
        onLog: ((String, String) -> Unit)?
    ): WebResourceResponse {
        return try {
            var html = context.assets.open("play").bufferedReader(Charsets.UTF_8).use { it.readText() }
            val headInject = """
                <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover" />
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

                val closingIdx = js.lastIndexOf("})();")
                if (closingIdx != -1) {
                    js = js.substring(0, closingIdx) + "\n" + apiJs + "\n})();\n"
                    onLog?.invoke("INFO", "Patched st16.js (hn=$hnPatched, ed=$edPatched, mm=$mmPatched, fs=$fsPatched, zx=$zxPatched, sb=$sbPatched, ob=$obPatched, mt=$mtPatched, pc=$pcPatched, pc0=$pc0Patched, sk=$skPatched, mh=$mhPatched, rm=$rmPatched, cl=$clPatched, uo=$uoPatched, mw=$mwPatched, dg=$dgPatched)")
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
