"""Draws the pictures of the README: python3 docs/draw.py. Each one has a day and a night version.

Everything is plain SVG, so it stays sharp and small, and moves without a video. All movement shares one clock of 14 seconds,
which is why `python3 docs/draw.py 6.5 FOLDER` can write the pictures as they look after 6.5 seconds.
"""
import math
import random
import sys
from pathlib import Path

LOOP = 14
MONO = "ui-monospace, SFMono-Regular, Menlo, Consolas, 'Liberation Mono', monospace"
SANS = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif"
AT = float(sys.argv[1]) if len(sys.argv) > 1 else None


def n(value):
    return f"{value:.1f}".removesuffix(".0")


def tag(name, inside="", **attributes):
    text = "".join(f' {key.rstrip("_").replace("_", "-")}="{n(value) if isinstance(value, float) and abs(value) >= 2 else value}"' for key, value in attributes.items() if value is not None)
    return f"<{name}{text}>{inside}</{name}>" if inside else f"<{name}{text}/>"


def group(*parts, **attributes):
    return tag("g", "".join(parts), **attributes)


def put(x, y, *parts, turn=0, size=1, class_=None, style=None):
    """Parts at a place. The class sits on a group of its own, so that a movement starts from that place."""
    inside = "".join(parts)
    where = f"translate({n(x)} {n(y)})" + (f" rotate({n(turn)})" if turn else "") + (f" scale({size})" if size != 1 else "")
    return group(group(inside, class_=class_, style=style) if class_ else inside, transform=where)


def line(d, colour, width, **more):
    return tag("path", d=d, fill="none", stroke=colour, stroke_width=width, stroke_linecap=more.pop("cap", "round"), stroke_linejoin="round", **more)


def text(words, x, y, size, colour, weight=600, width=None, **more):
    return tag("text", words, x=n(x), y=n(y), font_size=size, font_weight=weight, fill=colour, textLength=n(width) if width else None, lengthAdjust="spacingAndGlyphs" if width else None, **more)


def fade(name, *stops, kind="linearGradient", **where):
    return tag(kind, "".join(tag("stop", offset=at, stop_color=colour, stop_opacity=o if o != 1 else None) for at, colour, o in stops), id=name, **where)


def act(name, frames, ease="linear", delay=""):
    """A movement on the shared clock. Frames: percent of the loop, or several with commas, to CSS."""
    start = f"calc(var(--t,0s) + {delay})" if delay else "var(--t,0s)"
    return f".{name}{{animation:{name} {LOOP}s {start} {ease} infinite}}@keyframes {name}{{" + "".join(",".join(f"{p}%" for p in str(at).split(",")) + f"{{{css}}}" for at, css in frames.items()) + "}\n"


def show(name, start, end, move="translateY(8px)", ease="linear"):
    """Appears at `start` percent and goes away at `end`."""
    return act(name, {f"0,{start}": f"opacity:0;transform:{move}", f"{start + 4},{end}": "opacity:1;transform:none", f"{end + 3},100": "opacity:0;transform:none"}, ease)


# The title: centre lines on a height of 98 for small letters.
LETTERS = {
    "B": (92, "M4-146V0H52C76 0 92-16 92-38C92-62 76-76 50-76H4M50-76C72-76 84-92 84-110C84-132 70-146 48-146H4"),
    "E": (82, "M82-146H4V0H82M4-76H72"),
    "T": (100, "M0-146H100M50-146V0"),
    "c": (84, "M84-76C76-90 62-98 46-98C20-98 0-78 0-49C0-20 20 0 46 0C62 0 76-8 84-22"),
    "d": (92, "M92-49C92-78 72-98 46-98C20-98 0-78 0-49C0-20 20 0 46 0C72 0 92-20 92-49M92-154V0"),
    "e": (90, "M3-51H90C90-80 70-98 46-98C20-98 0-78 0-49C0-18 20 0 48 0C66 0 80-8 88-23"),
    "h": (86, "M4-154V0M4-52C4-82 22-98 46-98C72-98 86-82 86-54V0"),
    "i": (8, "M4-98V0M4-137v.1"),
    "k": (74, "M4-154V0M68-98L6-40M28-60L74 0"),
    "n": (86, "M4-98V0M4-52C4-82 22-98 46-98C72-98 86-82 86-54V0"),
    "o": (92, "M46-98C72-98 92-78 92-49C92-20 72 0 46 0C20 0 0-20 0-49C0-78 20-98 46-98Z"),
    "r": (46, "M4-98V0M4-56C6-84 22-98 46-97"),
    "t": (54, "M24-138V-32C24-8 36 0 54-1M0-98H52"),
    "u": (86, "M4-98V-44C4-16 20 0 43 0C68 0 82-18 82-46M82-98V0"),
    "w": (124, "M0-98L30 0L62-92L94 0L124-98"),
}
WRITE = ".pen path{stroke-dasharray:1.02 1.02;" + ("" if AT is not None else "animation:write .55s calc(.25s + var(--n)*.2s) ease-in-out backwards") + "}@keyframes write{from{stroke-dashoffset:1.03;opacity:0}5%{opacity:1}to{stroke-dashoffset:0}}\n"


