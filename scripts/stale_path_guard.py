"""门禁：全仓扫「仍指向已归位模块旧路径」的残留引用。

为什么需要：features/ 归位是分批做的（勋章、好友/聊天室、论坛，以及更早的
gacha / economy / content / invites / push / social / ops / staff / admin /
repo 等）。文件搬走后旧位置未必留壳：
  - 目录型壳（旧目录/mod.rs 里 re-export）
  - 文件型壳（旧目录.rs）
  - 别名壳（main.rs 里 `pub use … as 旧目录`）
  - 无壳（gacha_http / gacha_math 等）—— 连模块路径都解析不了

`cargo` 只保证 Rust 模块路径能解析；**用路径读文件的工具**（Python 审计
脚本、include_str!、#[path]）读旧位置一律落空：
  - open() 直接 FileNotFoundError（看得见）
  - 更坏的是「存在才读」的包装（os.path.exists → 返回 ""）：
    判据在空串上恒成立或恒不成立，脚本从此静默失效（看不见）

判据 = **存在性**，不是名字形态。名字形态会把 `apps/api/src/repo/auth.rs`
误判成旧文件 `repo.rs`（repo.rs 确实搬去了 repo/mod.rs，但 repo/ 目录仍在、
路径有效）。唯一可靠的判据是：这串路径在 HEAD 里还在不在。

形态：
  A   连写   <旧目录>/<名>[.rs]
  B   分段   os.path.join("…","<旧目录>","<名>.rs") 同一调用内
  C   基路径 VAR = os.path.join(…,"<旧目录>") 后 join(VAR,"<名>.rs")
  E/F include_str! / include_bytes! / #[path]（按当前文件目录归一化）
  D   模块路径 <旧目录>::<名>——旧目录若无壳则根本解析不了

豁免：
  - 注释 / 文档串里的历史出处（剥注释后不再命中）
  - .md/.txt 与 design/ docs/ _doc/ 下的文档
  - **只喂给历史版本取文**的旧路径（read(rel, FIX+"^")、blob("HEAD~3", …)）
    —— 历史提交里只有旧路径，这类引用必须留着
  - scripts/features_map.json（经 git grep 证实零程序读者）

映射表 `stale_path_map.json` 由 `git log --diff-filter=R` 解析重命名链生成。
**新增归位批次时更新它**，否则这一批不会被扫到。

用法：python -I scripts/stale_path_guard.py [仓库根]
退出码：破 > 0 → 1
"""
import ast
import io
import json
import os
import re
import subprocess
import sys

sys.stdout.reconfigure(encoding="utf-8", errors="replace")
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = (sys.argv[1] if len(sys.argv) > 1
        else os.path.dirname(HERE))          # 按自身位置定位仓库根
MAP_P = (sys.argv[2] if len(sys.argv) > 2
         else os.path.join(HERE, "stale_path_map.json"))

RAW = json.load(io.open(MAP_P, encoding="utf-8"))
MOVED, DEST = {}, {}
for old, new in RAW.items():
    d, n = old.rsplit("/", 1)
    n = n[:-3] if n.endswith(".rs") else n      # 统一去后缀，别混着用
    MOVED.setdefault(d, set()).add(n)
    DEST[old] = new
# `apps/api/src` 只是「顶层文件搬家」的父目录，不是旧模块目录。
# 把它当旧目录会把 apps/api/src/<任何> 全部误判，必须排除。
PREFIX_ONLY = {"apps/api/src"}
DIRS = sorted(d for d in MOVED if d not in PREFIX_ONLY)

head = subprocess.run(["git", "-C", ROOT, "ls-tree", "-r", "--name-only",
                       "HEAD"], capture_output=True, encoding="utf-8",
                      errors="replace").stdout.split("\n")
HS = {p for p in head if p}
SHELL = {d: ((d + "/mod.rs") in HS or (d + ".rs") in HS) for d in DIRS}
alias = ""
for f in ("apps/api/src/main.rs", "apps/api/src/lib.rs"):
    if f in HS:
        alias += io.open(os.path.join(ROOT, f), encoding="utf-8",
                         errors="replace").read()
