#!/usr/bin/env python3
"""Native Qt 6 desktop host for the Blood workstation. Fictional records only.

The host knows the rendering and input protocol, not the encounter schema.
It does not load the archived web application or connect to a network.
"""
from __future__ import annotations

import argparse
import ctypes as C
from functools import lru_cache
import json
import os
from pathlib import Path
import sys
import time

from PySide6.QtCore import (
    QDateTime, QUrl, QEvent, QIODevice, QLockFile, QMarginsF, QPointF, QRectF, QSaveFile,
    QStandardPaths, Qt, QTimer, Signal,
)
from PySide6.QtGui import (
    QDesktopServices, QIcon, QPixmap, QColor, QFont, QFontDatabase, QFontMetricsF, QLinearGradient, QPageLayout,
    QPageSize, QPainter, QPainterPath, QPalette, QPdfWriter, QPen, QPolygonF, QTextDocument,
)
from PySide6.QtWidgets import (
    QDialog, QDialogButtonBox, QDateTimeEdit, QVBoxLayout, QApplication, QFileDialog, QInputDialog, QMainWindow, QMessageBox,
    QScrollArea, QScroller, QWidget,
)

BUILD = Path(__file__).resolve().parents[1] / "build"
PAPER = "#F1F5F7"
INK = "#152F42"
MUTED = "#536976"
BORDER = "#D5E0E6"
LIMIT = 64 * 1024 * 1024


class Blood:
    """Only call the shared library on the UI thread. The input stays constant on retries."""
    def __init__(self, build=BUILD):
        suffix = {"darwin": ".dylib", "win32": ".dll"}.get(sys.platform, ".so")
        path = build / ("station" + suffix)
        if not path.is_file():
            raise FileNotFoundError(f"Build the native library first. Missing {path}")
        self.lib = C.CDLL(str(path))
        self.step = self.lib.station_step
        self.step.argtypes = [C.c_char_p, C.c_size_t, C.c_void_p, C.c_size_t]
        self.step.restype = C.c_uint32
        self.output = C.create_string_buffer(256 * 1024)

    def __call__(self, request):
        raw = json.dumps(request, ensure_ascii=False, separators=(",", ":")).encode()
        if len(raw) > LIMIT:
            raise ValueError("Request exceeds the desktop size limit.")
        for _ in range(2):
            need = self.step(raw, len(raw), self.output, len(self.output))
            if not need:
                raise RuntimeError("The Blood engine refused this request. Stored data is unchanged.")
            if need > LIMIT:
                raise ValueError("Response exceeds the desktop size limit.")
            if need <= len(self.output):
                return json.loads(self.output[:need])
            self.output = C.create_string_buffer(need)
        raise RuntimeError("Unexpected response size from Blood.")


def read_file(path):
    if path.stat().st_size > LIMIT:
        raise ValueError("File exceeds the desktop size limit.")
    return path.read_text(encoding="utf-8")


def save_file(path, content, pdf=False):
    """A failed write never replaces an existing session or export."""
    target = QSaveFile(str(path))
    if not target.open(QIODevice.OpenModeFlag.WriteOnly):
        raise OSError(target.errorString())
    try:
        if pdf:
            write_pdf(target, content)
        else:
            data = content.encode("utf-8")
            if target.write(data) != len(data):
                raise OSError(target.errorString())
        if not target.commit():
            raise OSError(target.errorString())
    except Exception:
        if target.isOpen():
            target.cancelWriting()
        raise


def write_pdf(target, content):
    writer = QPdfWriter(target)
    writer.setTitle("Blood • Fictional case")
    writer.setPageSize(QPageSize(QPageSize.PageSizeId.Letter))
    writer.setPageMargins(QMarginsF(16, 17, 16, 17), QPageLayout.Unit.Millimeter)
    doc = QTextDocument()
    doc.setDefaultFont(QFont(QApplication.font().family(), 10))
    doc.setPlainText(content)
    doc.print_(writer)