def title(word, x, y, scale, layers, gap=38, pen=36):
    """The word in layers of (dx, dy, width, colour, more). It appears as if somebody wrote it."""
    at, plain, pens = 0, "", ""
    for i, letter in enumerate(word):
        width, path = LETTERS[letter]
        plain += f'<path d="{path}" transform="translate({at} 0)"/>'
        pens += f'<path d="{path}" pathLength="1" transform="translate({at} 0)" style="--n:{i}"/>'
        at += width + gap
    ink = "".join(tag("use", href="#word", transform=f"translate({dx} {dy})", stroke=colour, stroke_width=width, **more) for dx, dy, width, colour, more in layers)
    mask = tag("mask", group(pens, class_="pen", stroke="#fff", stroke_width=pen, fill="none", stroke_linecap="round", stroke_linejoin="round"), id="pen", maskUnits="userSpaceOnUse", x=-90, y=-250, width=at + 150, height=350)
    return tag("defs", group(plain, id="word") + mask) + group(group(ink, mask="url(#pen)"), transform=f"translate({x} {y}) scale({scale})", fill="none", stroke_linecap="round", stroke_linejoin="round")


def stamp(words, width, colour="#d9482b", ink="#fff"):
    return tag("rect", x=n(-width / 2 - 22), y=-20, width=width + 44, height=40, rx=20, fill=colour) + text(words, -width / 2, 7, 20, ink, 700, width)


def note(words, c, dot=None, size=17):
    """A small card with a line of text, from its left end."""
    long, edge = len(words) * size * .6, 33 if dot else 17
    out = tag("rect", x=2.5, y=4, width=n(long + edge + 15), height=36, rx=18, fill=c["shadow"], opacity=round(c["shade"] * .7, 2)) + tag("rect", width=n(long + edge + 15), height=36, rx=18, fill=c["card"])
    return group(out, tag("circle", cx=19, cy=18, r=5.5, fill=dot) if dot else "", text(words, edge, 24, size, c["cardink"], 600, long), font_family=MONO)


def cursor(size=1.0):
    d = "M0 0V25L6.4 19.2L10.8 29L15.4 27L11.1 17.4H19.4Z"
    return group(tag("path", d=d, fill="#000", opacity=.28, transform="translate(2.5 3.5)"), tag("path", d=d, fill="#111", stroke="#fff", stroke_width=2, stroke_linejoin="round"), transform=f"scale({size})")


STILL = "@media (prefers-reduced-motion:reduce){*{animation-play-state:paused!important;animation-delay:-9s!important}}"


def svg(width, height, about, moves, defs, *parts):
    clock = f"svg{{--t:-{AT}s}} *{{animation-play-state:paused!important}}" if AT is not None else STILL
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width} {height}" role="img" font-family="{SANS}"><title>{about}</title><style>{moves}{clock}</style><defs>{defs}'
            f'<clipPath id="frame"><rect width="{width}" height="{height}" rx="22"/></clipPath></defs>' + group(*parts, clip_path="url(#frame)") + "</svg>\n")


def main(pictures, day, night, start):
    """`start`: scenes that begin with an empty stage, and the second at which something is already going on."""
    out = Path(sys.argv[2]) if len(sys.argv) > 2 else Path(__file__).parent
    for draw in pictures:
        for end, colours in {"": day, "-night": night}.items():
            begin = f"<style>svg{{--t:-{start.get(draw.__name__, 0) if AT is None else 0}s}}"
            (out / f"{draw.__name__}{end}.svg").write_text(draw(colours).replace("<style>", begin, 1))


DAY = dict(teal=("#2f7f8e", "#3f95a2", "#256b7b", "#57aab3"), gold="#e3bb4e", salmon="#f0c3a8", mint="#9fd3b4", cream="#fbf6ea", navy="#1d4a5c", seam="#123c4a", stitch="#f7efd9", sheet="#f5efe3", sheet2="#e6dcc8", fold="#cdbf a5".replace(" ", ""),
           pillow="#fffdf8", tick="#7fb0b8", shadow="#3a2f1c", shade=.26, ink="#ffffff", page="#fffdf6", pageink="#23323a", soft="#7d8b90", mark="#ffe27a", raw="#2b4a56", rawsoft="#b0772a", card="#fffdf6", cardink="#23323a", puff=.30, light="#fff3cf", pane=.0, night=0)
NIGHT = dict(teal=("#1c4a5a", "#245768", "#163d4c", "#2d6675"), gold="#b08a35", salmon="#a97e70", mint="#5b9080", cream="#a9b4bb", navy="#0f2c3b", seam="#061a24", stitch="#c9d6d8", sheet="#33475c", sheet2="#253649", fold="#1c2b3c",
             pillow="#56697f", tick="#7f97ac", shadow="#02070d", shade=.5, ink="#eef6f8", page="#cfd9dd", pageink="#122430", soft="#5a6d77", mark="#e8c85a", raw="#dcebf2", rawsoft="#f0bd6a", card="#0e1f2b", cardink="#eaf4f8", puff=.13, light="#bfe0ff", pane=.17, night=1)