for d in DIRS:
    if not SHELL[d] and re.search(r"\bas\s+" + re.escape(d.rsplit("/", 1)[-1])
                                  + r"\b", alias):
        SHELL[d] = True

TEXT_EXT = {
    ".py", ".rs", ".ts", ".tsx", ".js", ".mjs", ".cjs", ".json", ".md",
    ".sh", ".yml", ".yaml", ".toml", ".sql", ".css", ".txt", ".snap",
    ".html", ".env", ".conf", ".cfg", ".ps1", ".bat",
}
HASH_EXT = {".py", ".sh", ".yml", ".yaml", ".toml", ".ps1", ".bat",
            ".conf", ".cfg", ".env"}
SLASH_EXT = {".rs", ".ts", ".tsx", ".js", ".mjs", ".cjs"}
DOC_PREFIX = ("design/", "docs/", "_doc/", "UI参考/")


# 数据清单文件：内容本身就是「旧路径 → 新路径」的台账，不是活引用。
#   scripts/features_map.json  经 git grep 证实零程序读者（_doc 已自述）
#   scripts/stale_path_map.json 本门禁自己的映射表
LEDGER_FILES = {"scripts/features_map.json", "scripts/stale_path_map.json"}


def is_text(p):
    ext = os.path.splitext(p)[1].lower()
    return ext in TEXT_EXT or os.path.basename(p).startswith(".")


def blank(m):
    return "\n" * m.group(0).count("\n")


def strip_comments(t, p):
    ext = os.path.splitext(p)[1].lower()
    if os.path.basename(p).startswith("."):
        ext = ".env"
    if ext == ".sql":
        return "\n".join(re.sub(r"--.*", "", ln) for ln in t.split("\n"))
    if ext in (".md", ".txt"):
        return re.sub(r"<!--.*?-->", blank, t, flags=re.S)
    out = []
    for ln in t.split("\n"):
        if ext in SLASH_EXT and "//" in ln:
            ln = re.sub(r"(?<!:)//.*", "", ln)
        if ext in HASH_EXT and "#" in ln:
            ln = re.sub(r"(?<![\w\"'`])#(?!\[).*", "", ln)
        out.append(ln)
    t = "\n".join(out)
    if ext in SLASH_EXT or ext == ".css":
        t = re.sub(r"/\*.*?\*/", blank, t, flags=re.S)
    if ext == ".py" and t.count('"""') % 2 == 0 and t.count("'''") % 2 == 0:
        t = re.sub(r'""".*?"""', blank, t, flags=re.S)
        t = re.sub(r"'''.*?'''", blank, t, flags=re.S)
    return t


# 候选路径：以旧目录开头，后面可跟若干段，末段可带 .rs
P_PATH = re.compile(
    r"(" + "|".join(re.escape(d) for d in DIRS) + r")"
    r"((?:[\\/][A-Za-z0-9_.\-]+)*)")
P_MOD = re.compile(r"(" + "|".join(re.escape(d) for d in DIRS) + r")"
                   r"::([A-Za-z0-9_]+)")


def resolve(d, tail):
    """把 <旧目录><尾巴> 归一成仓库相对路径；返回该路径在 HEAD 是否存在。

    尾巴为空或只有 "/" 时判的是**目录本身**——目录还在就不是破
    （归位只搬走了部分文件，剩下的文件仍在这个目录里）。
    """
    tail = tail.replace("\\", "/")
    p = d + tail
    if p.endswith("/") or tail in ("", "/"):
        pre = d.rstrip("/") + "/"
        return (any(x.startswith(pre) for x in HS), p)
    if p in HS:
        return True, p
    # 末段没写 .rs 时，可能是 <名>.rs 或 <名>/mod.rs
    if not p.endswith(".rs") and not p.endswith("/"):
        if (p + ".rs") in HS or (p + "/mod.rs") in HS:
            return True, p
    return False, p


def line_of(t, pos):
    return t.count("\n", 0, pos) + 1


out = subprocess.run(["git", "-C", ROOT, "ls-files", "-z"],
                     capture_output=True).stdout.decode("utf-8", "replace")
tracked = [p for p in out.split("\0") if p and "e7_all_refs" not in p]

