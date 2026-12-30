"""Run offscreen with python tests/desktop_test.py (requires PySide6-Essentials)."""
import ctypes as C
import json
import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

os.environ.setdefault("QT_QPA_PLATFORM", "offscreen")
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from hosts import desktop as d
from PySide6.QtCore import Qt, QPoint
from PySide6.QtTest import QTest


def frame(state="opaque", **extra):
    return dict(state=state, height=900, nodes=[], **extra)


class Desktop(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.app = d.QApplication.instance() or d.QApplication(["test"])

    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.directory = Path(self.temp.name)
        self.addCleanup(self.temp.cleanup)
        # Don't block the headless test runner on a modal error dialog.
        warning = patch.object(d.QMessageBox, "warning", side_effect=AssertionError("Unexpected warning"))
        warning.start()
        self.addCleanup(warning.stop)

    def test_large_result_retries_exact_input_and_traps_never_write(self):
        blood = object.__new__(d.Blood)
        blood.output = C.create_string_buffer(8)
        result = json.dumps(frame("opaque 🟢")).encode()
        calls = []

        def native(data, size, output, capacity):
            self.assertEqual(len(data), size)
            calls.append(data)
            if capacity >= len(result):
                output[:len(result)] = result
            return len(result)

        blood.step = native
        s = d.Session(blood, self.directory)
        response = s.frame(800, "edit", "✓")
        self.assertEqual(response["state"], "opaque 🟢")
        self.assertEqual(len(calls), 2)
        self.assertEqual(calls[0], calls[1])
        self.assertEqual(s.path.read_text(encoding="utf-8"), "opaque 🟢")
        blood.step = lambda *_: 0
        with self.assertRaises(RuntimeError):
            s.frame(800, "fail")
        self.assertEqual(s.path.read_text(encoding="utf-8"), "opaque 🟢")
        self.assertEqual(s.state, "opaque 🟢")

    def test_resource_roundtrip_only_dispatches_action_once(self):
        path = self.directory / "assets.json"
        path.write_text(json.dumps({"Reference": "toolkit"}))
        calls = []

        def run(request):
            calls.append(dict(request))
            if request["payload"] != "toolkit":
                return frame("mutated", resource="Reference", notice="Updated", reset=True)
            return frame("done", resource="Reference")

        s = d.Session(run, assets_path=path)
        update = s.frame(100, "open", "test", 3)
        self.assertTrue(update["reset"])
        self.assertEqual(update["notice"], "Updated")
        self.assertEqual(calls[0]["width"], 360)
        self.assertEqual(calls[1]["state"], "mutated")
        self.assertEqual(calls[1]["now"], calls[0]["now"])
        self.assertEqual(calls[1]["value"], "")
        self.assertEqual(calls[1]["index"], 0)
        s.frame(4000)
        self.assertEqual(calls[2]["width"], 1440)
        self.assertEqual(calls[2]["state"], "done")
        self.assertEqual([c["act"] for c in calls], ["open", "", ""])
        self.assertIsNone(s.path)

    def test_no_repeated_asset_requests_on_timer_or_after_navigation(self):
        requests = []
        def fake(request):
            requests.append(request.copy())
            return dict(state="persisted", nodes=[dict(k="text", x=2, y=3, h=12, w=80, text="0:31")],
                        height=800, resource="")

        s = d.Session(fake)
        s.state = "opaque"
        s.resource, s.payload = "Codes", "example"
        updated = s.tick(840)
        self.assertEqual(s.state, "opaque")
        self.assertEqual(requests[-1]["payload"], "")
        self.assertEqual(s.payload, "example")
        canvas = d.Canvas()
        canvas.nodes = [dict(k="text", x=2, y=3, h=12, w=80, text="0:30")]
        canvas.patch_clock(updated, True)
        self.assertEqual(canvas.nodes[0]["text"], "0:31")
        s.frame(840, "go:Patient")
        self.assertEqual(s.resource, "")
        self.assertEqual(s.payload, "")
        s.frame(840)
        self.assertEqual(requests[-1]["payload"], "")

    def test_autosave_load_lock_and_refused_response(self):
        path = self.directory / "session.json"
        path.write_text("last session")
        s = d.Session(lambda r: frame(r["state"] + " ✓"), self.directory)
        self.assertEqual(s.state, "last session")
        with self.assertRaises(OSError):
            d.Session(lambda r: frame(), self.directory)
        s.frame(800)
        self.assertEqual(path.read_text(encoding="utf-8"), "last session ✓")
        s.engine = lambda r: {"state": "refused"}
        with self.assertRaises(ValueError):
            s.frame(800)
        self.assertEqual(path.read_text(encoding="utf-8"), "last session ✓")
        s.engine = lambda r: frame("newer")
        with patch.object(d, "save_file", side_effect=OSError("Disk full")), self.assertRaises(OSError):
            s.frame(800)
        self.assertEqual(s.state, "last session ✓")
        self.assertEqual(path.read_text(encoding="utf-8"), "last session ✓")

    def test_exports_and_failed_pdf_atomicity(self):
        path = self.directory / "test.txt"
        d.save_file(path, "Simulation Δ\n")
        self.assertEqual(path.read_text(encoding="utf-8"), "Simulation Δ\n")
        with patch.object(d, "write_pdf", side_effect=RuntimeError()), self.assertRaises(RuntimeError):
            d.save_file(path, "Fail", pdf=True)
        self.assertEqual(path.read_text(encoding="utf-8"), "Simulation Δ\n")
        pdf = self.directory / "training.pdf"
        d.save_file(pdf, "Training case\n" * 180, pdf=True)
        data = pdf.read_bytes()
        self.assertTrue(data.startswith(b"%PDF-"))
        self.assertGreater(data.count(b"/Type /Page"), 2)

    def test_canvas_paints_and_forwards_fields_buttons_confirmation_and_tab(self):
        calls = []
        kinds = ["button","field","field","row","nav","dot","line","plot","body","box","text"]
        nodes = [dict(k=k, x=5, y=i * 65, w=200, h=60, text="Demo", sub="test", fill="#abcdef",
                      color="#232923", points=[.1, .4, .7], act=f"press{i}" if i < 5 else "")
                 for i, k in enumerate(kinds)]
        nodes[1].update(opts=["","A","B"])
        nodes[3].update(act="confirm:change")
        nodes[8].update(text="First line\nSecond line")
        nodes[9].update(size=0)

        def run(req):
            calls.append(req.copy())
            return dict(state="snapshot", height=950, nodes=nodes, reset=req["act"] == "press4")

        session = d.Session(run)
        window = d.Window(session)
        self.addCleanup(window.close)
        window.start()
        self.app.processEvents()
        surface = window.canvas
        self.assertFalse(surface.grab().isNull())
        QTest.mouseClick(surface, Qt.MouseButton.LeftButton, pos=QPoint(50, 20))
        self.assertEqual(calls[-1]["act"], "press0")
        with patch.object(d.QInputDialog, "getItem", return_value=("B", True)):
            QTest.mouseClick(surface, Qt.MouseButton.LeftButton, pos=QPoint(50, 85))
        self.assertEqual((calls[-1]["index"], calls[-1]["value"]), (2, "B"))
        with patch.object(d.QInputDialog, "getMultiLineText", return_value=("abc", True)):
            QTest.mouseClick(surface, Qt.MouseButton.LeftButton, pos=QPoint(50, 150))
        self.assertEqual(calls[-1]["value"], "abc")
        with patch.object(d.QMessageBox, "question", return_value=d.QMessageBox.StandardButton.Cancel):
            QTest.mouseClick(surface, Qt.MouseButton.LeftButton, pos=QPoint(50, 215))
        self.assertEqual(calls[-1]["act"], "press2")
        with patch.object(d.QMessageBox, "question", return_value=d.QMessageBox.StandardButton.Yes):
            QTest.mouseClick(surface, Qt.MouseButton.LeftButton, pos=QPoint(50, 215))
        self.assertEqual(calls[-1]["act"], "confirm:change")
        window.scroll.verticalScrollBar().setValue(80)
        QTest.mouseClick(surface, Qt.MouseButton.LeftButton, pos=QPoint(50, 280))
        self.assertEqual(window.scroll.verticalScrollBar().value(), 0)
        QTest.keyClick(surface, Qt.Key.Key_Tab)
        QTest.keyClick(surface, Qt.Key.Key_Return)
        self.assertEqual(calls[-1]["act"], "press0")

    def test_polygons_use_the_drawn_shape_for_selection(self):
        canvas = d.Canvas()
        nodes = [
            dict(k="poly", x=20, y=10, w=80, h=100, fill="#D4E7EF", color="#63889D",
                 points=[20, 10, 100, 10, 60, 110], text="Region", act="region"),
            dict(k="event", x=5, y=130, w=345, h=58, fill="#FFFFFF", color="#142F40",
                 text="15:32:00     Sample entry", sub="Training note", act="open:3"),
        ]
        canvas.show_frame(dict(nodes=nodes, height=220), 360, 220)
        self.assertFalse(canvas.grab().isNull())
        self.assertEqual(canvas.hit(d.QPointF(60, 50)), 0)
        self.assertEqual(canvas.hit(d.QPointF(24, 90)), -1)
        self.assertEqual(canvas.hit(d.QPointF(30, 145)), 1)

    def test_fixed_header_and_dock_move_with_scroll_without_clicking_through(self):
        calls = []

        def run(request):
            calls.append(request.copy())
            width = request["width"]
            nodes = [
                dict(k="box", x=0, y=0, w=width, h=64, fill="#102B3E"),
                dict(k="button", x=10, y=10, w=90, h=44, text="Start", act="timer"),
                dict(k="button", x=0, y=206, w=width, h=44, text="Under bar", act="hidden"),
                dict(k="dock", x=0, y=1038, w=width, h=62, text="More", act="switch",
                     sub="More", opts=["Overview", "Workup", "Cases"], fill="#205347", color="#FFFFFF")
            ]
            return dict(state="opaque", nodes=nodes, height=1100, section="Workup")
        window = d.Window(d.Session(run), 400, 480)
        self.addCleanup(window.close)
        window.start()
        self.app.processEvents()
        window.scroll.verticalScrollBar().setValue(200)
        self.app.processEvents()
        canvas = window.canvas
        self.assertEqual(canvas.placed(1)["y"], 210)
        self.assertEqual(canvas.hit(d.QPointF(120, 220)), -1)
        self.assertFalse(canvas.capture().isNull())
        self.assertEqual(canvas.placed(3)["y"], 200 + window.scroll.viewport().height() - 62)
        QTest.mouseClick(canvas, Qt.MouseButton.LeftButton, pos=QPoint(30, 220))
        self.assertEqual(calls[-1]["act"], "timer")
        with patch.object(d.QInputDialog, "getItem", return_value=("Cases", True)) as picker:
            QTest.mouseClick(canvas, Qt.MouseButton.LeftButton, pos=QPoint(150, canvas.placed(3)["y"] + 20))
        self.assertEqual(picker.call_args.args[4], 1)
        self.assertEqual((calls[-1]["act"], calls[-1]["value"], calls[-1]["index"]), ("switch", "Cases", 2))
        with patch.object(d.QMessageBox, "question", return_value=d.QMessageBox.StandardButton.Cancel) as dialog:
            window.activate(dict(k="button", text="New case", act="confirm:new"))
        self.assertIn("Recorded entries and local drafts will be archived.", dialog.call_args.args[2])
        self.assertEqual(calls[-1]["act"], "switch")

    def test_render_native_opening_frame_when_built(self):
        if not any((d.BUILD / f"station.{ext}").exists() for ext in ("so", "dylib", "dll")):
            self.skipTest("No built shared library")
        session = d.Session(d.Blood())
        window = d.Window(session)
        self.addCleanup(window.close)
        window.start()
        self.app.processEvents()
        self.assertTrue(any(n.get("act") == "go:Patient" for n in window.canvas.nodes))
        self.assertTrue(window.canvas.grab().save(str(self.directory / "frame.png")))
        self.assertTrue(any(n.get("act") == "switch" for n in session.frame(390)["nodes"]))

    def test_native_body_map_side_selection_and_chart_entry_when_built(self):
        if not any((d.BUILD / f"station.{ext}").exists() for ext in ("so", "dylib", "dll")):
            self.skipTest("No built shared library")
        window = d.Window(d.Session(d.Blood()), 1200, 850)
        self.addCleanup(window.close)
        window.start()
        window.render("go:Workup")
        window.render("exam:tab:2")
        canvas = window.canvas

        def target(kind, action):
            return next(n for n in canvas.nodes if n["k"] == kind and n["act"] == action)

        shapes = [n for n in canvas.nodes if n["k"] == "poly"]
        self.assertEqual(len(shapes), 13)
        arm = target("poly", "exam:region:5")
        point = d.rect(arm).center().toPoint()
        QTest.mouseClick(canvas, Qt.MouseButton.LeftButton, pos=point)
        window.activate(target("button", "exam:body:3"))
        self.assertIn("Swelling", target("row", "exam:region:5")["sub"])
        window.activate(target("button", "exam:side:1"))
        mirrored = target("poly", "exam:region:5")
        self.assertGreater(mirrored["x"], arm["x"])
        self.assertEqual(mirrored["text"], "Right arm")
        self.assertEqual(target("row", "exam:region:5")["sub"], "Not documented")
        window.render("go:Timeline")
        self.assertTrue(any(n["k"] == "event" and "Right arm" in n["text"] and
                            "Swelling" in n["sub"] for n in canvas.nodes))

    def test_blood_navigation_forms_library_and_clock_when_built(self):
        if not any((d.BUILD / f"station.{ext}").exists() for ext in ("so", "dylib", "dll")):
            self.skipTest("No built shared library")
        session = d.Session(d.Blood())
        window = d.Window(session)
        self.addCleanup(window.close)
        window.start()
        canvas = window.canvas

        def control(action):
            return next(n for n in canvas.nodes if n.get("act") == action)

        def select(action, index):
            item = control(action)
            with patch.object(d.QInputDialog, "getItem", return_value=(item["opts"][index], True)):
                window.activate(item)

        for entry in [n for n in canvas.nodes if n["k"] == "nav"]:
            window.render(entry["act"])
            self.assertTrue(any(n["k"] == "text" and n["text"] == entry["text"] for n in canvas.nodes))
            self.assertFalse(canvas.grab().isNull())
        window.render("go:Patient")
        with patch.object(d.QInputDialog, "getMultiLineText", return_value=("Synthetic case Ω", True)):
            window.activate(control("title"))
        self.assertEqual(control("title")["text"], "Synthetic case Ω")
        window.render("go:Scores")
        select("tool", control("tool")["opts"].index("GCS"))
        for item in range(3):
            select(f"score:{item}", 1)
        self.assertIn("GCS 15 / 15", [n["text"] for n in canvas.nodes])
        window.render("go:Library")
        self.assertEqual(session.resource, "Protocols")
        self.assertTrue(session.payload)
        self.assertTrue(any(n.get("act", "").startswith("doc:") for n in canvas.nodes))
        select("section", control("section")["opts"].index("Codes"))
        self.assertEqual(session.resource, "Codes")
        window.render("query", "R06.02")
        self.assertTrue(any(n["act"].startswith("code:R06.02") for n in canvas.nodes))
        with patch.object(d.time, "time_ns", return_value=1_800_000_000_000_000_000):
            window.render("timer")
        self.assertTrue(window.timer.isActive())
        state = session.state
        with patch.object(d.time, "time_ns", return_value=1_800_000_005_000_000_000):
            window.tick()
        self.assertEqual(state, session.state)
        self.assertIn("00:05", [n["text"] for n in canvas.nodes])
        window.render("go:Overview")
        self.assertFalse(session.resource)
        self.assertFalse(session.payload)

    def test_native_backup_import_and_handoff_export_when_built(self):
        if not any((d.BUILD / f"station.{ext}").exists() for ext in ("so", "dylib", "dll")):
            self.skipTest("No built shared library")
        window = d.Window(d.Session(d.Blood()))
        self.addCleanup(window.close)
        window.start()
        window.render("go:Patient")
        window.render("title", "Fictional case Δ")
        window.render("go:Vitals")
        window.render("v:0", "86")
        window.render("saveVitals")
        window.render("go:Handoff")
        for action, suffix in [("report", "txt"), ("pdf", "pdf"), ("backup", "json")]:
            destination = self.directory / ("case." + suffix)
            with patch.object(d.QFileDialog, "getSaveFileName", return_value=(str(destination), "")):
                window.render(action)
            self.assertGreater(destination.stat().st_size, 100)
        text = (self.directory / "case.txt").read_text(encoding="utf-8")
        self.assertIn("Fictional case Δ", text)
        self.assertIn("86", text)
        self.assertTrue((self.directory / "case.pdf").read_bytes().startswith(b"%PDF-"))
        window.render("confirm:new")
        window.render("go:Cases")
        import_button = next(n for n in window.canvas.nodes if n["act"] == "import")
        path = self.directory / "case.json"
        with patch.object(d.QMessageBox, "question", return_value=d.QMessageBox.StandardButton.Cancel):
            window.activate(import_button)
            self.assertEqual(window.session.resource, "")
        with patch.object(d.QMessageBox, "question", return_value=d.QMessageBox.StandardButton.Yes), \
                patch.object(d.QFileDialog, "getOpenFileName", return_value=(str(path), "")):
            window.activate(import_button)
        window.render("go:Patient")
        title = next(n for n in window.canvas.nodes if n["act"] == "title")
        self.assertEqual(title["text"], "Fictional case Δ")


if __name__ == "__main__":
    unittest.main(verbosity=2)
