"""Character count of the Hungarian summary (backmatter/osszefoglalas.tex).

Counts the body text as printed: comments (a whole line, or the rest of a
line after an unescaped percent sign), \\begin/\\end commands, the heading
command and the \\tbw marker are dropped; a citation counts as "[1]" and a
cross-reference as "1", as printed; \\foreignlanguage and the inline
wrappers (\\emph, \\textit, \\textbf, \\textsc, \\texttt, \\enquote, ...) are
unwrapped to their text, also when nested, and the language name is never
counted; an accent command and its letter count as the one character they
print ("\\'a" is one character, not three); an escaped character ("\\%",
"\\&") counts as one; a hyphenation hint ("\\-") and an italic correction
("\\/") print nothing; a \\thesis... macro of thesis.sty prints its value; any control
sequence left over prints nothing and is
dropped, as are the grouping braces and the math delimiters; "--" counts as
one dash and paragraph breaks are not counted.
The guide (Appendix 3, item 11) gives 1500-2500 characters without saying
whether spaces count, so the text is kept inside the range under both
readings: at most 2500 characters with spaces and at least 1500 without.
Both counts are printed; the check is deferred while the body is a
placeholder.
Usage: python tools/hucount.py
"""
import pathlib
import re

SRC = pathlib.Path(__file__).resolve().parent.parent / "backmatter" / "osszefoglalas.tex"
STY = pathlib.Path(__file__).resolve().parent.parent / "thesis.sty"
# One-line definitions \newcommand{\thesisX}{value} of thesis.sty.
THESIS_MACROS = dict(re.findall(r"^\\newcommand\{\\(thesis[A-Za-z]+)\}\{(.*)\}\s*$",
                                STY.read_text(encoding="utf-8"), re.M))

# Wrappers whose argument is printed as ordinary body text.  Applied until
# nothing changes, so that nested wrappers are unwrapped as well.
WRAPPERS = re.compile(
    r"\\(?:emph|textit|textbf|textsc|texttt|textrm|textsf|textmd|textup|textnormal"
    r"|enquote|mbox|hbox|text)\*?\{([^{}]*)\}"
)
# \foreignlanguage{language}{text}: only the text is printed.
FOREIGN = re.compile(r"\\foreignlanguage\{[^{}]*\}\{([^{}]*)\}")
# A comment runs from an unescaped percent sign to the end of the line and,
# as in TeX, also removes the line end and the indentation of the next line,
# unless that line is blank (a blank line still ends the paragraph).
COMMENT = re.compile(r"(?<!\\)((?:\\\\)*)%[^\n]*(?:\n[ \t]*(?=\S))?")
# Accents: "\'a", "\"{o}", "\H{o}", "\H o" each print a single character.
# The letter-named ones (\H, \u, \v ...) need a brace or a space after them,
# otherwise "\Huge" would be read as "\H" applied to "u".
SYMBOL_ACCENT = re.compile(r"""\\([`'^"~=.])\s*(?:\{([A-Za-z])\}|([A-Za-z]))""")
LETTER_ACCENT = re.compile(r"\\(?:H|u|v|c|d|b|r|t|k)(?:\{([A-Za-z])\}|\s+([A-Za-z]))")


def _accented_letter(match):
    return next(g for g in match.groups() if g and g.isalpha())


def printable(text):
    """The characters the summary source puts on the page, as one line."""
    text = COMMENT.sub(r"\1", text)
    # a \thesis... macro prints its value (expanded twice for nested ones)
    for _ in range(2):
        text = re.sub(r"\\(thesis[A-Za-z]+)(?:\{\})?",
                      lambda m: THESIS_MACROS.get(m.group(1), m.group(0)), text)
    text = re.sub(r"\\(?:begin|end)\{[^}]*\}", "", text)
    text = re.sub(r"\\unnumberedchapter\{[^}]*\}", "", text)
    text = re.sub(r"\\tbw\b", "", text)
    while True:
        unwrapped = FOREIGN.sub(r"\1", WRAPPERS.sub(r"\1", text))
        if unwrapped == text:
            break
        text = unwrapped
    # a language name whose text could not be unwrapped is still not printed
    text = re.sub(r"\\foreignlanguage\{[^{}]*\}", "", text)
    text = SYMBOL_ACCENT.sub(_accented_letter, text)
    text = LETTER_ACCENT.sub(_accented_letter, text)
    text = re.sub(r"-{2,3}", "-", text)
    text = text.replace("~", " ")
    text = re.sub(r"(?<!\\)\$", "", text)
    text = re.sub(r"\\\\\*?", " ", text)             # line break
    text = re.sub(r"\\[,;:!]|\\ ", " ", text)        # explicit spacing commands
    text = re.sub(r"\\[-/]", "", text)               # hyphenation hint, italic correction
    text = re.sub(r"\\par\b\s*", "\n\n", text)       # explicit paragraph break
    # a citation prints as its number "[n]" and a cross-reference as a number,
    # not as the key in braces
    text = re.sub(r"\\(?:[A-Za-z]*cite)\*?(?:\[[^\]]*\])*\{[^}]*\}", "[1]", text)
    text = re.sub(r"\\(?:eq|page|auto)?ref\{[^}]*\}", "1", text)
    # any command left prints nothing; like TeX it swallows the spaces and one
    # line end after it, but not a blank line (the paragraph break stays)
    text = re.sub(r"\\[A-Za-z@]+\*?[ \t]*(?:\n[ \t]*(?=\S))?", "", text)
    text = re.sub(r"(?<!\\)[{}]", "", text)          # grouping braces are not printed
    text = re.sub(r"\\([%&_#$@{}])", r"\1", text)    # an escaped character prints itself
    # paragraph breaks (blank lines) are not counted; inside a paragraph every
    # run of white space prints as one space
    paragraphs = (re.sub(r"\s+", " ", p).strip() for p in re.split(r"\n\s*\n", text))
    return "".join(p for p in paragraphs if p)


if __name__ == "__main__":
    source = COMMENT.sub(r"\1", SRC.read_text(encoding="utf-8"))
    body = printable(source)
    count = len(body)
    if re.search(r"\\tbw\b", source) and count == 0:
        print("Hungarian summary: placeholder only; length check deferred "
              "(final requirement: 1500-2500 characters, at most 2500 with spaces "
              "and at least 1500 without).")
    else:
        bare = len(body.replace(" ", ""))
        ok = count <= 2500 and bare >= 1500
        print(f"{count} characters including spaces, {bare} without; "
              f"{'OK' if ok else 'OUT OF RANGE'} (at most 2500 with spaces, at least 1500 without)")