GREEN, RED, BLUE = "#2f9a6a", "#d9553c", "#2f78c9"


def patch(c, x, y, w, h, colour, pattern=None, edge=True):
    """One piece of the quilt: cloth, a print, and the air inside."""
    at = dict(x=n(x), y=n(y), width=n(w), height=n(h))
    out = tag("rect", fill=colour, **at) + (tag("rect", fill=f"url(#{pattern})", **at) if pattern else "") + tag("rect", fill="url(#puff)", **at)
    if edge:
        out += line(f"M{n(x)} {n(y + h)}V{n(y)}H{n(x + w)}", "#fff", 2.4, opacity=.16, transform="translate(1.6 1.6)") + line(f"M{n(x)} {n(y)}H{n(x + w)}V{n(y + h)}H{n(x)}Z", c["seam"], 3.4, opacity=.62)
        out += line(f"M{n(x + 9)} {n(y + 9)}H{n(x + w - 9)}V{n(y + h - 9)}H{n(x + 9)}Z", c["stitch"], 2.1, stroke_dasharray="8 6.4", opacity=.72)
    return out


def prints(c):
    make = lambda name, size, inside, turn=0: tag("pattern", inside, id=name, width=size, height=size, patternUnits="userSpaceOnUse", patternTransform=f"rotate({turn})")
    feather = lambda x, y, t: group(line("M0 12C1 2 0-6-1-13", "#fff", 1.4) + line("M0 4L-5 0M0 4L5 0M0-1L-5-5M0-1L5-5M-1-6L-4-9M-1-6L4-9", "#fff", 1.2), transform=f"translate({x} {y}) rotate({t})")
    return (make("dots", 24, tag("circle", cx=6, cy=6, r=2.6, fill="#fff") + tag("circle", cx=18, cy=18, r=2.6, fill="#fff")).replace('id="dots"', 'id="dots" opacity=".3"') + make("stripes", 16, tag("rect", width=6, height=16, fill="#fff", opacity=.24), 45)
            + make("check", 30, tag("rect", width=15, height=30, fill="#fff", opacity=.2) + tag("rect", width=30, height=15, fill="#fff", opacity=.2)) + make("feathers", 52, group(feather(14, 16, 25), feather(39, 41, -30), opacity=.42))
            + make("lines", 11, tag("rect", width=2, height=11, fill="#fff", opacity=.25)) + make("waves", 28, line("M0 8Q7 0 14 8T28 8M0 22Q7 14 14 22T28 22", "#fff", 2, opacity=.26)))


def feather(size=1.0, colour="#fff", shade="#b9c9cc"):
    d = "M0 34C-3 22-16 14-15-4C-14-20-5-31 3-36C13-27 17-12 13 4C10 16 3 22 0 34Z"
    return group(tag("path", d=d, fill="#000", opacity=.14, transform="translate(5 8)"), tag("path", d=d, fill=colour), tag("path", d="M3-36C13-27 17-12 13 4C10 16 3 22 0 34C3 10 4-14 3-36Z", fill=shade, opacity=.55), line("M-1 46C1 24 4-6 3-30", shade, 1.8), line("M1 12L-9 4M2 2L-11-8M3-9L-8-19M1 14L9 5M2 3L12-7M3-8L10-17", shade, 1, opacity=.8), transform=f"scale({size})")


def duck(c):
    """The head from the app icon, asleep and with a nightcap. Its own numbers go from 0 to 1024."""
    white = "#fcfbf7" if not c["night"] else "#d3dde2"
    out = tag("path", fill=white, d="M296 1100C299 829 276 753 266 664L330 600L330 480L640 460L640 640C629 694 654 748 691 796L690 850L700 1100Z") + tag("path", fill="#f4d3bf", d="M420 1100C440 900 560 800 691 796C695 801 700 807 704 812C740 856 752 960 752 1100Z")
    out += tag("path", fill="#9fd3b4", d="M266 664C264 641 262 616 262 590C262 577 263 564 264 552L330 470L440 470L436 508C428 580 372 640 266 664Z") + tag("path", fill="#15212b", d="M264 552C278 393 382 286 506 286C600 286 652 340 700 402C716 440 690 500 640 540C520 474 380 470 264 552Z")
    out += tag("path", fill="#e3c65b", d="M548 420C600 388 668 384 706 408C748 462 800 498 846 536C876 562 866 606 824 612C750 622 690 612 634 636C640 560 612 490 548 420Z") + tag("path", fill="#c9a63f", d="M634 636C636 606 633 577 625 548C690 580 780 590 863 572C863 591 849 608 824 612C750 622 690 612 634 636Z")
    out += line("M478 430Q512 470 548 440", "#fcfbf7", 13)
    out += tag("path", d="M286 432C250 330 200 250 96 214C170 130 400 120 520 250C610 260 660 306 690 366C560 300 400 330 286 432Z", fill="#d9553c") + line("M210 300C260 220 330 190 420 196M150 232C200 176 280 156 350 160M262 372C320 290 420 250 540 262", "#fbf6ea", 24, cap="butt")
    out += line("M284 446C400 340 560 310 700 380", "#fbf6ea", 52) + line("M284 446C400 340 560 310 700 380", "#e5dcc6", 52, stroke_dasharray="3 22", cap="butt") + tag("circle", cx=92, cy=218, r=46, fill="#fbf6ea") + tag("circle", cx=104, cy=230, r=30, fill="#e5dcc6", opacity=.7)
    return out


