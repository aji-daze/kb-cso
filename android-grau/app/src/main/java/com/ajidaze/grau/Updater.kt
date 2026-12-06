package com.ajidaze.grau

import android.app.Activity
import android.app.AlertDialog
import android.content.Intent
import android.net.Uri
import java.net.HttpURLConnection
import java.net.URL

/** 起動時に grau-version.txt を見て、新しい版があれば知らせる（android-memo と同じ仕組み） */
object Updater {
    const val VER = "https://aji-daze.github.io/kb-cso/apk/grau-version.txt"
    const val APK = "https://aji-daze.github.io/kb-cso/apk/grau.apk"

    fun check(a: Activity) {
        Thread {
            try {
                val c = URL("$VER?t=${System.currentTimeMillis()}").openConnection() as HttpURLConnection
                c.connectTimeout = 10000; c.readTimeout = 15000; c.useCaches = false
                val v = try {
                    if (c.responseCode != 200) return@Thread
                    c.inputStream.bufferedReader().readText().trim().toInt()
                } finally { c.disconnect() }
                if (v > BuildConfig.VERSION_CODE) a.runOnUiThread {
                    if (a.isFinishing) return@runOnUiThread
                    AlertDialog.Builder(a)
                        .setTitle("新しい版があります")
                        .setMessage("Grau の新しい版（$v）が公開されています。ダウンロードページを開きますか。")
                        .setPositiveButton("開く") { _, _ ->
                            try { a.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(APK))) } catch (_: Exception) {}
                        }
                        .setNegativeButton("あとで", null)
                        .show()
                }
            } catch (_: Exception) {}
        }.start()
    }
}