def hist_vars(src, paths):
    """返回 {旧路径: True} —— 该路径的每个使用点都只喂给历史版本取文。

    判据：把字面量绑到变量后，所有调用点里，除它之外的实参都带
    `^` 或 FIX/REV 字样；或它被拼进 "rev:path" 的 % 格式化。
    """
    try:
        tree = ast.parse(src)
    except SyntaxError:
        return {}
    seg = lambda n: (ast.get_source_segment(src, n) or "")
    REVWORD = r"(?<![A-Za-z0-9])"
    REVWORD += r"(FIX|REV|REVIS|PRE_FIX|CTRL|BASE|OLD)(?![A-Za-z0-9])"
    ishist = lambda x: ("^" in seg(x)
                        or re.search(REVWORD, seg(x)))
    var2p = {}
    for node in ast.walk(tree):
        if (isinstance(node, ast.Assign)
                and isinstance(node.value, ast.Constant)
                and isinstance(node.value.value, str)
                and node.value.value in paths):
            for t in node.targets:
                if isinstance(t, ast.Name):
                    var2p[t.id] = node.value.value
    out = {}
    for var, path in var2p.items():
        live = 0
        for node in ast.walk(tree):
            if isinstance(node, ast.Call):
                allargs = list(node.args) + [k.value for k in node.keywords]
                if any(isinstance(a, ast.Name) and a.id == var
                       for a in allargs):
                    others = [a for a in allargs
                              if not (isinstance(a, ast.Name) and a.id == var)]
                    if not any(ishist(a) for a in others):
                        live += 1
            if isinstance(node, ast.BinOp) and isinstance(node.op, ast.Mod):
                if var in [x.id for x in ast.walk(node)
                           if isinstance(x, ast.Name)] and ishist(node):
                    continue
        out[path] = (live == 0)
    return out


def hist_inline(src, paths):
    """内联形态：blob(PRE_FIX, "<旧路径>") —— 字面量直接写在调用里。

    判据同 hist_vars：同一调用里其它实参带 ^ 或 FIX/REV 字样 ⇒ 历史取文。
    """
    try:
        tree = ast.parse(src)
    except SyntaxError:
        return {}
    seg = lambda n: (ast.get_source_segment(src, n) or "")
    ishist = lambda x: ("^" in seg(x)
                        or re.search(r"(?<![A-Za-z0-9])"
                                     r"(FIX|REV|REVIS|PRE_FIX|CTRL|BASE|OLD)"
                                     r"(?![A-Za-z0-9])", seg(x)))
    live = {}
    for node in ast.walk(tree):
        if not isinstance(node, ast.Call):
            continue
        allargs = list(node.args) + [k.value for k in node.keywords]
        for i, a in enumerate(allargs):
            if not (isinstance(a, ast.Constant) and isinstance(a.value, str)):
                continue
            if a.value not in paths:
                continue
            others = [x for j, x in enumerate(allargs) if j != i]
            if not any(ishist(x) for x in others):
                live[a.value] = False
            live.setdefault(a.value, True)
    return live