def bed(c, width, height, about, moves, *parts):
    defs = prints(c) + fade("puff", (0, "#fff", c["puff"]), (.55, "#fff", c["puff"] * .2), (.8, c["seam"], .10), (1, c["seam"], .44), kind="radialGradient", cx=.42, cy=.38, r=.74)
    defs += fade("sheet", (0, c["sheet"], 1), (1, c["sheet2"], 1), x1=0, y1=0, x2=.6, y2=1) + fade("back", (0, c["seam"], .55), (.16, c["seam"], .12), (.5, "#fff", .22), (1, c["seam"], .16), x1=1, y1=1, x2=0, y2=0)
    return svg(width, height, about, moves, defs, tag("rect", width=width, height=height, fill="url(#sheet)"), *parts)


def creases(c, seed, box, count):
    rnd, (x0, y0, x1, y1), out = random.Random(seed), box, ""
    for _ in range(count):
        x, y, w = rnd.uniform(x0, x1), rnd.uniform(y0, y1), rnd.uniform(60, 190)
        d = f"M{n(x)} {n(y)}q{n(w * .5)} {n(rnd.uniform(-26, 26))} {n(w)} {n(rnd.uniform(-14, 30))}"
        out += line(d, c["fold"], rnd.choice((5, 8, 11)), opacity=.38) + line(d, "#fff", 3, opacity=.35 if not c["night"] else .06, transform="translate(-1 -5)")
    return out


def cushion(c, w, h, colour, stripes=True):
    a, b = w / 2, h / 2
    d = f"M{-a} {-b}C{-a * .5} {-b + 14} {a * .5} {-b + 14} {a} {-b}C{a - 13} {-b * .5} {a - 13} {b * .5} {a} {b}C{a * .5} {b - 14} {-a * .5} {b - 14} {-a} {b}C{-a + 13} {b * .5} {-a + 13} {-b * .5} {-a} {-b}Z"
    clip = f"p{int(w)}{int(h)}"
    rows = "".join(f"M{x} {-b - 5}Q{x + 10} 0 {x} {b + 5}" for x in range(int(-a) + 20, int(a), 24)) if stripes else ""
    return tag("clipPath", tag("path", d=d), id=clip) + tag("path", d=d, fill=c["shadow"], opacity=c["shade"], transform="translate(9 14)") + tag("path", d=d, fill=colour) + group(line(rows, c["tick"], 2.2, opacity=.5), tag("ellipse", rx=a * .75, ry=b * .7, cx=-10, cy=-12, fill="#fff", opacity=.35 if not c["night"] else .06), clip_path=f"url(#{clip})") + line(d, c["fold"], 3, opacity=.8)


def tickbox(x, y, c, on, name=None, size=20):
    box = tag("rect", x=x, y=y - size + 3, width=size, height=size, rx=5, fill=GREEN if on and not name else "none", stroke=GREEN if on and not name else c["soft"], stroke_width=2.4)
    tick = lambda **more: line(f"M{x + 4.5} {y - size / 2 + 3.5}L{x + size * .43} {y - size * .2 + 2}L{x + size - 4} {y - size + 9}", "#fff", 3, **more)
    return box + (group(tag("rect", x=x, y=y - size + 3, width=size, height=size, rx=5, fill=GREEN), tick(), class_=name) if name else tick() if on else "")


def pencil(c):
    out = tag("path", d="M850 520L906 498H1160V542H906Z", fill=c["shadow"], opacity=c["shade"], transform="translate(5 9)") + "".join(tag("rect", x=900, y=y, width=234, height=h, fill=colour) for y, h, colour in ((498, 15, "#f3cf5c"), (512, 16, "#e3b63c"), (527, 15, "#c9982a")))
    out += tag("path", d="M902 498C892 503 896 508 904 512.5C892 517 892 523 904 527.5C894 533 894 538 902 542L846 520Z", fill="#f0d6ae") + tag("path", d="M846 520L864 513V527Z", fill="#3b4650")
    out += tag("rect", x=1134, y=496, width=26, height=48, fill="#c6ced4") + line("M1141 497V543M1148 497V543M1155 497V543", "#8f9aa3", 2) + tag("path", d="M1160 497H1186C1204 497 1210 508 1210 520S1204 543 1186 543H1160Z", fill="#ef9d92")
    return out + line("M1106 510q6 6 0 12M1090 510q6 6 0 12", "#5a3d08", 2.8) + line("M1096 531q2 4 5 0", "#5a3d08", 2.4)