class Session:
    """Opaque application state. Temporary and screenshot sessions never touch autosaves."""
    def __init__(self, engine, data_dir=None, assets_path=BUILD / "assets.json"):
        self.engine = engine
        self.assets_path = assets_path
        self.assets = None
        self.state = ""
        self.path = None
        self.resource = ""
        self.payload = ""
        if data_dir is not None:
            data_dir.mkdir(mode=0o700, parents=True, exist_ok=True)
            self.lock = QLockFile(str(data_dir / "session.lock"))
            if not self.lock.tryLock(0):
                raise OSError("This workspace is already in use or the data directory is read-only.")
            self.path = data_dir / "session.json"
            if self.path.exists():
                self.state = read_file(self.path)
                if not self.state.strip():
                    raise ValueError("Empty session. Preserve a copy and use a fresh --data-dir.")

    def frame(self, width, act="", value="", index=0):
        request = dict(state=self.state, act=act, value=value, index=index,
                       now=time.time_ns() // 1_000_000, width=max(360, min(1440, int(width))),
                       resource=self.resource, payload=self.payload)
        # A resource request acknowledges the action. Never replay a mutation.
        keep = {}
        for _ in range(4):
            result = self.engine(request)
            if not isinstance(result, dict) or not isinstance(result.get("state"), str):
                raise ValueError("Invalid Blood response. Session has not been saved.")
            for key in ("notice", "reset", "export_name", "content"):
                if result.get(key):
                    keep[key] = result[key]
            resource = result.get("resource", "")
            if not resource or resource == request["resource"]:
                break
            if self.assets is None:
                self.assets = json.loads(read_file(self.assets_path))
            payload = self.assets.get(resource)
            if not isinstance(payload, str):
                raise ValueError(f"Missing resource {resource}. Rebuild the reference pack.")
            request.update(state=result["state"], act="", value="", index=0,
                           resource=resource, payload=payload)
        else:
            raise RuntimeError("The requested resource did not resolve.")
        if (not result["state"] or not isinstance(result.get("nodes"), list)
                or not isinstance(result.get("height"), int)):
            raise ValueError("Incomplete frame. Stored data is unchanged.")
        result.update(keep)
        if self.state != result["state"]:
            if self.path:
                raw = result["state"]
                if '"latitude"' in raw:
                    disk = json.loads(raw)
                    if "guide" in disk:
                        guide = disk["guide"]
                        guide["latitude"] = guide["longitude"] = guide["glucose"] = ""
                        guide.pop("review", None)
                        raw = json.dumps(disk, ensure_ascii=False, separators=(",", ":"))
                save_file(self.path, raw)
            self.state = result["state"]
        # Stop carrying potentially large packs (especially the ICD index)
        # once the active page no longer requests one.
        self.resource = result.get("resource", "")
        self.payload = request["payload"] if self.resource else ""
        return result

    def tick(self, width):
        # Only ask for changing text. The Blood engine always draws the header,
        # even if a collection needs another round trip. Do not reload complete
        # reference data, rewrite state or repeat an export on a clock tick.
        request = dict(state=self.state, act="", value="", index=0,
                       now=time.time_ns() // 1_000_000, width=width, resource="", payload="")
        frame = self.engine(request)
        if not frame or not frame.get("nodes"):
            raise ValueError("Missing timer frame.")
        return frame["nodes"]


@lru_cache(maxsize=1)
def family():
    available = set(QFontDatabase.families())
    for name in ("Inter", "SF Pro Text", "Segoe UI", "IBM Plex Sans", "Noto Sans"):
        if name in available:
            return name
    return QApplication.font().family()


@lru_cache(maxsize=128)
def face(size, weight):
    font = QFont(family())
    font.setPixelSize(max(1, round(size)))
    font.setWeight(QFont.Weight(min(900, max(100, int(weight)))))
    return font


def rect(node):
    return QRectF(node["x"], node["y"], node["w"], node["h"])


def polygon(node):
    points = node.get("points", [])
    return QPolygonF([QPointF(x, y) for x, y in zip(points[::2], points[1::2])])


def label(p, box, text, color, size, weight=400, center=False):
    if box.width() <= 0:
        return
    f = face(size or 14, weight or 400)
    p.setFont(f)
    p.setPen(QColor(color or INK))
    flags = Qt.AlignmentFlag.AlignVCenter | (Qt.AlignmentFlag.AlignHCenter if center else Qt.AlignmentFlag.AlignLeft)
    text = " ".join(text.splitlines())
    clipped = QFontMetricsF(f).elidedText(text, Qt.TextElideMode.ElideRight, box.width())
    p.drawText(box, int(flags) | int(Qt.TextFlag.TextSingleLine), clipped)


def rounded(p, box, fill, radius, border=""):
    p.setPen(QPen(QColor(border), 1) if border else Qt.PenStyle.NoPen)
    p.setBrush(QColor(fill) if fill else Qt.BrushStyle.NoBrush)
    p.drawRoundedRect(box, radius, radius)


def chevron(p, x, y):
    p.setPen(QPen(QColor("#77909F"), 1.7, Qt.PenStyle.SolidLine, Qt.PenCapStyle.RoundCap))
    p.drawLine(QPointF(x - 3, y - 4), QPointF(x + 1, y))
    p.drawLine(QPointF(x + 1, y), QPointF(x - 3, y + 4))


def plot(p, box, samples, color):
    if not samples:
        return
    ink = QColor(color or "#08817E")
    last = len(samples) - 1
    line = QPainterPath()
    for i, sample in enumerate(samples):
        x = box.left() + box.width() * (i / last if last else 0.5)
        y = box.bottom() - box.height() * min(1.0, max(0.0, sample))
        if not i:
            line.moveTo(x, y)
        else:
            line.lineTo(x, y)
    if last:
        area = QPainterPath(line)
        area.lineTo(box.bottomRight())
        area.lineTo(box.bottomLeft())
        area.closeSubpath()
        fade = QLinearGradient(box.topLeft(), box.bottomLeft())
        tint = QColor(ink)
        tint.setAlpha(42)
        fade.setColorAt(0, tint)
        tint.setAlpha(0)
        fade.setColorAt(1, tint)
        p.fillPath(area, fade)
        p.strokePath(line, QPen(ink, 2.1, Qt.PenStyle.SolidLine, Qt.PenCapStyle.RoundCap,
                               Qt.PenJoinStyle.RoundJoin))
    p.setPen(QPen(QColor("white"), 1.5))
    p.setBrush(ink)
    p.drawEllipse(QPointF(x, y), 4, 4)


@lru_cache(maxsize=1)
def blood_mark():
    return QPixmap(str(Path(__file__).with_name("blood-192.png")))


def paint_node(p, n, hovered=False, focus=False):
    b = rect(n)
    x, y, w, h = b.getRect()
    kind, fill, fg = n["k"], n.get("fill"), n.get("color")
    size, weight = n.get("size") or 14, n.get("weight") or 400
    text, sub = n.get("text", ""), n.get("sub", "")
    night = fill == "#1D3040"
    muted = "#B1C6D4" if night else MUTED
    if kind == "box":
        rounded(p, b, fill, n.get("size", 0))
    elif kind == "line":
        p.fillRect(b, QColor(fill or fg or BORDER))
    elif kind == "status":
        label(p, b, "Settings", fg, 13, 650, True)
    elif kind == "brand":
        p.save()
        clip = QPainterPath()
        clip.addRoundedRect(b, 12, 12)
        p.setClipPath(clip)
        p.setRenderHint(QPainter.RenderHint.SmoothPixmapTransform)
        p.drawPixmap(b.toRect(), blood_mark())
        p.restore()
    elif kind == "dot":
        p.setPen(Qt.PenStyle.NoPen)
        p.setBrush(QColor(fill or fg or MUTED))
        p.drawEllipse(b)
    elif kind == "series":
        pts = n["points"]
        data = [QPointF(x + w * a, y + h * (1-b)) for a, b in zip(pts[::2], pts[1::2])]
        p.setPen(QPen(QColor(fg), 2.5))
        p.drawPolyline(QPolygonF(data))
        p.setBrush(QColor(fg))
        for point in data:
            p.drawEllipse(point, 2.5, 2.5)
    elif kind == "poly":
        outline = "#139A88" if hovered or focus else fg
        p.setPen(QPen(QColor(outline), 3 if hovered or focus else 1.5,
                      Qt.PenStyle.SolidLine, Qt.PenCapStyle.RoundCap, Qt.PenJoinStyle.RoundJoin))
        p.setBrush(QColor(fill) if fill else Qt.BrushStyle.NoBrush)
        p.drawPolygon(polygon(n))
        return
    elif kind == "text":
        label(p, b, text, fg, size, weight)
    elif kind == "button":
        rounded(p, b, fill, 8)
        label(p, b.adjusted(5, 0, -5, 0), text, fg, size, n.get("weight") or 650, True)
    elif kind == "field":
        rounded(p, b.adjusted(.5, .5, -.5, -.5), fill or "#FFFFFF", 9, "#456071" if night else BORDER)
        inset = 40 if n.get("opts") else 24
        label(p, QRectF(x + 12, y + 4, w - inset, 24), sub, muted, 12, 600)
        label(p, QRectF(x + 12, y + 29, w - inset, 25), text or "—", (fg or INK) if text else muted, 15, 500)
        if n.get("opts"):
            chevron(p, b.right() - 16, b.center().y())
    elif kind in ("row", "event"):
        rounded(p, b, fill, 9)
        gutter = 42 if n.get("act") else 28
        inset = 16
        if kind == "event" and "     " in text:
            timestamp, text = text.split("     ", 1)
            label(p, QRectF(x + 12, y, 77, h), timestamp, muted, 13, 600)
            p.fillRect(QRectF(x + 85, y + 9, 1, h - 18), QColor("#456071" if night else BORDER))
            inset = 98
            gutter += inset - 16
        label(p, QRectF(x + inset, y + h / 2 - 23, w - gutter, 24), text, fg, 15, 600)
        label(p, QRectF(x + inset, y + h / 2 + 1, w - gutter, 21), sub, muted, 13, 400)
        if n.get("act"):
            chevron(p, b.right() - 16, b.center().y())
    elif kind == "nav":
        rounded(p, b, fill, 8)
        if weight >= 700:
            rounded(p, QRectF(x + 6, y + 8, 3, h - 16), fg, 1.5)
        label(p, QRectF(x + 18, y, w - 25, h), text, fg, size, weight)
    elif kind == "dock":
        p.fillRect(b, QColor(fill))
        selected = fill in ("#205347", "#17483F")
        if selected:
            rounded(p, QRectF(x + w / 4, y + 6, w / 2, 3), fg, 1.5)
        label(p, b.adjusted(3, 0, -3, 0), text, fg, 12, 700 if selected else 550, True)
    elif kind == "plot":
        plot(p, b, n.get("points", []), fg or fill)
    elif kind == "body":
        # Preserve the engine's line breaks, fitting a long line across platforms.
        f = face(size, weight)
        lines = text.split("\n")
        metrics = QFontMetricsF(f)
        longest = max((metrics.horizontalAdvance(line) for line in lines), default=0)
        p.save()
        p.setClipRect(b, Qt.ClipOperation.IntersectClip)
        p.translate(x, y)
        p.scale(min(1.0, w / max(1.0, longest)), 1)
        p.setPen(QColor(fg or INK))
        p.setFont(f)
        for line_number, line in enumerate(lines):
            p.drawText(QPointF(0, line_number * 22 + 11 + (metrics.ascent() - metrics.descent()) / 2), line)
        p.restore()
    if hovered or focus:
        rounded(p, b.adjusted(1, 1, -1, -1), "", 8, "#129D98" if focus else "#6BBDBA")


class Canvas(QWidget):
    activated = Signal(dict)
    reveal = Signal(int, int)

    def __init__(self):
        super().__init__()
        self.nodes = []
        self.fixed = set()
        self.paint_order = []
        self.section = ""
        self.capturing = False
        self.hovered = self.pressed = self.focused = -1
        self.setFocusPolicy(Qt.FocusPolicy.StrongFocus)
        self.setMouseTracking(True)
        self.setAttribute(Qt.WidgetAttribute.WA_OpaquePaintEvent)
        self.setAccessibleName("Blood simulation")

    def show_frame(self, frame, width, height):
        prev = self.nodes[self.focused].get("act") if self.focused >= 0 else None
        self.nodes = frame["nodes"]
        self.section = frame.get("section", "")
        has_bar = any(n["k"] == "box" and n["y"] == 0 and n["h"] == 64
                      and n["w"] == width for n in self.nodes)
        self.fixed = {i for i, n in enumerate(self.nodes)
                      if n["k"] == "dock" or (has_bar and n["y"] + n["h"] <= 64)}
        self.paint_order = [i for i in range(len(self.nodes)) if i not in self.fixed] + sorted(self.fixed)
        self.focused = next((i for i, n in enumerate(self.nodes)
                             if prev and n.get("act") == prev), -1)
        self.pressed = self.hovered = -1
        self.resize(width, max(frame["height"], height))
        self.update()

    def capture(self):
        # A full-document snapshot places the dock after the last control.
        self.capturing = True
        try:
            return self.grab()
        finally:
            self.capturing = False

    def placed(self, index):
        node = self.nodes[index]
        if self.capturing or index not in self.fixed or self.parentWidget() is None:
            return node
        top = max(0, -self.y())
        y = (top + self.parentWidget().height() - node["h"] if node["k"] == "dock"
             else top + node["y"])
        return dict(node, y=y)

    def scrolled(self, _position):
        # Qt otherwise reuses pixels at the previous scroll position.
        self.hovered = self.pressed = -1
        if self.fixed:
            self.update()

    def patch_clock(self, nodes, header_only):
        def key(n):
            return n["k"], n["x"], n["y"], n["w"], n["h"]
        changed = {key(n): n for n in nodes
                   if n["k"] in ("text", "body") and (not header_only or n["y"] < 64)}
        for i, old in enumerate(self.nodes):
            if old["k"] not in ("text", "body"):
                continue
            new = changed.get(key(old))
            if new is not None and new != old:
                self.nodes[i] = new
                self.update(rect(self.placed(i)).toAlignedRect())

    def paintEvent(self, event):
        painter = QPainter(self)
        try:
            paper = self.nodes[0].get("fill") if self.nodes else ""
            painter.fillRect(event.rect(), QColor(paper if paper == "#101C27" else PAPER))
            painter.setRenderHints(QPainter.RenderHint.Antialiasing | QPainter.RenderHint.TextAntialiasing)
            clip = QRectF(event.rect())
            for index in self.paint_order:
                node = self.placed(index)
                if rect(node).adjusted(-5, -5, 5, 5).intersects(clip):
                    paint_node(painter, node, index == self.hovered, index == self.focused and self.hasFocus())
        finally:
            painter.end()

    def hit(self, pos):
        for i in sorted(self.fixed, reverse=True):
            node = self.placed(i)
            if node.get("act") and rect(node).contains(pos):
                return i
        # The opaque bar must also intercept clicks between its controls.
        if any(self.nodes[i]["k"] == "box" and rect(self.placed(i)).contains(pos) for i in self.fixed):
            return -1
        for i in reversed(range(len(self.nodes))):
            item = self.nodes[i]
            if i not in self.fixed and item.get("act") and rect(item).contains(pos):
                if item["k"] == "poly" and not polygon(item).containsPoint(pos, Qt.FillRule.OddEvenFill):
                    continue
                return i
        return -1

    def mouseMoveEvent(self, event):
        index = self.hit(event.position())
        if self.hovered != index:
            self.hovered = index
            self.setCursor(Qt.CursorShape.PointingHandCursor if index >= 0 else Qt.CursorShape.ArrowCursor)
            self.update()

    def leaveEvent(self, event):
        self.hovered = -1
        self.update()

    def mousePressEvent(self, event):
        if event.button() == Qt.MouseButton.LeftButton:
            self.pressed = self.hit(event.position())
            self.focused = -1
            self.update()

    def mouseReleaseEvent(self, event):
        before, self.pressed = self.pressed, -1
        if before >= 0 and event.button() == Qt.MouseButton.LeftButton and before == self.hit(event.position()):
            self.activated.emit(self.nodes[before])

    def focusNextPrevChild(self, forward):
        targets = [i for i, node in enumerate(self.nodes) if node.get("act")]
        if not targets:
            return False
        if self.focused in targets:
            pos = targets.index(self.focused) + (1 if forward else -1)
        else:
            pos = 0 if forward else -1
        self.focused = targets[pos % len(targets)]
        item = self.nodes[self.focused]
        self.setAccessibleName(" ".join((item.get("sub", ""), item.get("text", ""))).strip())
        center = rect(item).center()
        if self.focused not in self.fixed:
            self.reveal.emit(round(center.x()), round(center.y()))
        self.update()
        return True

    def keyPressEvent(self, event):
        if self.focused >= 0 and event.key() in (Qt.Key.Key_Return, Qt.Key.Key_Enter, Qt.Key.Key_Space):
            if not event.isAutoRepeat():
                self.activated.emit(self.nodes[self.focused])
            return
        super().keyPressEvent(event)


class Window(QMainWindow):
    def __init__(self, session, width=1200, height=850):
        super().__init__()
        self.session = session
        self.busy = False
        self.ready = False
        self.setWindowTitle("Blood  |  Fictional cases only")
        self.setMinimumSize(380, 360)
        self.resize(width, height)
        self.canvas = Canvas()
        self.scroll = QScrollArea()
        self.scroll.setWidget(self.canvas)
        self.scroll.setFrameShape(QScrollArea.Shape.NoFrame)
        self.scroll.setAlignment(Qt.AlignmentFlag.AlignHCenter | Qt.AlignmentFlag.AlignTop)
        self.scroll.setVerticalScrollBarPolicy(Qt.ScrollBarPolicy.ScrollBarAlwaysOn)
        palette = self.scroll.palette()
        palette.setColor(QPalette.ColorRole.Window, QColor(PAPER))
        palette.setColor(QPalette.ColorRole.Base, QColor(PAPER))
        self.scroll.setPalette(palette)
        self.scroll.viewport().installEventFilter(self)
        QScroller.grabGesture(self.scroll.viewport(), QScroller.ScrollerGestureType.TouchGesture)
        self.setCentralWidget(self.scroll)
        self.canvas.reveal.connect(lambda x, y: self.scroll.ensureVisible(x, y, 24, 106))
        self.scroll.verticalScrollBar().valueChanged.connect(self.canvas.scrolled)
        self.canvas.activated.connect(self.activate)
        self.resize_timer = QTimer(self, singleShot=True, interval=40)
        self.resize_timer.timeout.connect(self.refresh)
        self.timer = QTimer(self, interval=1000)
        self.timer.timeout.connect(self.tick)
        self.statusBar().setSizeGripEnabled(False)
        self.statusBar().showMessage("Fictional cases only    /    " + (
            "Local autosave" if session.path else "Temporary session · autosave off"))

    def eventFilter(self, watched, event):
        if event.type() == QEvent.Type.Resize and self.ready:
            self.resize_timer.start()
        return super().eventFilter(watched, event)

    def start(self):
        self.show()
        self.canvas.setFocus()
        self.ready = True
        self.render()

    def render(self, action="", value="", index=0):
        viewport = self.scroll.viewport()
        width = min(1440, max(360, viewport.width()))
        frame = self.session.frame(width, action, value, index)
        background = "#101C27" if frame["nodes"] and frame["nodes"][0].get("fill") == "#101C27" else PAPER
        palette = viewport.palette()
        if palette.color(QPalette.ColorRole.Base) != QColor(background):
            palette.setColor(QPalette.ColorRole.Base, QColor(background))
            palette.setColor(QPalette.ColorRole.Window, QColor(background))
            viewport.setPalette(palette)
        self.canvas.show_frame(frame, width, viewport.height())
        if frame.get("reset"):
            self.scroll.verticalScrollBar().setValue(0)
        if frame.get("running"):
            if not self.timer.isActive():
                self.timer.start()
        else:
            self.timer.stop()
        if frame.get("notice"):
            self.statusBar().showMessage(frame["notice"], 7000)
        if frame.get("export_name"):
            self.export(frame["export_name"], frame.get("content", ""))

    def tick(self):
        if not self.busy and self.ready and not self.isMinimized():
            try:
                updates = self.session.tick(self.canvas.width())
                self.canvas.patch_clock(updates, bool(self.session.resource))
            except Exception as exc:
                self.timer.stop()
                self.statusBar().showMessage(f"Timer refresh failed. {exc}")

    def refresh(self):
        if not self.busy and self.ready:
            try:
                self.render()
            except Exception as exc:
                self.timer.stop()
                self.statusBar().showMessage(f"Refresh failed. {exc}")

    def export(self, filename, content):
        name = Path(filename).name
        pdf = name.lower().endswith(".pdf")
        pattern = "PDF (*.pdf)" if pdf else "JSON (*.json)" if name.lower().endswith(".json") else "Text (*.txt)"
        destination, _ = QFileDialog.getSaveFileName(self, "Export fictional case", name, pattern)
        if destination:
            path = Path(destination)
            if self.session.path and path.resolve() == self.session.path.resolve():
                raise ValueError("Choose a destination outside the active session file.")
            save_file(path, content, pdf)
            self.statusBar().showMessage(f"Saved {path.name}", 5000)

    def activate(self, node):
        if self.busy:
            return
        self.busy = True
        try:
            action, value, index = node["act"], "", 0
            text, title = node.get("text", ""), node.get("sub", "")
            if action == "retimeUTC":
                dlg = QDialog(self)
                dlg.setWindowTitle("Correct timestamp · UTC")
                layout = QVBoxLayout(dlg)
                stamp = QDateTimeEdit(dlg)
                stamp.setTimeSpec(Qt.TimeSpec.UTC)
                stamp.setDisplayFormat("yyyy-MM-dd HH:mm:ss")
                stamp.setDateTime(QDateTime.fromMSecsSinceEpoch(int(title), Qt.TimeSpec.UTC))
                stamp.setCalendarPopup(True)
                buttons = QDialogButtonBox(QDialogButtonBox.StandardButton.Ok | QDialogButtonBox.StandardButton.Cancel)
                buttons.accepted.connect(dlg.accept)
                buttons.rejected.connect(dlg.reject)
                layout.addWidget(stamp)
                layout.addWidget(buttons)
                if dlg.exec():
                    self.render(action, str(stamp.dateTime().toMSecsSinceEpoch()))
                return
            if action in ("dir:locate", "guide:note", "guide:apple", "guide:google", "guide:cert", "guide:call"):
                QMessageBox.information(self, "Blood", "This feature is in the web edition. You can enter coordinates manually on desktop.")
                return
            if action == "device":
                directory = str(self.session.path.parent) if self.session.path else "Temporary workspace"
                QMessageBox.information(self, "Blood", "Fictional encounters only.\n\nStorage location\n" + directory +
                    "\n\nUse Cases to import or export a workspace. Open a protocol to select a local PDF.")
                return
            if action == "guide:url":
                url = QUrl(title)
                if url.isValid() and url.scheme()=="https" and not url.userInfo() and url.host() in (
                        "media.southernnevadahealthdistrict.org", "www.southernnevadahealthdistrict.org",
                        "www.globalmedicalresponse.com", "www.lvrhn.com", "www.ncbi.nlm.nih.gov", "mapcarta.com", "www.openstreetmap.org"):
                    QDesktopServices.openUrl(url)
                return
            if action == "guide:pdf":
                filename, _ = QFileDialog.getOpenFileName(self, "Open local SNHD manual", "", "PDF (*.pdf)")
                if filename:
                    url = QUrl.fromLocalFile(filename)
                    if title.isdigit():
                        url.setFragment("page=" + title)
                    QDesktopServices.openUrl(url)
                return
            if action.startswith("confirm:") or action == "import":
                warning = ""
                if action in ("confirm:new", "import") or action.startswith("confirm:restore:"):
                    warning = "\nRecorded entries and local drafts will be archived."
                answer = QMessageBox.question(
                    self, "Confirm change", f"Proceed with “{text}”?{warning}",
                    QMessageBox.StandardButton.Yes | QMessageBox.StandardButton.Cancel,
                    QMessageBox.StandardButton.Cancel)
                if answer != QMessageBox.StandardButton.Yes:
                    return
            if action == "import":
                filename, _ = QFileDialog.getOpenFileName(self, "Import a fictional case", "", "JSON (*.json)")
                if not filename:
                    return
                value = read_file(Path(filename))
            elif node["k"] == "field" or (node["k"] == "dock" and node.get("opts")):
                opts = node.get("opts") or []
                if opts:
                    if node["k"] == "dock":
                        title, text = "Workspace", self.canvas.section
                    choices = [option or "—" for option in opts]
                    current = opts.index(text) if text in opts else 0
                    selected, ok = QInputDialog.getItem(
                        self, "Select value", title, choices, current, False)
                    if not ok:
                        return
                    index = choices.index(selected)
                    value = opts[index]
                else:
                    value, ok = QInputDialog.getMultiLineText(self, "Edit value", title, text)
                    if not ok:
                        return
            self.render(action, value, index)
        except Exception as exc:
            QMessageBox.warning(self, "Unable to complete action", str(exc))
        finally:
            self.busy = False
            self.canvas.setFocus()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--width", type=int, default=1200)
    parser.add_argument("--height", type=int, default=850)
    parser.add_argument("--demo", action="store_true", help="Temporary workspace with autosave disabled")
    parser.add_argument("--data-dir", type=Path, help="Use a different private autosave directory")
    parser.add_argument("--snapshot", type=Path, help="Render the fictional opening screen to a PNG, then exit")
    args = parser.parse_args()
    if args.snapshot:
        os.environ.setdefault("QT_QPA_PLATFORM", "offscreen")
    app = QApplication([sys.argv[0]])
    app.setOrganizationName("WorkstationBlood")
    # Keep the old storage identifier so previously saved sessions still open.
    app.setApplicationName("ClinicalWorkstationBlood")
    app.setApplicationDisplayName("Blood")
    app.setWindowIcon(QIcon(str(Path(__file__).with_name("blood-192.png"))))
    try:
        data_dir = None
        if not (args.demo or args.snapshot):
            data_dir = args.data_dir or Path(QStandardPaths.writableLocation(
                QStandardPaths.StandardLocation.AppLocalDataLocation))
        window = Window(Session(Blood(), data_dir), args.width, args.height)
        window.start()
        if args.snapshot:
            app.processEvents()
            if not window.canvas.capture().save(str(args.snapshot), "PNG"):
                raise OSError("Cannot write snapshot.")
            return 0
        return app.exec()
    except Exception as exc:
        if args.snapshot or app.platformName() == "offscreen":
            print(exc, file=sys.stderr)
        else:
            QMessageBox.critical(None, "Blood could not start", str(exc))
        return 1


if __name__ == "__main__":
    sys.exit(main())
