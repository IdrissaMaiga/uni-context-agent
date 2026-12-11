"""List \\ref targets that no file defines with a label.

Exits 1 when at least one target is missing, 0 when every target resolves, so
the script can be used as a check in a build or a hook.
Usage: python tools/checkrefs.py
"""
import glob
import os
import re
import sys

# A comment starts at a percent sign that is not escaped.  "50\\%" is a
# literal percent and the rest of that line is ordinary text: stripping it
# would hide the \\label or \\ref that follows on the same line.  The group
# keeps the backslash pairs in front of the percent ("\\\\%" is a line break
# followed by a real comment).
COMMENT = re.compile(r"(?m)(?<!\\)((?:\\\\)*)%.*$")

os.chdir(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
defined, used = set(), {}
for f in sorted(glob.glob("**/*.tex", recursive=True)):
    t = COMMENT.sub(r"\1", open(f, encoding="utf-8").read())
    defined |= set(re.findall(r"\\label\{([^}]*)\}", t))
    defined |= set(re.findall(r"label\s*=\s*\{?([^,\]}\s]+)", t))
    for m in re.finditer(r"\\(?:ref|eqref|pageref|autoref|nameref)\{([^}]*)\}", t):
        used.setdefault(m.group(1), set()).add(f)
missing = {k: sorted(v) for k, v in used.items() if k not in defined}
for k, v in sorted(missing.items()):
    print(k, "<-", ", ".join(v))
print("missing labels:", len(missing))
sys.exit(1 if missing else 0)