def hero(c):
    t0, t1, t2, t3 = c["teal"]
    g, s, m, w = c["gold"], c["salmon"], c["mint"], c["cream"]
    corner = (940, 740)
    grid = [[(t0, "dots"), (t2, None), (t0, "lines"), (t2, "waves"), (t1, None)],
            [(t2, None), (t0, None), (t2, None), (t0, "dots"), (t2, "lines")],
            [(t2, None), (t0, "waves"), (g, "feathers"), (t1, "check"), (s, "dots")],
            [(m, "check"), (t1, "dots"), (t2, "stripes"), (m, "feathers"), (w, None)]]
    quilt = "".join(patch(c, -85 + 205 * i, -20 + 187 * k, 205, 187 if k < 3 else 199, *cell) for k, row in enumerate(grid) for i, cell in enumerate(row))
    x, rows = 758, (594, 630, 666, 706)
    page = tag("rect", x=742, y=556, width=190, height=170, fill=c["page"], opacity=.9) + text("Packing list", x, 590, 27, c["pageink"], 750, 152, letter_spacing=-.4) + tickbox(x, 630, c, True) + text("Tent", x + 30, 630, 21, c["pageink"], 500) + tickbox(x, 666, c, True, "tick") + text("Map", x + 30, 666, 21, c["pageink"], 500)
    page += tag("rect", x=x - 5, y=685, width=132, height=28, rx=5, fill=c["mark"]) + text("Leave at 7", x + 2, 706, 21, "#23323a" if c["night"] else c["pageink"], 650, 116)
    raw = lambda y, sign, words, end="": tag("text", tag("tspan", sign.replace(" ", " "), fill=c["rawsoft"]) + words + tag("tspan", end or "​", fill=c["rawsoft"]), x=x - 6, y=y, font_size=21, font_weight=650, fill=c["raw"])
    under = tag("rect", x=500, y=300, width=470, height=440, fill="url(#sheet)") + creases(c, 8, (560, 480, 860, 720), 4) + tag("path", d="M940 330L530 740H560L940 360Z", fill=c["shadow"], opacity=c["shade"] * .5) + tag("rect", x=x + 32, y=648, width=16, height=24, rx=3, fill=c["mark"], opacity=.75 if not c["night"] else .35)
    under += pencil(c) + group(raw(rows[0], "# ", "Packing list"), raw(rows[1], "- [x] ", "Tent"), raw(rows[2], "- [x] ", "Map"), raw(rows[3], "==", "Leave at 7", "=="), font_family=MONO)
    fold = "M-410 0Q-196-190 0-410Q-14-250 -410-410Q-250-14 -410 0Z"
    flap = tag("path", d="M-410 0L0-410C-120-404-300-420-396-396C-420-300-404-120-410 0Z", fill=c["shadow"], opacity=c["shade"], transform="translate(-9 -5) scale(1.02)") + tag("path", d="M-410 0L0-410C-120-404-300-420-396-396C-420-300-404-120-410 0Z", fill=g) + tag("path", d="M-410 0L0-410C-120-404-300-420-396-396C-420-300-404-120-410 0Z", fill="url(#feathers)") + tag("path", d="M-410 0L0-410C-120-404-300-420-396-396C-420-300-404-120-410 0Z", fill="url(#back)")
    flap += line("M-18-398C-130-392-300-408-384-384C-408-300-392-130-398-18", c["stitch"], 2.4, stroke_dasharray="8 6.4", opacity=.8) + line("M0-410C-120-404-300-420-396-396C-420-300-404-120-410 0", c["navy"], 9)
    peel = {"0,17": "transform:scale(0);animation-timing-function:cubic-bezier(.2,.9,.3,1.06)", "27,69": "transform:scale(1);animation-timing-function:cubic-bezier(.6,0,.4,1)", "77,100": "transform:scale(0)"}
    moves = WRITE + act("peel", peel) + act("tick", {"0,8": "opacity:0;transform:scale(.4)", "10,97": "opacity:1;transform:none", "100": "opacity:0;transform:scale(.4)"}).replace(".tick{", ".tick{transform-origin:768px 659px;")
    moves += act("breath", {"0,28.6,57.2,85.8,100": "transform:none", "14.3,42.9,71.5,93": "transform:scale(1.018,1.03)"}, "ease-in-out") + act("head", {"0,28.6,57.2,85.8,100": "transform:none", "14.3,42.9,71.5,93": "transform:translate(3px,-3px) rotate(-1.1deg)"}, "ease-in-out")
    moves += act("z", {"0": "opacity:0;transform:translate(0,0) scale(.4)", "6": "opacity:.95", "20": "opacity:0;transform:translate(46px,-104px) scale(1.25)", "100": "opacity:0"}, delay="var(--n)*1.55s")
    moves += act("float", {"0": "transform:translate(0,-140px) rotate(-30deg)", "25": "transform:translate(70px,90px) rotate(24deg)", "50": "transform:translate(-26px,330px) rotate(-34deg)", "75": "transform:translate(64px,580px) rotate(20deg)", "100": "transform:translate(0,860px) rotate(-30deg)"}, "ease-in-out", "var(--n)*3.7s")
    moves += act("mouse", {"0,2": "opacity:0;transform:translate(120px,-90px)", "5,11": "opacity:1;transform:none", "16,100": "opacity:0;transform:translate(90px,40px)"}, "cubic-bezier(.3,0,.2,1)")
    puffy = [(5, 9, 33, c["shadow"], dict(opacity=.42)), (0, 0, 33, c["navy"], {}), (0, 0, 26, c["cream"] if not c["night"] else "#dfe9ec", {}), (1.5, 3.5, 17, "#d9cdb2" if not c["night"] else "#a9bcc4", dict(opacity=.55)), (-2, -3, 13, "#fff", dict(opacity=.9)), (0, 0, 2.2, c["teal"][0], dict(stroke_dasharray="8 7", opacity=.75))]
    zs = "".join(put(1150, 412, text("z", 0, 0, 40 + 6 * i, c["teal"][0] if not c["night"] else "#cfe8f2", 800), class_="z", style=f"--n:{i}") for i in range(3))
    panes = "".join(tag("path", d=d, fill=c["light"], opacity=c["pane"]) for d in ("M150-20H420L620 330H350Z", "M440-20H710L910 330H640Z", "M362 350H632L832 700H562Z", "M652 350H922L1122 700H852Z")) if c["pane"] else ""
    parts = [creases(c, 3, (960, 560, 1140, 700), 5), put(1196, 520, cushion(c, 104, 124, c["pillow"], False), turn=4), put(1122, 222, cushion(c, 292, 416, c["pillow"]), turn=3), pencil(c),
             put(1082, 232, group(group(duck(c), transform="rotate(80) scale(.36) translate(-512 -560)"), class_="head")), zs,
             tag("path", d="M-20-20H944C934 160 952 330 942 480S944 660 940 760H-20Z", fill=c["shadow"], opacity=c["shade"], transform="translate(13 5)"),
             tag("clipPath", tag("path", d="M-20-20H944C934 160 952 330 942 480S944 660 940 760H-20Z"), id="quilt"),
             group(quilt, page, tag("ellipse", cx=900, cy=250, rx=150, ry=190, fill="url(#body)", class_="breath"), line("M944-20C934 160 952 330 942 480S944 660 940 760", c["gold"], 26) + line("M931-20C921 160 939 330 929 480S931 660 927 760", c["seam"], 2.4, opacity=.5), clip_path="url(#quilt)"),
             fade("body", (0, "#fff", .26), (.6, "#fff", .06), (1, "#fff", 0), kind="radialGradient"),
             title("Eiderdown", 74, 196, .735, puffy, 38, 44), *(text(words, 74, y, 35, c["ink"], 650, letter_spacing=-.4, stroke=c["navy"], stroke_width=7, stroke_linejoin="round", paint_order="stroke") for words, y in (("Write in the finished page.", 268), ("Your file stays plain text.", 312))),
             tag("mask", group(group(tag("path", d="M-410 0L0-410H24V0Z", fill="#fff"), class_="peel"), transform="translate(940 740)"), id="corner", maskUnits="userSpaceOnUse", x=500, y=300, width=470, height=445), group(under, mask="url(#corner)"), put(*corner, flap, class_="peel"),
             panes, "".join(put(x, y, feather(z), class_="float", style=f"--n:{i}") for i, (x, y, z) in enumerate(((560, 0, .8), (1230, 0, .62), (300, 0, .55), (1010, 0, .7)))), put(774, 664, cursor(1.15), class_="mouse")]
    return bed(c, 1280, 720, "An eider duck sleeps in a nightcap under a patchwork quilt. One patch is a finished page, a packing list with check marks. The corner of the quilt folds back, and under it is the same list as plain text.", moves, *parts)


