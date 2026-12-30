"""Optional offline web export check. Uses the same Playwright setup as browser_test.py."""
import os
from pathlib import Path
import shutil
import subprocess
from tempfile import TemporaryDirectory

from playwright.sync_api import sync_playwright

bundle = Path(__file__).resolve().parents[1] / "build" / "Blood.html"
assert bundle.exists(), "Run make web first."
clinical = (
    "BLOOD  /  FICTIONAL CASE ONLY\nHandoff · UTC\n"
    "Training case · Ω\n#12  12:34:56 UTC  Exercise — SpO₂ 97% → end\n\n"
    "Complete timeline · UTC\n"
    + "\n".join(f"12:34:{j:02}    #{j+1}    Exercise {j}\n"
                f"Source {j}    Follow-up for event {j}" for j in range(58))
    + "\n" + "W"*1100 + "\nFinal marker"
)
audit = clinical + (
    "\n\nAUDIT HISTORY  /  every revision, including voids\n"
    "#2   revises #1   VOID   Corrected\nEntered 12:00:05 UTC   /   SIM\n"
    "Exercise 1   Original text\n\nUNRECORDED WORK  /  excluded from the handoff\nDraft marker"
)
cases = [
    ("simulation", "Clinical record", clinical),
    ("audit", "Encounter audit", audit),
    ("handoff", "Handoff", "HANDOFF  /  FICTIONAL CASE ONLY\n\nExercise 1"),
    ("reviewed", "Reviewed handoff", "REVIEWED HANDOFF  /  FICTIONAL CASE ONLY\n12:00:00 UTC / #1\n\nExercise 1"),
]

with sync_playwright() as p, TemporaryDirectory() as tmp:
    browser = p.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
    tab = browser.new_page(offline=True)
    tab.set_default_timeout(8000)
    tab.goto(bundle.as_uri())
    for prefix, title, content in cases:
        filename = prefix + "-123.pdf"
        with tab.expect_download() as download:
            tab.evaluate("([name,text]) => saveReport(name,text)", [filename, content])
        assert download.value.suggested_filename == filename
        path = Path(tmp) / filename
        download.value.save_as(path)
        raw = path.read_bytes()
        assert raw.startswith(b"%PDF-") and raw.endswith(b"%%EOF")
        assert tab.evaluate("""async bytes => {
            const doc = await PDFLib.PDFDocument.load(Uint8Array.from(bytes))
            return doc.getTitle()
        }""", list(raw)) == "Blood · " + title
        if shutil.which("pdftotext"):
            extracted = subprocess.check_output(["pdftotext", str(path), "-"]).decode()
            pages = [page for page in extracted.split("\f") if page.strip()]
            for i, page in enumerate(pages, start=1):
                assert title in page and "FICTIONAL CASE ONLY" in page
                assert f"Page {i} of {len(pages)}" in page
            assert "Exercise 1" in extracted
            if prefix in ("simulation", "audit"):
                assert len(pages) >= 3 and extracted.count("W") == content.count("W")
                assert "Final marker" in extracted and "Source 57" in extracted
            assert ("Draft marker" in extracted) == (prefix == "audit")
    # A report the embedded PDF fonts cannot represent must fall back as
    # a whole to the system's print dialog with the original text intact.
    assert tab.evaluate("""() => {
        let printed = false
        window.print = () => { printed = document.querySelector('pre').textContent }
        save('handoff-123.pdf','Test 日本語')
        return new Promise(resolve => {
            const check = () => printed ? resolve(printed) : setTimeout(check, 20)
            check()
            setTimeout(() => resolve(null), 2500)
        })
    }""") == "Test 日本語"
    browser.close()
    print("All four offline PDF report types and the Unicode print fallback passed.")
