package io.code.app.data

import android.content.Context
import java.io.File
import java.util.zip.ZipEntry
import java.util.zip.ZipInputStream
import java.util.zip.ZipOutputStream

/* 原生端的文件层。
 *
 * 这个文件此前**根本没进仓库**：MainActivity / EditorScreen / FileDrawer
 * 全都 import io.code.app.data.FileStore 与 PathNorm，而 data/ 目录是空的 ——
 * 整个 Android 端编译不过，导入导出也无从谈起。
 * 现在补上，API 与那三处的调用面逐一对齐：
 *   exists / read / write / list / rename / delete / exportZip / importZip
 *
 * 规则：
 *   · 所有路径先过 PathNorm.norm，非法一律拒绝，不截断后写入
 *   · 写入失败不能吞：路径非法或写盘异常都返回 false，不静默当成功
 *   · 导入不清空原目录 —— 清完再失败会连用户原来的文件一起丢
 *   · ZIP 条目名是别人给的，必须逐条校验（Zip Slip）
 */
class FileStore(context: Context) {
    private val root = File(context.filesDir, "projects")

    private fun resolve(p: String): File? {
        val rel = PathNorm.norm(p) ?: return null
        val f = File(root, rel)
        /* 双保险：规范化之后仍要确认落在 root 内 */
        return if (f.canonicalPath.startsWith(root.canonicalPath + File.separator)) f else null
    }

    private fun ensureRoot() {
        if (!root.exists()) root.mkdirs()
    }

    fun exists(p: String): Boolean = resolve(p)?.exists() ?: false

    fun read(p: String): String {
        val f = resolve(p) ?: return ""
        return try { f.readText() } catch (e: Exception) { "" }
    }

    /* 写入失败不能吞：返回 false 让调用方看得出没写成，
       不把「路径非法 / 写盘异常」静默伪装成一次成功的保存。 */
    fun write(p: String, text: String): Boolean {
        val f = resolve(p) ?: return false
        return try {
            ensureRoot()
            f.parentFile?.mkdirs()
            f.writeText(text)
            true
        } catch (e: Exception) { false }
    }

    fun list(): List<String> {
        ensureRoot()
        return root.walkTopDown()
            .filter { it.isFile }
            .map { it.relativeTo(root).path.replace(File.separatorChar, '/') }
            .sorted()
            .toList()
    }

    fun rename(a: String, b: String) {
        val src = resolve(a) ?: return
        val dst = resolve(b) ?: return
        if (!src.exists() || dst.exists()) return
        dst.parentFile?.mkdirs()
        src.renameTo(dst)
    }

    fun delete(p: String) {
        val f = resolve(p) ?: return
        if (f.isFile) f.delete()
        /* 只删空目录，不动别人的文件；不用 deleteRecursively */
        var d = f.parentFile
        while (d != null && d != root && d.isDirectory && d.list().isNullOrEmpty()) {
            val up = d.parentFile
            d.delete()
            d = up
        }
    }

    /* 导出：把当前工程打成一个 zip，供系统的文件选择器写到用户选的位置 */
    fun exportZip(out: File) {
        ensureRoot()
        ZipOutputStream(out.outputStream().buffered()).use { z ->
            for (rel in list()) {
                val f = File(root, rel)
                z.putNextEntry(ZipEntry(rel))
                f.inputStream().buffered().use { it.copyTo(z) }
                z.closeEntry()
            }
        }
    }

    /* 导入：返回真正写入的文件数。
       不先清空目录 —— 导入失败时用户原来的文件必须还在。 */
    fun importZip(src: File): Int {
        ensureRoot()
        var n = 0
        ZipInputStream(src.inputStream().buffered()).use { z ->
            while (true) {
                val e = z.nextEntry ?: break
                val rel = PathNorm.norm(e.name)
                if (rel == null) continue
                val dst = File(root, rel)
                if (!dst.canonicalPath.startsWith(root.canonicalPath + File.separator)) continue
                if (e.isDirectory) { dst.mkdirs(); continue }
                dst.parentFile?.mkdirs()
                dst.outputStream().buffered().use { o -> z.copyTo(o) }
                n++
                z.closeEntry()
            }
        }
        return n
    }
}