def tile(c, seed, about, moves, *parts, box=(66, 44, 488, 252)):
    """A page sewn onto the quilt, seen from close by."""
    rnd, prints_ = random.Random(seed), ("dots", "lines", "waves", "check", "stripes", "feathers", None)
    colours = [*c["teal"], *c["teal"], c["gold"], c["salmon"], c["mint"]]
    cells, last = "", None
    for k in range(3):
        for i in range(5):
            last = rnd.choice([x for x in colours if x != last])
            cells += patch(c, 124 * i, 113.4 * k, 124, 113.4, last, rnd.choice(prints_))
    x, y, w, h = box
    page = tag("rect", x=x + 5, y=y + 8, width=w, height=h, rx=12, fill=c["shadow"], opacity=c["shade"] * 1.3) + tag("rect", x=x, y=y, width=w, height=h, rx=12, fill=c["page"]) + tag("rect", x=x + 8, y=y + 8, width=w - 16, height=h - 16, rx=7, fill="none", stroke=c["teal"][0], stroke_width=2.2, stroke_dasharray="8 6.4", opacity=.55)
    return bed(c, 620, 340, about, moves, cells, page, *parts)


def write(c):
    """Click into a word and its Markdown appears."""
    k, soft = c["pageink"], c["rawsoft"]
    open_ = lambda name, far: act(name, {"0,22": "transform:none;animation-timing-function:cubic-bezier(.2,.8,.3,1)", "25,66": f"transform:translateX({far}px);animation-timing-function:cubic-bezier(.2,.8,.3,1)", "69,100": "transform:none"})
    moves = open_("one", 30) + open_("two", 60) + act("stars", {"0,22": "opacity:0", "25,66": "opacity:1", "68,100": "opacity:0"}) + act("caret", {"0,22": "opacity:0", "22.1,28": "opacity:1", "28.1,31": "opacity:0", "31.1,38": "opacity:1", "38.1,41": "opacity:0", "41.1,48": "opacity:1", "48.1,51": "opacity:0", "51.1,58": "opacity:1", "58.1,61": "opacity:0", "61.1,66": "opacity:1", "66.1,100": "opacity:0"})
    moves += act("mouse", {"0,8": "transform:translate(170px,96px);animation-timing-function:cubic-bezier(.3,0,.2,1)", "20,52": "transform:none;animation-timing-function:cubic-bezier(.3,0,.2,1)", "64,100": "transform:translate(170px,96px)"})
    stars = lambda x, class_: group(text("**", x, 186, 34, soft, 750, 26), class_=class_)
    return tile(c, 4, "A page with the sentence: Bring the warm socks. A click into the bold word, and the two stars on each side of it appear. The mouse leaves, and they are gone.", moves,
        text("Winter trip", 104, 118, 38, k, 780, 196), text("Bring the", 104, 184, 32, k, 450, 138), stars(252, "stars"), group(text("warm", 252, 184, 32, k, 800, 86), line("M296 156V192", c["teal"][0], 2.6, class_="caret"), class_="one"), group(text("**", 341, 186, 34, soft, 750, 26), class_="stars", transform="translate(30 0)"), group(text("socks.", 349, 184, 32, k, 450, 90), class_="two"),
        line("M104 224H470M104 250H390", c["soft"], 9, opacity=.28), put(300, 188, cursor(1.2), class_="mouse"))


