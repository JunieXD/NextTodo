package cn.juniexd.nexttodo

import android.content.ContentResolver
import android.content.Context
import android.net.Uri
import android.provider.OpenableColumns

/** Other apps' files: shared with the quick add card, or opened with the app (docs/android.md#打开导出的文件夹). */

/** Whether `uri` is what another app lets this one read: not a file, nor content of this app's own, which it could read anyway,
 * whatever that app may. */
fun Context.lent(uri: Uri): Boolean {
    if (uri.scheme != ContentResolver.SCHEME_CONTENT) return false
    // Without the user it may start with, `0@`, which the content resolver takes off too.
    val authority = uri.authority?.substringAfterLast('@') ?: return false
    @Suppress("DEPRECATION") // From Android 13 the flags may also come as a long.
    return packageManager.resolveContentProvider(authority, 0)?.packageName != packageName
}

/** What the user sees `uri`'s file called. */
fun Context.nameOf(uri: Uri): String =
    contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { if (it.moveToFirst()) it.getString(0) else null }
        ?: uri.lastPathSegment ?: "file"

/** Whether a file called `name` is a folder's, as the page tells: `EXTENSION` in apps/web/src/folder-file.ts. */
fun namesFolder(name: String) = name.endsWith(".nexttodo", ignoreCase = true)

/** What a folder's file, a tar, starts with: the name of the first in it. */
const val FOLDER_JSON = "folder.json"
