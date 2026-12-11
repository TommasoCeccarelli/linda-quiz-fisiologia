import asyncio
from playwright.async_api import async_playwright
U = 'http://127.0.0.1:8765/'
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        pg = await b.new_page(viewport={'width': 420, 'height': 900})
        errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(U)
        await pg.evaluate("""()=>{localStorage.setItem('qfc.index', JSON.stringify({ids:['ptest'], current:'ptest'}));
        localStorage.setItem('qfc.p.ptest', JSON.stringify({id:'ptest', name:'Linda', created:Date.now(), rev:0}));}""")
        await pg.reload(); await pg.wait_for_timeout(800)
        await pg.click('[data-v="noextra"]'); await pg.wait_for_timeout(300)
        print('badge', await pg.inner_text('.badge'))
        print('noextra on', await pg.get_attribute('[data-v="noextra"]', 'aria-pressed'))
        print('extra chip', await pg.inner_text('[data-action="toggle-ch"][data-v="8"]'))
        el = await pg.query_selector('.ch-pick')
        await el.screenshot(path='/opt/data/cache/scratch/domagg_test/pick.png')
        await pg.click('[data-v="set-count"]') if False else None
        await pg.click('[data-action="set-count"][data-v="all"]'); await pg.wait_for_timeout(200)
        await pg.click('[data-action="start"]'); await pg.wait_for_timeout(500)
        # pool check via app: count chips text in quiz meta over all questions is heavy; check pool by JS
        print('quiz label/progress', (await pg.inner_text('body'))[:200].replace('\n', ' | '))
        # only-extra chapter
        await pg.goto(U); await pg.wait_for_timeout(600)
        await pg.click('[data-action="toggle-ch"][data-v="8"]'); await pg.wait_for_timeout(300)
        print('badge solo aggiuntive', await pg.inner_text('.badge'))
        await pg.click('[data-action="start"]'); await pg.wait_for_timeout(500)
        print('chip domanda', await pg.inner_text('.q-chip'))
        print('errors', errs)
        await b.close()
asyncio.run(main())
