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
            nm.createNotificationChannel(NotificationChannel(CHANNEL, "Grau", NotificationManager.IMPORTANCE_DEFAULT).apply { description = "Grauからの声かけ" })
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
        for (i in 0..2) am.cancel(alarmIntent(c, i))
        if (writingOn(c)) {   // 執筆モード：いつもの通知は止め、夜の1回だけ
            ensureChannel(c)
            val t = nextTrigger(prefs(c).getString("wrTime", "22:00")!!)
            am.setWindow(AlarmManager.RTC, maxOf(t - WINDOW_MS / 2, System.currentTimeMillis() + 30_000), WINDOW_MS, alarmIntent(c, 2))
            return
        }
        if (!enabled(c)) return
        ensureChannel(c)
        for (i in 0..1) {
            val t = nextTrigger(time(c, i))
            val start = maxOf(t - WINDOW_MS / 2, System.currentTimeMillis() + 30_000)
            am.setWindow(AlarmManager.RTC, start, WINDOW_MS, alarmIntent(c, i))
        }
    }

    /* ---- 執筆モード：夜1回の確認 ---- */
    fun writingOn(c: Context) = prefs(c).getBoolean("wrOn", false)

    fun setWriting(c: Context, json: String) {
        val o = try { JSONObject(json) } catch (_: Exception) { return }
        prefs(c).edit().putBoolean("wrOn", o.optBoolean("on", false)).putString("wrTime", fixTime(o.optString("time", "22:00"), "22:00"))
            .putString("wrNightly", (o.optJSONArray("nightly") ?: JSONArray()).toString()).putString("wrWeekly", o.optString("weekly", ""))
            .putString("wrLogged", o.optString("logged", "")).putInt("wrWeekChars", o.optInt("weekChars", 0)).putInt("wrWeekDays", o.optInt("weekDays", 0)).apply()
        schedule(c)
    }

    /** 夜の通知の判断（writing.js の decideNight と同じ）：日曜は週報、記録があれば出さない */
    fun decideNight(loggedCount: Int, sunday: Boolean): String = if (sunday) "weekly" else if (loggedCount >= 1) "skip" else "nightly"

    private fun ymd(cal: Calendar) = "%04d-%02d-%02d".format(cal.get(Calendar.YEAR), cal.get(Calendar.MONTH) + 1, cal.get(Calendar.DAY_OF_MONTH))

    fun fireWriting(c: Context) {
        val cal = Calendar.getInstance(); val today = ymd(cal)
        var count = -1; var weekChars = prefs(c).getInt("wrWeekChars", 0); var weekDays = prefs(c).getInt("wrWeekDays", 0)
        try {   // ConTodo のファイルを今読んで、今日の記録を数える（読めなければ、ウェブが最後に渡した状態を使う）
            val s = prefs(c).getString("contodoUri", null)
            if (s != null) {
                val text = c.contentResolver.openInputStream(android.net.Uri.parse(s))!!.use { it.bufferedReader().readText() }
                val o = JSONObject(text)
                if (o.optInt("v") == 1 && o.has("tasks")) {
                    val logs = o.optJSONArray("wlogs") ?: JSONArray()
                    val min = o.optJSONObject("wgoal")?.optInt("min", 200) ?: 200
                    val dow = (cal.get(Calendar.DAY_OF_WEEK) + 5) % 7           // 月=0
                    val ws = (cal.clone() as Calendar).apply { add(Calendar.DAY_OF_YEAR, -dow) }
                    val week = HashSet<String>(); for (i in 0..6) { week.add(ymd(ws)); ws.add(Calendar.DAY_OF_YEAR, 1) }
                    val byDay = HashMap<String, Int>(); var n = 0; var wc = 0
                    for (i in 0 until logs.length()) {
                        val l = logs.optJSONObject(i) ?: continue
                        if (l.optBoolean("deleted", false)) continue
                        val d = l.optString("date"); val ch = l.optInt("chars", 0)
                        if (d == today) n++
                        if (week.contains(d)) { wc += ch; byDay[d] = (byDay[d] ?: 0) + ch }
                    }
                    count = n; weekChars = wc; weekDays = byDay.values.count { it >= min }
                }
            }
        } catch (_: Exception) {}
        if (count < 0) count = if (prefs(c).getString("wrLogged", "") == today) 1 else 0
        val kind = decideNight(count, cal.get(Calendar.DAY_OF_WEEK) == Calendar.SUNDAY)
        if (kind == "skip") return
        val text = if (kind == "weekly") {
            prefs(c).getString("wrWeekly", "")!!.replace("{week_chars}", "%,d".format(weekChars)).replace("{week}", "%,d".format(weekChars)).replace("{days}", weekDays.toString())
        } else {
            val arr = try { JSONArray(prefs(c).getString("wrNightly", "[]")) } catch (_: Exception) { JSONArray() }
            if (arr.length() > 0) arr.getString((0 until arr.length()).random()) else "今日の執筆は、済みましたか。"
        }
        if (text.isBlank()) return
        showItem(c, JSONObject().put("id", "writing:$kind").put("text", text).put("emo", "idle").put("replies", JSONArray()))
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
            val w = e.optJSONObject("when")
            if (w != null) { val md = "%02d-%02d".format(cal.get(Calendar.MONTH) + 1, cal.get(Calendar.DAY_OF_MONTH)); if (md < w.optString("from", "00-00") || md > w.optString("to", "99-99")) continue }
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
        return showItem(c, item)
    }

    fun showItem(c: Context, item: JSONObject): Boolean {
        if (!allowed(c)) return false
        ensureChannel(c)
        val text = item.optString("text")
        if (text.isBlank()) return false
        val open = Intent(c, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP).putExtra(EXTRA_TALK, item.toString())
        val pi = PendingIntent.getActivity(c, (System.currentTimeMillis() % 100000).toInt(), open, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val n = Notification.Builder(c, CHANNEL)
            .setSmallIcon(R.drawable.ic_notify)
            .setLargeIcon(BitmapFactory.decodeResource(c.resources, R.mipmap.ic_launcher))
            .setContentTitle("Grau").setContentText(text)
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
        try {
            if (Notifier.writingOn(c)) { if (i.getIntExtra("slot", 0) == 2) Notifier.fireWriting(c) }
            else if (Notifier.enabled(c)) Notifier.show(c, true)
        } finally { Notifier.schedule(c) }
    }
}

/** 再起動・時刻変更・アプリ更新のあとに予約し直す。 */
class BootReceiver : BroadcastReceiver() {
    override fun onReceive(c: Context, i: Intent) { Notifier.schedule(c) }
}