def changed(c):
    """Another program changes the file: see it, keep it or undo it."""
    k = c["pageink"]
    moves = act("gone", {"0,16": "opacity:0", "18,56": "opacity:1", "58,100": "opacity:0"}) + act("fresh", {"0,18": "opacity:0;transform:translateY(-12px);animation-timing-function:cubic-bezier(.2,1.2,.4,1)", "22,56": "opacity:1;transform:none;animation-timing-function:ease-in-out", "61,95": "opacity:1;transform:translateY(-40px)", "98,100": "opacity:0;transform:translateY(-40px)"})
    moves += act("green", {"0,56": "opacity:1", "61,100": "opacity:0"}) + act("old", {"0,54": "opacity:1", "57,96": "opacity:0", "99,100": "opacity:1"}) + act("down", {"0,16": "transform:none;animation-timing-function:ease-in-out", "21,56": "transform:translateY(40px);animation-timing-function:ease-in-out", "61,100": "transform:none"})
    moves += show("bar", 26, 53) + show("who", 8, 53) + act("mouse", {"0,34": "transform:translate(60px,70px);animation-timing-function:cubic-bezier(.3,0,.2,1)", "46,58": "transform:none;animation-timing-function:cubic-bezier(.3,0,.2,1)", "70,100": "transform:translate(60px,70px)"}) + act("press", {"0,50": "transform:none", 51.5: "transform:scale(.88)", "53,100": "transform:none"})
    button = lambda x, words, w, colour, ink: put(x, 0, tag("rect", x=-w / 2, y=-17, width=w, height=34, rx=9, fill=colour) + text(words, -w / 2 + 14, 6, 17, ink, 700, w - 28))
    return tile(c, 11, "A line in a page is replaced from outside: the old one struck out in red, the new one in green. A click on Keep, and only the new line is left.", moves,
        text("Winter trip", 104, 112, 34, k, 780, 176), group(tag("rect", x=98, y=134, width=226, height=34, rx=7, fill=RED, fill_opacity=.2, class_="gone") + text("Train at 7:40, platform 2", 106, 158, 20, k, 480, 210) + line("M104 152H318", RED, 2.6, class_="gone"), class_="old"),
        group(tag("rect", x=98, y=174, width=226, height=34, rx=7, fill=GREEN, fill_opacity=.24, class_="green") + text("Train at 8:10, platform 5", 106, 198, 20, k, 560, 210), class_="fresh"), group(text("Tickets are in the red bag", 106, 198, 20, k, 480, 220), class_="down"),
        line("M104 262H420", c["soft"], 9, opacity=.28), put(352, 66, note("changed by a script", c, c["gold"], 14), class_="who"), put(0, 172, group(put(392, 0, group(button(0, "Keep", 74, GREEN, "#fff"), class_="press")), button(482, "Undo", 76, c["sheet2"] if not c["night"] else "#8fa0a8", "#23323a")), class_="bar"), put(402, 180, cursor(1.15), class_="mouse"))


