package com.ajidaze.grau

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.webkit.JavascriptInterface
import android.webkit.WebView
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL

/** 画面（JavaScript）からの入口。window.GrauNative */
class GrauBridge(private val act: Activity, private val web: WebView, private val backend: LlmBackend) {
    companion object {
        const val REQ_MODEL = 2
        const val REQ_SAVE = 3
        const val REQ_CONTODO = 5
        const val REQ_SYNC = 6
    }

    private val prefs = act.getSharedPreferences("grau", Activity.MODE_PRIVATE)
    private val modelFile get() = File(File(act.filesDir, "models").apply { mkdirs() }, "model.task")
    @Volatile private var downloading = false
    @Volatile private var cancelDownload = false
    private var pendingSave: String? = null

    private fun js(code: String) = act.runOnUiThread { web.evaluateJavascript(code, null) }
    private fun q(s: String) = JSONObject.quote(s)

    private fun modelEvent(phase: String, progress: Double, msg: String) {
        val o = JSONObject().put("phase", phase).put("progress", progress).put("message", msg)
        js("window.grauOnModel&&window.grauOnModel($o)")
    }

    /** 起動時：モデルがあれば裏で読み込む */
    fun autoLoad() {
        if (modelFile.isFile && backend.state == "none") loadModel()
    }

    private fun loadModel() {
        modelEvent("loading", 0.0, "モデルを読み込み中")
        backend.load(modelFile.absolutePath) { ok ->
            modelEvent(if (ok) "ready" else "error", 1.0, if (ok) "準備できました" else backend.message)
        }
    }

    @JavascriptInterface
    fun llmStatus(): String {
        val has = modelFile.isFile
        val st = if (!has) "none" else backend.state.let { if (it == "none") "loading" else it }
        return JSONObject().put("state", st).put("path", if (has) modelFile.absolutePath else "")
            .put("sizeMB", if (has) modelFile.length() / 1048576 else 0)
            .put("message", backend.message).put("downloading", downloading).toString()
    }

    @JavascriptInterface
    fun appVersion(): String = BuildConfig.VERSION_CODE.toString()

    /** assets/grau/ 内のテキストを返す（file:// からの fetch が使えない場合の代替） */
    @JavascriptInterface
    fun readAsset(name: String): String = try {
        if (name.contains("..")) "" else act.assets.open("grau/$name").bufferedReader().readText()
    } catch (_: Exception) { "" }

