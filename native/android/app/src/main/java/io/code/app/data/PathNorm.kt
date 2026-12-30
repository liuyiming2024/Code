package io.code.app.data

/* 路径规范化：native/android/tests/path-norm-test.py 是这份逻辑的 Python 复刻，
   两边规则必须一致，改这里时同步跑那个脚本。
   作用是把别人给的路径（ZIP 条目名、抽屉里输入的名字）收进应用目录内，
   挡住 ../、盘符、绝对路径、反斜杠穿越。退到根以上要整条拒绝，不截断后继续。 */
object PathNorm {
    fun norm(raw: String): String? {
        val s = raw.trim()
        if (s.isEmpty()) return null
        val absolute = s.startsWith("/") || Regex("^[A-Za-z]:").containsMatchIn(s)
        var body = s.replace("\\", "/")
        if (absolute) body = Regex("^[A-Za-z]?:").replace(body, "").trimStart('/')
        val out = mutableListOf<String>()
        for (seg in body.split("/")) {
            when (seg) {
                "", "." -> continue
                ".." -> {
                    if (out.isEmpty()) return null
                    out.removeAt(out.lastIndex)
                }
                else -> out.add(seg)
            }
        }
        return if (out.isEmpty()) null else out.joinToString("/")
    }

    fun parent(p: String): String {
        val i = p.lastIndexOf('/')
        return if (i < 0) "" else p.substring(0, i)
    }

    fun name(p: String): String = p.substring(p.lastIndexOf('/') + 1)

    fun ext(p: String): String {
        val n = name(p)
        val i = n.lastIndexOf('.')
        return if (i <= 0) "" else n.substring(i + 1).lowercase()
    }
}
