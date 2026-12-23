package expo.modules.forefeltspeech

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.drawable.Icon
import android.os.Build
import android.os.IBinder
import java.util.concurrent.atomic.AtomicBoolean

internal interface LiveCallNotificationCallbacks {
  fun onNotificationToggleMute()
  fun onNotificationToggleSpeaker()
  fun onNotificationEndCall()
}

internal object ForefeltCallBridge {
  @Volatile
  var callbacks: LiveCallNotificationCallbacks? = null

  @Volatile
  var callerTitle: String = "Forefelt"

  @Volatile
  var statusSubtitle: String = "On call"

  @Volatile
  var muted: Boolean = false

  @Volatile
  var speakerOn: Boolean = true

  @Volatile
  var audioRoute: String = "speaker"

  @Volatile
  var startedAtMs: Long = 0L

  val serviceRunning = AtomicBoolean(false)

  fun resetMetadata() {
    callerTitle = "Forefelt"
    statusSubtitle = "On call"
    muted = false
    speakerOn = true
    audioRoute = "speaker"
    startedAtMs = 0L
  }
}

class ForefeltCallForegroundService : Service() {
  override fun onBind(intent: Intent?): IBinder? = null

  override fun onCreate() {
    super.onCreate()
    ensureNotificationChannel(this)
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    when (intent?.action) {
      ACTION_TOGGLE_MUTE -> {
        ForefeltCallBridge.callbacks?.onNotificationToggleMute()
        if (ForefeltCallBridge.serviceRunning.get()) {
          refreshNotification(this)
        }
        return START_NOT_STICKY
      }

      ACTION_TOGGLE_SPEAKER -> {
        ForefeltCallBridge.callbacks?.onNotificationToggleSpeaker()
        if (ForefeltCallBridge.serviceRunning.get()) {
          refreshNotification(this)
        }
        return START_NOT_STICKY
      }

      ACTION_END_CALL -> {
        ForefeltCallBridge.callbacks?.onNotificationEndCall()
        stopServiceCleanly()
        return START_NOT_STICKY
      }

      ACTION_STOP -> {
        stopServiceCleanly()
        return START_NOT_STICKY
      }

      else -> {
        if (ForefeltCallBridge.startedAtMs == 0L) {
          ForefeltCallBridge.startedAtMs = System.currentTimeMillis()
        }
        val notification = buildNotification(this)
        val started = runCatching {
          if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            startForeground(
              NOTIFICATION_ID,
              notification,
              ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE or
                ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
            )
          } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(
              NOTIFICATION_ID,
              notification,
              ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
            )
          } else {
            startForeground(NOTIFICATION_ID, notification)
          }
          true
        }.getOrDefault(false)

        if (started) {
          ForefeltCallBridge.serviceRunning.set(true)
        } else {
          stopServiceCleanly()
        }
        return START_NOT_STICKY
      }
    }
  }

  override fun onTaskRemoved(rootIntent: Intent?) {
    // Clean up cleanly if the user force swipes the app away from recents
    ForefeltCallBridge.callbacks?.onNotificationEndCall()
    stopServiceCleanly()
    super.onTaskRemoved(rootIntent)
  }

  override fun onDestroy() {
    ForefeltCallBridge.serviceRunning.set(false)
    super.onDestroy()
  }

  private fun stopServiceCleanly() {
    ForefeltCallBridge.serviceRunning.set(false)
    runCatching {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
        stopForeground(STOP_FOREGROUND_REMOVE)
      } else {
        @Suppress("DEPRECATION")
        stopForeground(true)
      }
    }
    stopSelf()
  }

  companion object {
    private const val CHANNEL_ID = "forefelt_live_call"
    private const val CHANNEL_NAME = "Voice Call"
    private const val NOTIFICATION_ID = 4901

    private const val ACTION_START = "expo.modules.forefeltspeech.action.START_CALL"
    private const val ACTION_STOP = "expo.modules.forefeltspeech.action.STOP_CALL"
    private const val ACTION_TOGGLE_MUTE = "expo.modules.forefeltspeech.action.TOGGLE_MUTE"
    private const val ACTION_TOGGLE_SPEAKER = "expo.modules.forefeltspeech.action.TOGGLE_SPEAKER"
    private const val ACTION_END_CALL = "expo.modules.forefeltspeech.action.END_CALL"

    private const val REQ_OPEN = 4100
    private const val REQ_MUTE = 4101
    private const val REQ_SPEAKER = 4102
    private const val REQ_END = 4103

    fun start(context: Context) {
      ensureNotificationChannel(context)
      val intent = Intent(context, ForefeltCallForegroundService::class.java).apply {
        action = ACTION_START
      }
      runCatching {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
          context.startForegroundService(intent)
        } else {
          context.startService(intent)
        }
      }
    }

    fun stop(context: Context) {
      if (!ForefeltCallBridge.serviceRunning.get()) {
        runCatching {
          val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
          manager?.cancel(NOTIFICATION_ID)
        }
        return
      }
      ForefeltCallBridge.serviceRunning.set(false)
      val intent = Intent(context, ForefeltCallForegroundService::class.java).apply {
        action = ACTION_STOP
      }
      runCatching {
        context.stopService(intent)
      }
      runCatching {
        val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
        manager?.cancel(NOTIFICATION_ID)
      }
    }

    fun refreshNotification(context: Context) {
      if (!ForefeltCallBridge.serviceRunning.get()) return
      ensureNotificationChannel(context)
      runCatching {
        val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
        manager?.notify(NOTIFICATION_ID, buildNotification(context))
      }
    }

    private fun ensureNotificationChannel(context: Context) {
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
      val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return
      if (manager.getNotificationChannel(CHANNEL_ID) != null) return
      val channel = NotificationChannel(
        CHANNEL_ID,
        CHANNEL_NAME,
        NotificationManager.IMPORTANCE_LOW
      ).apply {
        description = "Active Forefelt voice call controls"
        setShowBadge(false)
        setSound(null, null)
        enableVibration(false)
        lockscreenVisibility = Notification.VISIBILITY_PUBLIC
      }
      manager.createNotificationChannel(channel)
    }

    private fun serviceActionIntent(context: Context, action: String, requestCode: Int): PendingIntent {
      val intent = Intent(context, ForefeltCallForegroundService::class.java).apply {
        this.action = action
      }
      val flags = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
      } else {
        PendingIntent.FLAG_UPDATE_CURRENT
      }
      return PendingIntent.getService(context, requestCode, intent, flags)
    }

    private fun openAppIntent(context: Context): PendingIntent? {
      val launchIntent = context.packageManager.getLaunchIntentForPackage(context.packageName) ?: return null
      launchIntent.addFlags(
        Intent.FLAG_ACTIVITY_SINGLE_TOP or
          Intent.FLAG_ACTIVITY_CLEAR_TOP or
          Intent.FLAG_ACTIVITY_NEW_TASK
      )
      val flags = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
      } else {
        PendingIntent.FLAG_UPDATE_CURRENT
      }
      return PendingIntent.getActivity(context, REQ_OPEN, launchIntent, flags)
    }

    private fun routeDisplayName(route: String, speakerOn: Boolean): String {
      if (speakerOn || route == "speaker") return "Speaker"
      if (route == "bluetooth") return "Bluetooth"
      if (route == "headphones") return "Headphones"
      return "Earpiece"
    }

    private fun buildNotification(context: Context): Notification {
      val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        Notification.Builder(context, CHANNEL_ID)
      } else {
        @Suppress("DEPRECATION")
        Notification.Builder(context)
      }

      val routeName = routeDisplayName(ForefeltCallBridge.audioRoute, ForefeltCallBridge.speakerOn)
      val statusLine = if (ForefeltCallBridge.muted) {
        "Muted · $routeName"
      } else {
        "${ForefeltCallBridge.statusSubtitle} · $routeName"
      }

      val smallIconRes = if (context.applicationInfo.icon != 0) {
        context.applicationInfo.icon
      } else {
        @Suppress("DEPRECATION")
        android.R.drawable.stat_sys_phone_call
      }

      val muteLabel = if (ForefeltCallBridge.muted) "Unmute" else "Mute"
      val speakerLabel = if (ForefeltCallBridge.speakerOn) "Earpiece" else "Speaker"

      builder
        .setSmallIcon(smallIconRes)
        .setContentTitle(ForefeltCallBridge.callerTitle)
        .setContentText(statusLine)
        .setOngoing(true)
        .setOnlyAlertOnce(true)
        .setCategory(Notification.CATEGORY_CALL)
        .setVisibility(Notification.VISIBILITY_PUBLIC)
        .setUsesChronometer(true)
        .setWhen(
          if (ForefeltCallBridge.startedAtMs > 0L) {
            ForefeltCallBridge.startedAtMs
          } else {
            System.currentTimeMillis()
          }
        )

      openAppIntent(context)?.let { builder.setContentIntent(it) }

      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
        builder.addAction(
          Notification.Action.Builder(
            null as Icon?,
            muteLabel,
            serviceActionIntent(context, ACTION_TOGGLE_MUTE, REQ_MUTE)
          ).build()
        )
        builder.addAction(
          Notification.Action.Builder(
            null as Icon?,
            speakerLabel,
            serviceActionIntent(context, ACTION_TOGGLE_SPEAKER, REQ_SPEAKER)
          ).build()
        )
        builder.addAction(
          Notification.Action.Builder(
            null as Icon?,
            "End",
            serviceActionIntent(context, ACTION_END_CALL, REQ_END)
          ).build()
        )
      } else {
        @Suppress("DEPRECATION")
        builder
          .addAction(0, muteLabel, serviceActionIntent(context, ACTION_TOGGLE_MUTE, REQ_MUTE))
          .addAction(0, speakerLabel, serviceActionIntent(context, ACTION_TOGGLE_SPEAKER, REQ_SPEAKER))
          .addAction(0, "End", serviceActionIntent(context, ACTION_END_CALL, REQ_END))
      }

      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        builder.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE)
      }

      return builder.build()
    }
  }
}
