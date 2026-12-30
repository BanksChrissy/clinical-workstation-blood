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
        context = browser.new_context(viewport=dict(width=390, height=844), has_touch=True, is_mobile=True)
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
        tab.add_init_script("""Object.defineProperty(document,'modelContext',{value:{
          registerTool(t){window.navigationTool=t}
        }})
        Object.defineProperty(navigator,'wakeLock',{value:{async request(type){
          if(type!=='screen')throw Error('invalid wake request')
          const lease=new EventTarget()
          lease.release=async()=>{lease.released=true;lease.dispatchEvent(new Event('release'))}
          window.lastLease=lease
          return lease
        }}})""")
        tab.goto(root)
        wait(ready)
        wait("!!navigator.serviceWorker.controller")
        assert tab.evaluate("navigator.serviceWorker.controller.scriptURL") == root + "sw.js"
        assert tab.title() == "Blood"
        assert tab.locator('meta[name=apple-mobile-web-app-title]').get_attribute("content") == "Blood"
        assert tab.locator('link[rel=apple-touch-icon]').get_attribute("href") == "./apple-touch-icon.png"
        assert tab.locator('link[rel=manifest]').get_attribute('href') == './manifest.webmanifest'
        import json, struct
        manifest = json.loads((public/"pages"/"manifest.webmanifest").read_text())
        assert manifest["name"] == manifest["short_name"] == "Blood"
        for file, size in [("apple-touch-icon.png",180),("blood-192.png",192),("blood-512.png",512)]:
            png = (public / "pages" / file).read_bytes()
            assert png[:8] == b"\x89PNG\r\n\x1a\n"
            assert struct.unpack(">II", png[16:24]) == (size, size)
            assert png[25] == 2, "Expected opaque RGB"
        for w,h in [(360,640),(375,667),(390,844),(393,852),(402,874),(430,932),(852,393),(390,844)]:
            tab.set_viewport_size(dict(width=w,height=h))
            wait(f"width==={w} && height==={h}")
            assert tab.evaluate("frame.nodes.filter(n=>n.k==='dock' && n.h>=44).length===5")
            tap("switch")
            assert tab.locator("#menu button").count() == 15
            assert tab.evaluate("""Array.from(menu.children).every(b=>b.offsetHeight>=44 &&
                b.scrollWidth<=b.clientWidth+1) && cancel.getBoundingClientRect().bottom<=innerHeight""")
            tab.locator("#cancel").tap()
        assert tab.evaluate("!JSON.parse(frame.state).c.events.length && !JSON.parse(frame.state).c.title")
        tap("device")
        assert tab.locator("#device").is_visible()
        assert "Offline" in tab.locator("#panel").inner_text()
        tab.locator("#wake").tap()
        wait("keepAwake && !!wakeLease")
        tab.locator("#wake").tap()
        wait("!keepAwake && window.lastLease.released")
        tab.locator("#done").tap()
        tap("go:Vitals")
        tap("v:0")
        assert tab.evaluate("""()=>{try{navigationTool.execute({section:'Timeline'});return false}catch{return true}}""")
        tab.locator("textarea").fill("85")
        tab.locator("#next").tap()
        assert "Systolic" in tab.locator("#label").inner_text()
        tab.locator("textarea").fill("123")
        tab.locator("#apply").tap()
        wait("JSON.parse(frame.state).vit.sbp === '123'")
        tap("expandVitals")
        tab.evaluate("scrollTo(0, frame.nodes.find(n=>n.act==='case:time').y - 280)")
        wait("jumpReady()")
        tap("palette")
        tab.get_by_role("button", name="↑ Top").tap()
        wait("scrollY===0")
        tab.evaluate("scrollTo(0, frame.nodes.find(n=>n.act==='case:time').y - 280)")
        before=tab.evaluate("scrollY")
        tap("go:Overview")
        wait("frame.section==='Overview' && scrollY===0")
        tap("go:Vitals")
        wait(f"Math.abs(scrollY-{before})<3")
        tap("case:time")
        assert tab.locator("#stamp").is_visible()
        tab.locator("#now").tap()
        assert tab.locator("#stamp").input_value()
        tab.locator("#eraseTime").tap()
        assert not tab.locator("#stamp").input_value()
        tab.locator("#stamp").fill("2025-10-13T02:15")
        tab.locator("#apply").tap()
        wait("JSON.parse(frame.state).encounter.measurement==='2025-10-13 02:15'")
        tab.set_viewport_size(dict(width=844,height=390))
        wait("width===844")
        assert tab.evaluate("JSON.parse(frame.state).vit.sbp")== "123"
        tab.set_viewport_size(dict(width=390,height=844))
        wait("width===390")
        tab.evaluate("scrollTo(0,0)")
        tap("expandVitals")
        tap("go:Overview")
        tap("device")
        tab.once("dialog",lambda d:d.accept())
        with tab.expect_navigation(timeout=8000):
            tab.get_by_role("button", name="Save drafts & update").tap()
        wait(ready)
        assert tab.evaluate("JSON.parse(frame.state).vit.hr") == "85"
        context.set_offline(True)
        tab.goto(root + "?offline-test=1")
        wait(ready)
        assert tab.evaluate("JSON.parse(frame.state).vit.hr") == "85"
        tap("go:Vitals")
        tap("saveVitals")
        tab.reload()
        wait(ready)
        assert tab.evaluate("JSON.parse(frame.state).c.events.at(-1).vitals.sbp") == "123"
        assert tab.evaluate("JSON.parse(frame.state).c.events.at(-1).t === Date.parse('2025-10-13T02:15Z')")
        assert tab.evaluate("""()=>{
          const snapshot=JSON.parse(state).c
          const routes=navigationTool.inputSchema.properties.section.enum
          if(routes.length!==23)return false
          for(const section of routes){
            const result=navigationTool.execute({section})
            if(JSON.stringify(result)!==JSON.stringify({section}))return false
            if(JSON.stringify(JSON.parse(state).c)!==JSON.stringify(snapshot))return false
          }
          for(const bad of [{section:'log'},{section:'Vitals',act:'timer'}]){
            try{navigationTool.execute(bad);return false}catch{}
          }
          return true
        }""")
        urls = tab.evaluate("""async () => {
          const c=await caches.open((await caches.keys())[0])
          return (await c.keys()).map(req=>req.url).sort()
        }""")
        assert urls == [root + name for name in sorted(["index.html","manifest.webmanifest","blood-64.png","blood-192.png","blood-512.png","apple-touch-icon.png","icon.svg","pdf-lib.js"])], urls
        assert not errors, errors
        browser.close()
        print("Pages passed touch entry, offline refresh, draft recovery and cache isolation.")
finally:
    server.shutdown()
    server.server_close()
