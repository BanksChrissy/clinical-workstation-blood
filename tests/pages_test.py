"""Exercise the exact Pages tree under a subpath, with the network then disabled."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import os
from pathlib import Path
from threading import Thread
from playwright.sync_api import sync_playwright

public = Path(__file__).resolve().parents[1] / "build"
assert (public / "pages" / "index.html").is_file(), "Run make web first"
server = ThreadingHTTPServer(("127.0.0.1", 0), partial(SimpleHTTPRequestHandler, directory=str(public)))
Thread(target=server.serve_forever, daemon=True).start()
root = f"http://127.0.0.1:{server.server_port}/pages/"
try:
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
        context = browser.new_context(viewport=dict(width=390, height=844), has_touch=True)
        tab = context.new_page()
        errors = []
        tab.on("pageerror", lambda e: errors.append(str(e)))
        tab.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)

        def wait(expr):
            for _ in range(100):
                if tab.evaluate(expr):
                    return
                tab.wait_for_timeout(100)
            raise AssertionError((expr, errors))

        def tap(act):
            point = tab.evaluate("""a => {
              const n = frame.nodes.find(n=>n.act === a)
              return [(n.x+n.w/2)*scale+canvas.getBoundingClientRect().left,
                      (placedY(n,scrollY/scale)+n.h/2)*scale-scrollY]
            }""", act)
            tab.touchscreen.tap(*point)

        ready = "typeof frame === 'object' && frame?.nodes.length > 3"
        tab.goto(root)
        wait(ready)
        wait("!!navigator.serviceWorker.controller")
        assert tab.evaluate("navigator.serviceWorker.controller.scriptURL") == root + "sw.js"
        tap("go:Vitals")
        tap("v:0")
        tab.locator("textarea").fill("85")
        tab.locator("#next").tap()
        assert "Systolic" in tab.locator("#label").inner_text()
        tab.locator("textarea").fill("123")
        tab.locator("#apply").tap()
        wait("JSON.parse(frame.state).vit.sbp === '123'")
        context.set_offline(True)
        tab.goto(root + "?offline-test=1")
        wait(ready)
        assert tab.evaluate("JSON.parse(frame.state).vit.hr") == "85"
        tap("saveVitals")
        tab.reload()
        wait(ready)
        assert tab.evaluate("JSON.parse(frame.state).c.events.at(-1).vitals.sbp") == "123"
        urls = tab.evaluate("""async () => {
          const c=await caches.open((await caches.keys())[0])
          return (await c.keys()).map(req=>req.url).sort()
        }""")
        assert urls == [root + name for name in ["icon.svg", "index.html", "manifest.webmanifest"]], urls
        assert not errors, errors
        browser.close()
        print("Pages passed touch entry, offline refresh, draft recovery and cache isolation.")
finally:
    server.shutdown()
    server.server_close()
