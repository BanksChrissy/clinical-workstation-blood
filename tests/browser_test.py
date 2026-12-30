"""Optional local-file smoke test. Requires Playwright for Python and Chromium."""
import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory
from playwright.sync_api import sync_playwright

bundle = Path(__file__).resolve().parents[1] / "build" / "Blood.html"

with sync_playwright() as p, TemporaryDirectory() as tmp:
    browser = p.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
    page = browser.new_page(viewport={"width": 1280, "height": 920}, offline=True)
    page.set_default_timeout(12000)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("console", lambda msg: errors.append(msg.text) if msg.type == "error" else None)
    page.on("dialog", lambda d: d.accept())
    def wait_for(expression):
        # Avoid eval-based waits after the local file applies its content policy.
        for _ in range(120):
            if page.evaluate(expression):
                return
            page.wait_for_timeout(100)
        raise AssertionError((expression, errors))

    # Simulate the browser API without requesting a microphone or audio.
    page.add_init_script("""window.SpeechRecognition = class {
      get processLocally(){return this.local}
      set processLocally(value){this.local=value}
      start(){if(!this.local) throw Error('not local'); window.fakeSpeech=this}
      stop(){this.onend()}
      abort(){this.aborted=true}
    }""")
    page.goto(bundle.as_uri())
    ready = "typeof frame === 'object' && frame?.nodes.length > 3"
    wait_for(ready)

    def current():
        return page.evaluate("JSON.parse(frame.state)")

    def click(act):
        # Use the actual rendered coordinates to exercise the host's hit testing.
        target = page.evaluate("""act => {
          const n = frame.nodes.find(n => n.act === act)
          if (!n) return null
          const x = (n.x + n.w/2) * scale + canvas.getBoundingClientRect().left
          if (!fixed(n)) scrollTo(0,Math.max(0,n.y*scale-innerHeight/2))
          const y = (placedY(n,scrollY/scale)+n.h/2) * scale
          return [x,y-scrollY]
        }""", act)
        assert target, (current()["screen"], act)
        page.mouse.click(*target)

    def choose(act, label):
        click(act)
        if page.locator("#menu").is_visible():
            page.locator("#menu").get_by_role("button", name=label, exact=True).click()
        else:
            page.locator("select").select_option(label=label)
            page.locator("button[type=submit]").click()

    def enter(act, value):
        click(act)
        page.locator("textarea").fill(value)
        page.locator("textarea").press("Enter")

    assert current()["screen"] == "Overview"
    assert page.evaluate("frame.nodes.filter(n => n.k==='plot').length") == 0
    assert not current()["c"]["events"] and not current()["c"]["title"]
    for name in page.evaluate("frame.nodes.filter(n => n.k==='nav').map(n=>n.text)"):
        click("go:" + name)
        assert current()["screen"] == name
    click("palette")
    assert current()["dark"]
    click("confirm:new")
    enter("title", "Fictional case Ω")
    click("history")
    page.locator("#speech").click()
    page.evaluate("""() => {
      const result = {resultIndex:0,results:[
        {isFinal:true,0:{transcript:'Simulation draft'}},
        {isFinal:false,0:{transcript:'interim'}}
      ]}
      window.fakeSpeech.onresult(result)
      window.fakeSpeech.onresult(result)
    }""")
    assert page.locator("textarea").input_value() == "Simulation draft"
    page.locator("#speech").click()
    page.locator("#cancel").click()
    assert current()["c"]["history"] == ""
    assert not current()["c"]["events"]
    click("go:Vitals")
    enter("v:0", "90")
    click("saveVitals")
    page.reload()
    wait_for(ready)
    assert current()["c"]["title"] == "Fictional case Ω"
    assert current()["c"]["events"][0]["vitals"]["hr"] == "90"
    assert current()["dark"]
    page.set_viewport_size(dict(width=360, height=740))
    wait_for("frame.nodes.some(n => n.act === 'switch')")
    choose("switch", "Workup")
    click("exam:tab:2")
    assert page.evaluate("frame.nodes.filter(n=>n.k==='poly').length") == 13
    click("exam:region:0")
    assert page.evaluate("frame.nodes.some(n=>n.act.startsWith('exam:body:'))")
    choose("switch", "Library")
    choose("section", "Codes")
    enter("query", "R06.02")
    assert page.evaluate("frame.nodes.some(n=>n.act.startsWith('code:R06.02'))")
    choose("switch", "Handoff")
    with page.expect_download() as down:
        click("backup")
    path = Path(tmp) / "test.json"
    down.value.save_as(path)
    assert json.loads(path.read_text())["state"]["title"] == "Fictional case Ω"
    choose("switch", "Cases")
    click("confirm:new")
    choose("switch", "Cases")
    with page.expect_file_chooser() as upload:
        click("import")
    upload.value.set_files(path)
    wait_for("JSON.parse(frame.state).c.title==='Fictional case Ω'")
    click("timer")
    wait_for("frame.nodes.some(n=>n.k==='text' && /^00:0[1-9]$/.test(n.text))")
    click("timer")
    assert not page.evaluate("frame.running")
    assert not errors, errors
    browser.close()
    print("Offline browser passed desktop, compact, autosave, search, JSON export/import and timer tests.")