    @JavascriptInterface
    fun openUrl(url: String) {
        if (!url.startsWith("https://") && !url.startsWith("http://")) return
        act.runOnUiThread { try { act.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url))) } catch (_: Exception) {} }
    }

    /** CORS の影響を受けない GET（ニュースRSS用）。結果は window.grauOnHttp(id, ok, body) で返す */
    @JavascriptInterface
    fun httpGet(id: String, url: String) {
        if (!url.startsWith("https://")) { js("window.grauOnHttp&&window.grauOnHttp(${q(id)},false,'')"); return }
        Thread {
            var ok = false; var body = ""
            try {
                val c = URL(url).openConnection() as HttpURLConnection
                c.connectTimeout = 10000; c.readTimeout = 10000
                c.setRequestProperty("User-Agent", "Mozilla/5.0 (Android) Grau")
                if (c.responseCode == 200) { body = c.inputStream.bufferedReader().use { it.readText() }; ok = true }
                c.disconnect()
            } catch (_: Exception) {}
            js("window.grauOnHttp&&window.grauOnHttp(${q(id)},$ok,${q(body)})")
        }.start()
    }

    /* ---- ConTodo 連携（Drive上の ConTodo-sync.json を読むだけ） ---- */
    @JavascriptInterface
    fun contodoPick() {
        act.runOnUiThread {
            val i = Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*")
                .putExtra(Intent.EXTRA_MIME_TYPES, arrayOf("application/json", "application/octet-stream", "text/plain"))
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION)
            try { act.startActivityForResult(i, REQ_CONTODO) } catch (_: Exception) {
                try {
                    i.type = "*/*"; i.removeExtra(Intent.EXTRA_MIME_TYPES)
                    act.startActivityForResult(i, REQ_CONTODO)
                } catch (_: Exception) { js("window.grauToast&&window.grauToast('ファイル選択を開けません')") }
            }
        }
    }

    fun onContodoPicked(uri: Uri?) {
        if (uri == null) return
        if (prefs.getString("contodoUri", null) != uri.toString()) contodoRelease()   // release the old file first; re-picking the same file must keep its grant
        try {
            act.contentResolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION)
        } catch (_: Exception) {
            try { act.contentResolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION) } catch (_: Exception) {}
        }
        var name = ""
        try {
            act.contentResolver.query(uri, arrayOf(android.provider.OpenableColumns.DISPLAY_NAME), null, null, null)
                ?.use { if (it.moveToFirst()) name = it.getString(0) ?: "" }
        } catch (_: Exception) {}
        if (name.isEmpty()) name = uri.lastPathSegment ?: "ConTodo-sync.json"
        prefs.edit().putString("contodoUri", uri.toString()).putString("contodoName", name).apply()
        js("window.__contodoPicked&&window.__contodoPicked(${q(name)})")
    }

    @JavascriptInterface
    fun contodoName(): String = prefs.getString("contodoName", "") ?: ""

    @JavascriptInterface
    fun contodoRead(id: String) {
        val s = prefs.getString("contodoUri", null)
        if (s == null) { js("window.__contodoDone&&window.__contodoDone(${q(id)},false,${q("ファイルが選ばれていません")})"); return }
        Thread {
            var ok = false; var out: String
            try {
                val ins = act.contentResolver.openInputStream(Uri.parse(s)) ?: throw java.io.FileNotFoundException()
                out = ins.use { it.bufferedReader().readText() }; ok = true
            } catch (e: SecurityException) { out = "読み取りの許可がありません。ファイルを選び直してください"
            } catch (e: java.io.FileNotFoundException) { out = "ファイルが見つかりません。選び直してください"
            } catch (e: Exception) { out = "読み込めませんでした: ${e.message}" }
            js("window.__contodoDone&&window.__contodoDone(${q(id)},$ok,${q(out)})")
        }.start()
    }

    private fun contodoRelease() {
        val s = prefs.getString("contodoUri", null) ?: return
        try { act.contentResolver.releasePersistableUriPermission(Uri.parse(s), Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION) } catch (_: Exception) {}
    }

    /** ConTodo の同期ファイルへ書き戻す（読み直したうえで、ウェブ側が作った全文を書く）。結果は window.__contodoWDone(id, ok, err) */
    @JavascriptInterface
    fun contodoWrite(id: String, text: String) {
        val s = prefs.getString("contodoUri", null)
        if (s == null) { js("window.__contodoWDone&&window.__contodoWDone(${q(id)},false,${q("ファイルが選ばれていません")})"); return }
        Thread {
            var ok = false; var out = ""
            try {
                val uri = Uri.parse(s)
                var os: java.io.OutputStream? = null
                try { os = act.contentResolver.openOutputStream(uri, "wt") } catch (e: SecurityException) { throw e } catch (_: Exception) {}
                if (os == null) os = act.contentResolver.openOutputStream(uri, "w")
                if (os == null) throw java.io.FileNotFoundException()
                os.use { it.write(text.toByteArray(Charsets.UTF_8)) }; ok = true
            } catch (e: SecurityException) { out = "書き込み許可がありません。ファイルを選び直してください"
            } catch (e: java.io.FileNotFoundException) { out = "ファイルが見つかりません。選び直してください"
            } catch (e: Exception) { out = "書き込めませんでした: ${e.message}" }
            js("window.__contodoWDone&&window.__contodoWDone(${q(id)},$ok,${q(out)})")
        }.start()
    }

    /** 執筆モードの夜の通知の設定（ウェブから）。JSON: {on,time,nightly[],weekly,logged,weekChars,weekDays} */
    @JavascriptInterface
    fun setWriting(json: String) = Notifier.setWriting(act, json)

    @JavascriptInterface
    fun contodoClear() { contodoRelease(); prefs.edit().remove("contodoUri").remove("contodoName").apply() }

    /* ---- 端末間の同期（Drive上の Grau-sync.json を読み書き） ---- */
    @JavascriptInterface
    fun syncPick(mode: String) {
        act.runOnUiThread {
            val flags = Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION
            val i = if (mode == "new")
                Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("application/json").putExtra(Intent.EXTRA_TITLE, "Grau-sync.json")
            else
                Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*")
                    .putExtra(Intent.EXTRA_MIME_TYPES, arrayOf("application/json", "application/octet-stream", "text/plain"))
            i.addFlags(flags)
            try { act.startActivityForResult(i, REQ_SYNC) } catch (_: Exception) {
                try {
                    if (mode != "new") { i.type = "*/*"; i.removeExtra(Intent.EXTRA_MIME_TYPES) }
                    act.startActivityForResult(i, REQ_SYNC)
                } catch (_: Exception) { js("window.grauToast&&window.grauToast('ファイル選択を開けません')") }
            }
        }
    }

    fun onSyncPicked(uri: Uri?) {
        if (uri == null) return
        try {
            act.contentResolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION)
        } catch (_: Exception) {
            try { act.contentResolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION) } catch (_: Exception) {}
        }
        var name = ""
        try {
            act.contentResolver.query(uri, arrayOf(android.provider.OpenableColumns.DISPLAY_NAME), null, null, null)
                ?.use { if (it.moveToFirst()) name = it.getString(0) ?: "" }
        } catch (_: Exception) {}
        if (name.isEmpty()) name = uri.lastPathSegment ?: "Grau-sync.json"
        if (prefs.getString("syncUri", null) != uri.toString()) syncRelease()   // 別のファイルに変えたときだけ、前の許可を手放す
        prefs.edit().putString("syncUri", uri.toString()).putString("syncName", name).apply()
        js("window.__grauSyncPicked&&window.__grauSyncPicked(${q(name)})")
    }

    @JavascriptInterface
    fun syncName(): String = prefs.getString("syncName", "") ?: ""

    private fun syncErr(e: Throwable): String = when (e) {
        is SecurityException -> "読み書きの許可がありません。ファイルを選び直してください"
        is java.io.FileNotFoundException -> "ファイルが見つかりません。選び直してください"
        else -> "失敗しました: ${e.message}"
    }

    @JavascriptInterface
    fun syncRead(id: String) {
        val s = prefs.getString("syncUri", null)
        if (s == null) { js("window.__grauSyncDone&&window.__grauSyncDone(${q(id)},false,${q("ファイルが選ばれていません")})"); return }
        Thread {
            var ok = false; var out: String
            try {
                val ins = act.contentResolver.openInputStream(Uri.parse(s)) ?: throw java.io.FileNotFoundException()
                out = ins.use { it.bufferedReader().readText() }; ok = true
            } catch (e: Throwable) { out = syncErr(e) }
            js("window.__grauSyncDone&&window.__grauSyncDone(${q(id)},$ok,${q(out)})")
        }.start()
    }

    @JavascriptInterface
    fun syncWrite(id: String, text: String) {
        val s = prefs.getString("syncUri", null)
        if (s == null) { js("window.__grauSyncDone&&window.__grauSyncDone(${q(id)},false,${q("ファイルが選ばれていません")})"); return }
        Thread {
            var ok = false; var out = ""
            try {
                val uri = Uri.parse(s)
                var os: java.io.OutputStream? = null
                try { os = act.contentResolver.openOutputStream(uri, "wt") } catch (_: Exception) {}
                if (os == null) os = act.contentResolver.openOutputStream(uri, "w")
                if (os == null) throw java.io.FileNotFoundException()
                os.use { it.write(text.toByteArray(Charsets.UTF_8)) }; ok = true
            } catch (e: Throwable) { out = syncErr(e) }
            js("window.__grauSyncDone&&window.__grauSyncDone(${q(id)},$ok,${q(out)})")
        }.start()
    }

    private fun syncRelease() {
        val s = prefs.getString("syncUri", null) ?: return
        try { act.contentResolver.releasePersistableUriPermission(Uri.parse(s), Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION) } catch (_: Exception) {}
    }

    @JavascriptInterface
    fun syncClear() { syncRelease(); prefs.edit().remove("syncUri").remove("syncName").apply() }

    /* ---- 通知 ---- */
    @JavascriptInterface
    fun setTalkQueue(json: String) = Notifier.setQueue(act, json)

    @JavascriptInterface
    fun notifyConfig(): String = Notifier.config(act)

    @JavascriptInterface
    fun setNotify(on: Boolean, t1: String, t2: String) {
        Notifier.save(act, on, t1, t2)
        if (on) askNotifyPermission()
    }

    @JavascriptInterface
    fun testNotification() {
        if (!Notifier.allowed(act)) { askNotifyPermission(); js("window.grauToast&&window.grauToast('通知が許可されていません')"); return }
        val ok = Notifier.show(act, false, "通知のテストです。")
        js("window.grauToast&&window.grauToast(${q(if (ok) "通知を出しました" else "通知を出せませんでした")})")
    }

    /** 通知から開かれたときの話しかけ（JSON）。取り出すと空になる */
    @JavascriptInterface
    fun takePendingOpen(): String = (act as? MainActivity)?.takePendingTalk() ?: ""

    private fun askNotifyPermission() {
        if (android.os.Build.VERSION.SDK_INT >= 33 && !Notifier.allowed(act))
            act.runOnUiThread { act.requestPermissions(arrayOf(android.Manifest.permission.POST_NOTIFICATIONS), 4) }
    }

    @JavascriptInterface
    fun importModel() {
        act.runOnUiThread {
            val i = Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*")
            try { act.startActivityForResult(i, REQ_MODEL) } catch (e: Exception) { modelEvent("error", 0.0, "ファイル選択を開けません") }
        }
    }

    fun onModelPicked(uri: Uri?) {
        if (uri == null) { modelEvent("cancel", 0.0, "取り消しました"); return }
        Thread {
            try {
                val total = act.contentResolver.query(uri, arrayOf(android.provider.OpenableColumns.SIZE), null, null, null)
                    ?.use { if (it.moveToFirst()) it.getLong(0) else 0L } ?: 0L
                val tmp = File(modelFile.parentFile, "model.part")
                act.contentResolver.openInputStream(uri)!!.use { ins ->
                    tmp.outputStream().use { out -> copy(ins, out, total, "importing") }
                }
                backend.close()
                modelFile.delete(); tmp.renameTo(modelFile)
                loadModel()
            } catch (e: Throwable) {
                modelEvent("error", 0.0, "取り込みに失敗: ${e.message}")
            }
        }.start()
    }

    private fun copy(ins: java.io.InputStream, out: java.io.OutputStream, total: Long, phase: String) {
        val buf = ByteArray(1 shl 16)
        var done = 0L; var last = 0L
        while (true) {
            if (cancelDownload) throw java.io.IOException("中止しました")
            val n = ins.read(buf); if (n < 0) break
            out.write(buf, 0, n); done += n
            val now = System.currentTimeMillis()
            if (now - last > 300) {
                last = now
                modelEvent(phase, if (total > 0) done.toDouble() / total else -1.0, "${done / 1048576} MB")
            }
        }
    }

    @JavascriptInterface
    fun downloadModel(url: String) {
        if (downloading) return
        downloading = true; cancelDownload = false
        Thread {
            try {
                val c = URL(url).openConnection() as HttpURLConnection
                c.connectTimeout = 15000; c.readTimeout = 30000
                if (c.responseCode != 200) throw java.io.IOException("HTTP ${c.responseCode}")
                val tmp = File(modelFile.parentFile, "model.part")
                c.inputStream.use { ins -> tmp.outputStream().use { out -> copy(ins, out, c.contentLengthLong, "downloading") } }
                c.disconnect()
                backend.close()
                modelFile.delete(); tmp.renameTo(modelFile)
                downloading = false
                loadModel()
            } catch (e: Throwable) {
                modelEvent("error", 0.0, "ダウンロードに失敗: ${e.message}")
            } finally { downloading = false }
        }.start()
    }

    @JavascriptInterface
    fun cancelDownload() { cancelDownload = true }

    @JavascriptInterface
    fun deleteModel() { backend.close(); modelFile.delete(); modelEvent("none", 0.0, "削除しました") }

    @JavascriptInterface
    fun generate(requestId: String, prompt: String, maxTokens: Int, temperature: Double) {
        backend.generate(requestId, prompt, maxTokens, temperature.toFloat(),
            { chunk, done -> js("window.grauOnToken&&window.grauOnToken(${q(requestId)},${q(chunk)},$done)") },
            { err -> js("window.grauOnError&&window.grauOnError(${q(requestId)},${q(err)})") })
    }

    @JavascriptInterface
    fun cancel(requestId: String) = backend.cancel(requestId)

    /** JSON の書き出し（Blob ダウンロードは WebView で使えないので保存先選択で代替） */
    @JavascriptInterface
    fun saveText(name: String, text: String) {
        pendingSave = text
        act.runOnUiThread {
            val i = Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                .setType("application/json").putExtra(Intent.EXTRA_TITLE, name)
            try { act.startActivityForResult(i, REQ_SAVE) } catch (_: Exception) {}
        }
    }

    fun onSavePicked(uri: Uri?) {
        val t = pendingSave; pendingSave = null
        if (uri == null || t == null) return
        try {
            act.contentResolver.openOutputStream(uri)!!.use { it.write(t.toByteArray()) }
            js("window.grauToast&&window.grauToast('書き出しました')")
        } catch (e: Exception) { js("window.grauToast&&window.grauToast('書き出しに失敗しました')") }
    }
}
