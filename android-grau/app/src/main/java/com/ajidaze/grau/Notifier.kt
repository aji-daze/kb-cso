package com.ajidaze.grau

import android.Manifest
import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.BitmapFactory
import android.os.Build
import android.app.Notification
import org.json.JSONArray
import org.json.JSONObject
import java.util.Calendar

/** 1日2回の通知。時刻は設定（既定 12:15 / 20:40）。AlarmManager の inexact window（±10分）で鳴らす。 */
object Notifier {
    const val CHANNEL = "grau"
    const val ACTION_ALARM = "com.ajidaze.grau.ALARM"
    const val EXTRA_TALK = "talk"
    private const val WINDOW_MS = 20L * 60 * 1000          // 目標時刻の前後10分
    private val WEEK = arrayOf("日曜日", "月曜日", "火曜日", "水曜日", "木曜日", "金曜日", "土曜日")

    private fun prefs(c: Context) = c.getSharedPreferences("grau", Context.MODE_PRIVATE)

    fun enabled(c: Context) = prefs(c).getBoolean("notifEnabled", true)
    fun time(c: Context, i: Int): String = prefs(c).getString(if (i == 0) "notifT1" else "notifT2", if (i == 0) "12:15" else "20:40")!!
    fun allowed(c: Context): Boolean =
        Build.VERSION.SDK_INT < 33 || c.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED

    fun config(c: Context): String = JSONObject().put("enabled", enabled(c)).put("t1", time(c, 0)).put("t2", time(c, 1)).put("allowed", allowed(c)).toString()

    fun save(c: Context, on: Boolean, t1: String, t2: String) {
        prefs(c).edit().putBoolean("notifEnabled", on).putString("notifT1", fixTime(t1, "12:15")).putString("notifT2", fixTime(t2, "20:40")).apply()
        schedule(c)
    }

    private fun fixTime(t: String, d: String): String {
        val m = Regex("^(\\d{1,2}):(\\d{2})$").find(t.trim()) ?: return d
        val h = m.groupValues[1].toInt(); val mi = m.groupValues[2].toInt()
        return if (h in 0..23 && mi in 0..59) "%02d:%02d".format(h, mi) else d
    }

    fun ensureChannel(c: Context) {
        if (Build.VERSION.SDK_INT < 26) return
        val nm = c.getSystemService(NotificationManager::class.java)
        if (nm.getNotificationChannel(CHANNEL) == null)
            nm.createNotificationChannel(NotificationChannel(CHANNEL, "グラウ", NotificationManager.IMPORTANCE_DEFAULT).apply { description = "グラウからの声かけ" })
    }

    private fun alarmIntent(c: Context, i: Int): PendingIntent =
        PendingIntent.getBroadcast(c, 100 + i, Intent(c, NotifyReceiver::class.java).setAction(ACTION_ALARM).putExtra("slot", i),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)

    /** 次に来る目標時刻（ミリ秒） */
    private fun nextTrigger(hhmm: String): Long {
        val (h, m) = hhmm.split(":").map { it.toInt() }
        val cal = Calendar.getInstance().apply { set(Calendar.HOUR_OF_DAY, h); set(Calendar.MINUTE, m); set(Calendar.SECOND, 0); set(Calendar.MILLISECOND, 0) }
        if (cal.timeInMillis <= System.currentTimeMillis() + 60_000) cal.add(Calendar.DAY_OF_YEAR, 1)
        return cal.timeInMillis
    }

    fun schedule(c: Context) {
        val am = c.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        for (i in 0..1) am.cancel(alarmIntent(c, i))
        if (!enabled(c)) return
        ensureChannel(c)
        for (i in 0..1) {
            val t = nextTrigger(time(c, i))
            val start = maxOf(t - WINDOW_MS / 2, System.currentTimeMillis() + 30_000)
            am.setWindow(AlarmManager.RTC, start, WINDOW_MS, alarmIntent(c, i))
        }
    }

    /* ---- キュー（ウェブ側が毎回の起動時に10件作って渡す） ---- */
    fun setQueue(c: Context, json: String) {
        try { JSONArray(json) } catch (_: Exception) { return }
        prefs(c).edit().putString("talkQueue", json).apply()
    }

