"""Exercise device storage and manual import in a disposable, offline Chromium profile."""
import os
from pathlib import Path
from playwright.sync_api import sync_playwright
bundle = Path(__file__).resolve().parents[1] / 'build' / 'Blood.html'
with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'))
    tab = browser.new_page(offline=True, viewport={'width':390,'height':844})
    tab.set_default_timeout(7000)
    errors=[]
    tab.on('pageerror',lambda e:errors.append(str(e)))
    tab.on('dialog',lambda d:d.accept())
    tab.goto(bundle.as_uri())
    def wait(expr):
        for _ in range(100):
            if tab.evaluate(expr):
                return
            tab.wait_for_timeout(100)
        raise AssertionError((expr, errors))
    def press(name):
        tab.locator('#device').get_by_role('button',name=name,exact=True).click()
    ready="!!frame && frame.nodes.length>3"
    wait(ready)
    tab.evaluate("localStorage.setItem('unrelated.project','leave it alone')")
    tab.evaluate("settings()")
    press('Training and renewal dates')
    tab.get_by_label('Credential',exact=True).fill("SIM course")
    tab.get_by_label('Renewal date').fill("2030-12-21")
    press('Save renewal')
    with tab.expect_download() as saved:
        press('Add to calendar')
    assert 'DTSTART;VALUE=DATE:20301221' in saved.value.path().read_text()
    press('Close')
    tab.evaluate("facilityNote('SIM-99')")
    tab.get_by_label('Passphrase').fill('example test phrase only')
    tab.get_by_label('Note · up to 160 characters').fill('Synthetic access memo')
    press('Save and lock')
    wait('!device.open')
    assert 'Synthetic access memo' not in tab.evaluate("JSON.stringify(localStorage)")
    tab.evaluate("facilityNote('SIM-99')")
    tab.get_by_label('Passphrase').fill('example test phrase only')
    press('Unlock saved note')
    wait("panel.querySelector('input[type=text]').value==='Synthetic access memo'")
    press('Close')
    tab.evaluate("""async()=>{
      const doc=await PDFLib.PDFDocument.create()
      doc.setTitle('July 2026 Protocol Manual - synthetic test')
      for(let page=0;page<183;page++) doc.addPage()
      const buffer=await doc.save()
      await manualDocument(buffer)
      await storeValue(manualKey,'put',buffer)
      await manualPanel(1)
    }""")
    with tab.expect_download() as saved:
        press('Open saved pages 1–4')
    assert saved.value.path().read_bytes().startswith(b'%PDF')
    press('Close')
    tab.evaluate("""()=>{
      send('guide:open');send('dir:open');send('dir:coordinates','36.153499,-115.204046')
    }""")
    assert tab.evaluate("JSON.parse(state).guide.latitude")== '36.153499'
    assert '36.153499' not in tab.evaluate('localStorage.getItem(key)')
    assert '36.153499' not in tab.evaluate("call({state,act:'archive:export',value:'',index:0,now:Date.now(),width,resource:'',payload:''}).content")
    tab.evaluate("""async()=>{
      const raw=JSON.parse(state)
      raw.c.title='Big draft test'
      raw.fields[3]='Z'.repeat(1650000)
      await persistSession(JSON.stringify(raw))
    }""")
    assert tab.evaluate("localStorage.getItem(key).startsWith(pointer)")
    tab.reload()
    wait(ready)
    assert tab.evaluate("JSON.parse(state).c.title==='Big draft test'")
    assert tab.evaluate("JSON.parse(state).fields[3].length") == 1650000
    wait("!writing")
    tab.evaluate("settings()")
    press('Clear local data…')
    tab.get_by_label('Type CLEAR to continue').fill('CLEAR')
    with tab.expect_navigation():
        press('Delete local Blood data')
    wait(ready)
    assert tab.evaluate("localStorage.getItem('unrelated.project')")=='leave it alone'
    assert tab.evaluate("JSON.parse(state).c.title")==''
    assert tab.evaluate('JSON.parse(state).c.events.length')==0
    assert tab.evaluate("storeValue('renewals')") is None
    assert not errors, errors
    browser.close()
    print('Renewal export, private notes, offline PDF excerpts, coordinate isolation, large sessions and scoped reset passed.')
