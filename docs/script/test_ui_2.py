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
        await pg.evaluate("""()=>{localStorage.clear();localStorage.setItem('qfc.index', JSON.stringify({ids:['ptest'], current:'ptest'}));
        localStorage.setItem('qfc.p.ptest', JSON.stringify({id:'ptest', name:'Linda', created:Date.now(), rev:0}));}""")
        await pg.reload(); await pg.wait_for_timeout(800)
        await pg.click('[data-action="toggle-ch"][data-v="8"]'); await pg.wait_for_timeout(300)
        print('badge solo aggiuntive', await pg.inner_text('.badge'))
        await pg.click('[data-action="set-count"][data-v="all"]'); await pg.wait_for_timeout(200)
        await pg.click('[data-action="start"]'); await pg.wait_for_timeout(500)
        print('chip domanda', await pg.inner_text('.q-chip'), '|', await pg.inner_text('.q-text'))
        await pg.screenshot(path='/opt/data/cache/scratch/domagg_test/quiz.png')
        # simulazione esame
        await pg.goto(U); await pg.wait_for_timeout(600)
        await pg.click('[data-action="exam-start"]'); await pg.wait_for_timeout(300)
        btns = await pg.query_selector_all('.modal button, [role=dialog] button')
        for x in btns:
            if (await x.inner_text()).strip() == 'Inizia':
                await x.click(); break
        await pg.wait_for_timeout(500)
        ex = await pg.evaluate("""()=>{var k=Object.keys(localStorage).find(k=>k.startsWith('qfc.exam.'));var e=JSON.parse(localStorage.getItem(k));
          var by={};window.QUIZ_DATA.forEach(q=>by[q.id]=q);var c={};e.items.forEach(it=>{var q=by[it.id];c[q.c]=(c[q.c]||0)+1});return [e.items.length,c];}""")
        print('esame', ex)
        print('errors', errs)
        await b.close()
asyncio.run(main())