breaking, narrative, info, modbreak = [], [], [], []
n_text = 0
for p in tracked:
    if not is_text(p):
        continue
    full = os.path.join(ROOT, p)
    if not os.path.isfile(full):
        continue
    try:
        t = io.open(full, encoding="utf-8").read()
    except (UnicodeDecodeError, ValueError):
        continue
    # 预筛：完整路径或「目录短名 + 被搬文件名」任一出即算相关。
    # 只用完整路径会把分段写法（"apps/api/src","invite_http","email.rs"）
    # 整个跳过——那正是最容易漏的一类。
    short = [d.rsplit("/", 1)[-1] for d in DIRS]
    if p in LEDGER_FILES:
        continue
    if not (any(d in t for d in DIRS) or any(s in t for s in short)):
        continue
    n_text += 1
    ext = os.path.splitext(p)[1].lower()
    is_doc = ext in (".md", ".txt") or p.startswith(DOC_PREFIX)
    code = strip_comments(t, p)
    # 历史取文豁免：该文件里某条旧路径的每个使用点都只喂给 FIX^/REV。
    # 只有 Python 脚本会这么写（read(rel, FIX+"^")），别的类型不判。
    hv = {}
    if ext == ".py":
        cand = set()
        for m in P_PATH.finditer(code):
            if m.group(2):
                cand.add(m.group(1) + m.group(2).replace("\\", "/"))
                cand.add(m.group(1) + m.group(2))
        dead = set()
        for c in cand:
            for d in DIRS:
                if c == d or c.startswith(d + "/"):
                    ok, _ = resolve(d, c[len(d):])
                    if not ok:
                        dead.add(c)
                    break
        if dead:
            hv = hist_vars(t, dead)
            hv.update(hist_inline(t, dead))
    for m in P_PATH.finditer(code):
        d, tail = m.group(1), m.group(2)
        if not tail:
            continue
        ok, path = resolve(d, tail)
        if ok:
            continue
        norm = path.replace("\\", "/")
        rec = (p, line_of(code, m.start()), "path", d,
               path.replace(d, ""),
               re.sub(r"\s+", " ", code[max(0, m.start() - 40):
                                         m.end() + 40]).strip()[:110])
        if hv.get(norm):
            narrative.append(rec)          # 只用于历史版本取文
        elif is_doc or p in LEDGER_FILES:
            narrative.append(rec)
        else:
            breaking.append(rec)
    # B 形态：分段拼接。目录名与文件名被拆成多个字符串字面量。
    # 判据：两字面量之间只隔着空白和逗号，且**同在 os.path.join / path.join
    # 的同一层括号里**。同一行里两个独立列表元素（("…/economy_http/",
    # "apps/worker/…")）虽然也只隔逗号，但那是两个并列元素，不是拼接——
    # 用「前面的 join( 括号还没闭合」来区分。
    for sm in re.finditer(r"[^\n]{0,500}", code):
        seg, base = sm.group(0), sm.start()
        lits = [(mm.start(), mm.end(), mm.group(1))
                for mm in re.finditer(r"[\"\']([^\"\'\n]{1,80})[\"\']", seg)]
        if len(lits) < 2:
            continue
        for i in range(len(lits)):
            joined = lits[i][2]
            for j in range(i + 1, min(i + 6, len(lits))):
                gap = seg[lits[j - 1][1]:lits[j][0]]
                if not re.match(r"^[\s,]*$", gap):
                    break
                # 该组必须在一个 join( 调用内：从行首到第一个字面量之间
                # 有 join(，且它之后的括号还没闭合
                head = seg[:lits[i][0]]
                JOINCALL = r"(os\.path\.join|path\.join|join)\s*\("
                if not re.search(JOINCALL + r"$"
                                 r"|" + JOINCALL + r"[^()]*$", head):
                    break
                joined = joined + ("" if joined.endswith("/") else "/") \
                    + lits[j][2]
                cand = joined.lstrip("/")
                for d in DIRS:
                    if not (cand == d or cand.startswith(d + "/")):
                        continue
                    tail = cand[len(d):]
                    if not tail:
                        continue
                    hit, path = resolve(d, tail)
                    if hit:
                        continue
                    rec = (p, line_of(code, base + lits[i][0]), "B", d,
                           path.replace(d, ""),
                           re.sub(r"\s+", " ", seg).strip()[:110])
                    (narrative if (is_doc or hv.get(path)) else
                     breaking).append(rec)
                if joined.endswith(".rs"):
                    break

    # C 形态：基路径变量。B = os.path.join(..., "<旧目录>")，之后
    # join(B, "<名>.rs") 或 join(B, rel) —— 目录本身还在，但里面那个文件没了。
    for mm in re.finditer(r"([A-Za-z_][A-Za-z0-9_]*)\s*=\s*"
                          r"(?:os\.path\.join|path\.join)\s*\(", code):
        var = mm.group(1)
        depth, k = 0, mm.end() - 1
        while k < len(code):
            if code[k] == "(":
                depth += 1
            elif code[k] == ")":
                depth -= 1
                if depth == 0:
                    break
            k += 1
        expr = code[mm.end() - 1:k + 1]
        for d in DIRS:
            sd = d.rsplit("/", 1)[-1]
            if ('"%s"' % sd) not in expr and ("'%s'" % sd) not in expr:
                continue
            for name in MOVED[d]:
                hit, path = resolve(d, "/" + name + ".rs")
                if hit:
                    continue
                # 该变量后面必须**直接**拼这个文件名：
                #   os.path.join(B, "x.rs")  或  B + "/x.rs"
                # 只写 var) 不算（那是别处的调用，与文件名无关）
                near = (re.search(r"join\(\s*" + re.escape(var)
                                  + r"\s*,\s*[\"\']" + re.escape(name)
                                  + r"\.rs[\"\']", code)
                        or re.search(re.escape(var) + r"\s*\+\s*[\"\']/"
                                     + re.escape(name) + r"\.rs[\"\']", code))
                if not near:
                    continue
                rec = (p, line_of(code, mm.start()), "C", d, "/" + name,
                       re.sub(r"\s+", " ", mm.group(0))[:110])
                (narrative if (is_doc or hv.get(path)) else
                 breaking).append(rec)
                break

    # E/F 形态：include_str! / include_bytes! / #[path]。
    # 这些是**相对当前文件**的路径，必须先按文件所在目录归一化再判存在性，
    # 否则 features/attendance/http/checkin.rs 里那句
    # #[path = "checkin/calendar.rs"] 会被当成旧路径误报。
    here = os.path.dirname(p)
    for mm in re.finditer(r"(include_str!|include_bytes!)\s*\(\s*"
                          r"[\"\']([^\"\']+)[\"\']\s*\)"
                          r"|#\[path\s*=\s*[\"\']([^\"\']+)[\"\']\s*\]",
                          code):
        lit = mm.group(2) or mm.group(3) or ""
        if not lit:
            continue
        norm = os.path.normpath(os.path.join(here, lit)).replace("\\", "/")
        if norm in HS or norm.lstrip("./") in HS:
            continue
        short = lit.replace("\\", "/")
        for d in DIRS:
            sd = d.rsplit("/", 1)[-1]
            if sd not in short:
                continue
            for name in MOVED[d]:
                if name not in short:
                    continue
                rec = (p, line_of(code, mm.start()), "E/F", d, "/" + name,
                       re.sub(r"\s+", " ", mm.group(0))[:110])
                (narrative if is_doc else breaking).append(rec)
                break

    for m in P_MOD.finditer(code):
        d, name = m.group(1), m.group(2)
        if SHELL[d]:
            continue
        if name in MOVED[d] or name == "mod":
            modbreak.append((p, line_of(code, m.start()), "mod", d, name,
                             re.sub(r"\s+", " ", m.group(0))[:110]))


