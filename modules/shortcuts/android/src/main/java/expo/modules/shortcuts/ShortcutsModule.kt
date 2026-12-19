package expo.modules.shortcuts

import android.content.Intent
import android.net.Uri
import android.os.Build
import androidx.core.content.pm.ShortcutInfoCompat
import androidx.core.content.pm.ShortcutManagerCompat
import androidx.core.graphics.drawable.IconCompat
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Publishes Android dynamic shortcuts for the launcher long-press menu and for
 * automation apps such as Samsung Routines. Shortcuts are long-lived so other
 * apps may query them; the JS side only sends display names and playlist ids.
 *
 * Android 7.1 (API 25) is the first release with the ShortcutManager APIs. The
 * app still runs on older devices; there the module is a no-op.
 */
class ShortcutsModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("Shortcuts")

    AsyncFunction("setShortcuts") { items: List<Map<String, Any?>> ->
      val context = appContext.reactContext ?: appContext.currentActivity?.applicationContext
      if (context == null || Build.VERSION.SDK_INT < Build.VERSION_CODES.N_MR1) {
        return@AsyncFunction 0
      }
      val launchComponent = context.packageManager
        .getLaunchIntentForPackage(context.packageName)
        ?.component
        ?: return@AsyncFunction 0
      val iconResource = context.applicationInfo.icon.takeIf { it != 0 }
        ?: android.R.drawable.ic_media_play
      val icon = IconCompat.createWithResource(context, iconResource)
      // The static "Shuffle library" shortcut counts toward the same limit.
      val maxDynamic = (ShortcutManagerCompat.getMaxShortcutCountPerActivity(context) - 1)
        .coerceAtLeast(0)
      val shortcuts = items
        .take(maxDynamic)
        .mapIndexedNotNull { index, item ->
          val id = item["id"] as? String ?: return@mapIndexedNotNull null
          val name = item["name"] as? String ?: return@mapIndexedNotNull null
          val shortName = (item["shortName"] as? String)
            ?.take(10)
            ?.takeIf { it.isNotBlank() }
            ?: name.take(10)
          val playlistId = item["playlistId"] as? String
          val uri = if (playlistId != null) {
            "laila:///shuffle?target=playlist&id=${Uri.encode(playlistId)}&shortcut=${Uri.encode(id)}"
          } else {
            "laila:///shuffle?target=library&shortcut=${Uri.encode(id)}"
          }
          val intent = Intent(Intent.ACTION_VIEW, Uri.parse(uri)).apply {
            component = launchComponent
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
          }
          ShortcutInfoCompat.Builder(context, id)
            .setShortLabel(shortName)
            .setLongLabel(name.take(40))
            .setIcon(icon)
            .setIntent(intent)
            .setRank(index)
            .setLongLived(true)
            .build()
        }
      ShortcutManagerCompat.removeAllDynamicShortcuts(context)
      if (shortcuts.isNotEmpty()) ShortcutManagerCompat.setDynamicShortcuts(context, shortcuts)
      shortcuts.size
    }

    AsyncFunction("reportUsed") { id: String ->
      val context = appContext.reactContext ?: appContext.currentActivity?.applicationContext
      if (context != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.N_MR1) {
        ShortcutManagerCompat.reportShortcutUsed(context, id)
      }
    }

    AsyncFunction("clear") {
      val context = appContext.reactContext ?: appContext.currentActivity?.applicationContext
      if (context != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.N_MR1) {
        ShortcutManagerCompat.removeAllDynamicShortcuts(context)
      }
    }
  }
}