def cite(c):
    """A key from the .bib file becomes a citation, and the list of references writes itself."""
    k, soft = c["pageink"], c["rawsoft"]
    moves = act("key", {"0,34": "opacity:1", "37,94": "opacity:0", "98,100": "opacity:1"}) + act("set", {"0,36": "opacity:0", "40,94": "opacity:1", "97,100": "opacity:0"}) + act("ref", {"0,46": "opacity:0;transform:translateY(16px);animation-timing-function:cubic-bezier(.2,1.1,.4,1)", "53,94": "opacity:1;transform:none", "97,100": "opacity:0;transform:none"})
    moves += act("type", {"0,8": "transform:scaleX(0)", "28,96": "transform:none", "98,100": "transform:scaleX(0)"}, "steps(12)")
    reveal = tag("clipPath", tag("rect", x=336, y=90, width=190, height=60, class_="type", style="transform-origin:336px 120px"), id="typed")
    return tile(c, 23, "The key of a book is typed after a sentence. It turns into a citation, and the book appears in the list of references.", moves, reveal,
        text("Finches differ from isle", 104, 90, 21, k, 480, 226), text("to isle, as he noted", 104, 124, 21, k, 480, 194), group(group(text("[@darwin1859]", 312, 124, 19, soft, 700, 146, font_family=MONO), class_="key"), text("(Darwin, 1859).", 306, 124, 21, k, 560, 148, class_="set")),
        line("M104 160H516", c["soft"], 2, opacity=.4), text("References", 104, 196, 24, k, 780, 128),
        group(tag("rect", x=96, y=208, width=428, height=66, rx=9, fill=c["mark"], opacity=.38) + text("Darwin, C. (1859).", 106, 234, 19, k, 500, 156) + text("On the origin of", 270, 234, 19, k, 560, 140, font_style="italic") + text("species.", 132, 261, 19, k, 560, 70, font_style="italic") + text("John Murray.", 210, 261, 19, k, 500, 112), class_="ref"))


def export(c):
    """The same page as PDF, Word and web page."""
    out = lambda name, x, y, turn, at: act(name, {f"0,{at}": "transform:none;animation-timing-function:cubic-bezier(.2,1.15,.4,1)", f"{at + 8},84": f"transform:translate({x}px,{y}px) rotate({turn}deg);animation-timing-function:cubic-bezier(.5,0,.6,1)", "91,100": "transform:none"})
    moves = out("pdf", 206, -74, -9, 10) + out("doc", 318, -10, 5, 20) + out("web", 214, 70, 8, 30)
    def sheet(words, colour, w):
        lines = line("M-46-34H30M-46-18H46M-46-2H40M-46 14H46", "#b9b2a2", 5)
        return tag("rect", x=-58, y=-66, width=126, height=148, rx=7, fill=c["shadow"], opacity=c["shade"], transform="translate(5 8)") + tag("rect", x=-62, y=-70, width=126, height=148, rx=7, fill="#fffdf8" if not c["night"] else "#dbe4e8") + line("M-46-50H6", "#3b4a52", 8) + lines + tag("rect", x=n(-w / 2 - 10), y=36, width=w + 20, height=30, rx=8, fill=colour) + text(words, -w / 2, 57, 18, "#fff", 800, w)
    quilt = "".join(patch(c, 113.4 * i - 60, 113.4 * k, 113.4, 113.4, colour, name) for k, row in enumerate((((c["teal"][0], "dots"), (c["gold"], "feathers"), (c["teal"][2], "lines")), ((c["mint"], "check"), (c["teal"][1], None), (c["salmon"], "dots")), ((c["teal"][2], "waves"), (c["teal"][3], "stripes"), (c["teal"][0], None)))) for i, (colour, name) in enumerate(row))
    k = c["pageink"]
    page = tag("rect", x=44, y=66, width=196, height=206, rx=11, fill=c["shadow"], opacity=c["shade"], transform="translate(4 7)") + tag("rect", x=44, y=66, width=196, height=206, rx=11, fill=c["page"]) + tag("rect", x=52, y=74, width=180, height=190, rx=6, fill="none", stroke=c["teal"][0], stroke_width=2.2, stroke_dasharray="8 6.4", opacity=.55)
    page += text("Winter trip", 70, 118, 26, k, 780, 134) + tickbox(70, 156, c, True) + text("Socks", 100, 156, 19, k, 500, 52) + tickbox(70, 188, c, False) + text("Tickets", 100, 188, 19, k, 500, 62) + line("M72 214H206M72 236H170", c["soft"], 8, opacity=.28)
    return bed(c, 620, 340, "A page on the quilt. Three papers slide out from under it: PDF, Word and HTML.", moves, creases(c, 6, (330, 20, 520, 320), 6), put(196, 168, group(sheet("HTML", "#c58a1c", 50), class_="web")), put(196, 168, group(sheet("Word", "#2f6bc0", 48), class_="doc")), put(196, 168, group(sheet("PDF", RED, 36), class_="pdf")),
        tag("path", d="M-20-20H280V360H-20Z", fill=c["shadow"], opacity=c["shade"], transform="translate(9 5)"), quilt, line("M280-20V360", c["gold"], 15), line("M274-20V360", c["seam"], 2, opacity=.5), page)


PICTURES = [hero, write, changed, cite, export]
START = {'export': 2.6}

if __name__ == "__main__":
    main(PICTURES, DAY, NIGHT, START)
