package com.phenix2417.biblestudy

import android.app.Activity
import android.os.Build
import android.os.SystemClock
import android.window.BackEvent
import android.window.OnBackAnimationCallback
import android.window.OnBackInvokedCallback
import android.window.OnBackInvokedDispatcher
import androidx.annotation.RequiresApi
import kotlin.math.abs
import kotlin.math.max

/**
 * Android's back — a swipe in from either edge, or the back button — for the app (MainActivity.back), but not a finger
 * only held at the edge: the owner wants a hold to do nothing, and Android counts one that drifts a little as a back.
 * Android 14 and later say how far the finger went and when it began, so a back that took long and hardly moved is left
 * alone. Android 13 only says "back"; 12 and older call onBackPressed.
 */
object BackGesture {
    fun register(activity: Activity, onBack: () -> Unit) {
        if (Build.VERSION.SDK_INT >= 34) Tiramisu.add(activity, Watched(activity.resources.displayMetrics.density, onBack))
        else if (Build.VERSION.SDK_INT >= 33) Tiramisu.add(activity) { onBack() }
    }

    @RequiresApi(33)
    private object Tiramisu {
        fun add(activity: Activity, callback: OnBackInvokedCallback) =
            activity.onBackInvokedDispatcher.registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, callback)
    }

    @RequiresApi(34)
    private class Watched(density: Float, private val onBack: () -> Unit) : OnBackAnimationCallback {
        private val near = 40 * density // (a swipe goes further than this; a held finger drifts less)
        private var began = 0L
        private var x = 0f
        private var far = 0f

        override fun onBackStarted(e: BackEvent) { began = SystemClock.uptimeMillis(); x = e.touchX; far = 0f }
        override fun onBackProgressed(e: BackEvent) { if (!e.touchX.isNaN() && !x.isNaN()) far = max(far, abs(e.touchX - x)) }
        override fun onBackCancelled() { began = 0L }
        override fun onBackInvoked() {
            val held = began != 0L && !x.isNaN() && SystemClock.uptimeMillis() - began > 600 && far < near
            began = 0L
            if (!held) onBack()
        }
    }
}