def dedup(rs):
    seen, out2 = set(), []
    for r in rs:
        k = (r[0], r[1], r[4])
        if k in seen:
            continue
        seen.add(k)
        out2.append(r)
    return sorted(out2)


breaking = dedup(breaking)
narrative = dedup(narrative)
modbreak = dedup(modbreak)

print("tracked files: %d   text files naming an old dir: %d   moved files: %d"
      % (len(tracked), n_text, len(RAW)))
print("old dirs: %d   module shell: %d   no shell: %s"
      % (len(DIRS), sum(1 for d in DIRS if SHELL[d]),
         ", ".join(d for d in DIRS if not SHELL[d]) or "-"))
print("")
print("== BREAKING (path does not exist at HEAD, comments stripped): %d  "
      "<-- must be 0" % len(breaking))
for p, ln, k, d, n, sn in breaking:
    print("   %-46s :%-5d %-16s %s" % (p, ln, n, sn))
print("")
print("== BREAKING (module path, old dir has no shell): %d" % len(modbreak))
for p, ln, k, d, n, sn in modbreak:
    print("   %-46s :%-5d %-16s %s" % (p, ln, n, sn))
print("")
print("== narrative (comment/doc/prose only): %d" % len(narrative))
for p, ln, k, d, n, sn in narrative:
    print("   %-46s :%-5d %-16s %s" % (p, ln, n, sn))
print("")
tot = len(breaking) + len(modbreak)
print("e7 rc=%d" % (1 if tot else 0))
sys.exit(1 if tot else 0)