    private fun pop(c: Context, remove: Boolean): JSONObject? {
        val arr = try { JSONArray(prefs(c).getString("talkQueue", "[]")) } catch (_: Exception) { JSONArray() }
        if (arr.length() > 0) {
            val first = arr.getJSONObject(0)
            if (remove) {
                val rest = JSONArray(); for (i in 1 until arr.length()) rest.put(arr.get(i))
                prefs(c).edit().putString("talkQueue", rest.toString()).apply()
            }
            return first
        }
        return filler(c)
    }

    /** キューが空のときの代替：同梱 talk.json から needs の無い話しかけを選び、slots / {weekday} / {hour} だけ埋める */
    private fun filler(c: Context): JSONObject? = try {
        val j = JSONObject(c.assets.open("grau/talk.json").bufferedReader().readText())
        val slots = j.optJSONObject("slots") ?: JSONObject()
        val cal = Calendar.getInstance()
        val h = cal.get(Calendar.HOUR_OF_DAY)
        val slot = if (h in 5..9) "morning" else if (h in 10..16) "day" else if (h in 17..21) "evening" else "night"
        val list = j.getJSONArray("initiate")
        val ok = ArrayList<JSONObject>()
        for (i in 0 until list.length()) {
            val e = list.getJSONObject(i)
            val needs = e.optJSONArray("needs"); val time = e.optJSONArray("time")
            if (needs != null && needs.length() > 0) continue
            if (time != null && time.length() > 0 && (0 until time.length()).none { time.getString(it) == slot }) continue
            ok.add(e)
        }
        if (ok.isEmpty()) null else {
            val e = ok.random()
            fun fill(s: String, depth: Int): String = Regex("\\{(\\w+)}").replace(s) { m ->
                when (val k = m.groupValues[1]) {
                    "weekday" -> WEEK[cal.get(Calendar.DAY_OF_WEEK) - 1]
                    "hour" -> h.toString()
                    else -> { val a = slots.optJSONArray(k); if (a != null && a.length() > 0 && depth < 5) fill(a.getString((0 until a.length()).random()), depth + 1) else "" }
                }
            }
            val reps = JSONArray(); val rr = e.optJSONArray("replies")
            if (rr != null) for (i in 0 until rr.length()) reps.put(fill(rr.getString(i), 1))
            JSONObject().put("id", e.optString("id")).put("text", fill(e.getString("text"), 0)).put("emo", e.optString("emo", "idle")).put("replies", reps)
        }
    } catch (_: Exception) { null }

    /** 通知を出す。remove=false は「通知テスト」用（キューを減らさない） */
    fun show(c: Context, remove: Boolean, fallbackText: String? = null): Boolean {
        if (!allowed(c)) return false
        ensureChannel(c)
        val item = pop(c, remove) ?: if (fallbackText != null) JSONObject().put("id", "test").put("text", fallbackText).put("emo", "idle").put("replies", JSONArray()) else return false
        val text = item.optString("text")
        if (text.isBlank()) return false
        val open = Intent(c, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP).putExtra(EXTRA_TALK, item.toString())
        val pi = PendingIntent.getActivity(c, (System.currentTimeMillis() % 100000).toInt(), open, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val n = Notification.Builder(c, CHANNEL)
            .setSmallIcon(R.drawable.ic_notify)
            .setLargeIcon(BitmapFactory.decodeResource(c.resources, R.mipmap.ic_launcher))
            .setContentTitle("グラウ").setContentText(text)
            .setStyle(Notification.BigTextStyle().bigText(text))
            .setContentIntent(pi).setAutoCancel(true).build()
        c.getSystemService(NotificationManager::class.java).notify(1001, n)
        return true
    }
}

/** 目標時刻の通知。出したあと次回分を入れ直す。 */
class NotifyReceiver : BroadcastReceiver() {
    override fun onReceive(c: Context, i: Intent) {
        if (i.action != Notifier.ACTION_ALARM) return
        try { if (Notifier.enabled(c)) Notifier.show(c, true) } finally { Notifier.schedule(c) }
    }
}

/** 再起動・時刻変更・アプリ更新のあとに予約し直す。 */
class BootReceiver : BroadcastReceiver() {
    override fun onReceive(c: Context, i: Intent) { Notifier.schedule(c) }
}
