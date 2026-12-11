"""Test: la home non ha più la card "Quiz fatto in aula" e il quiz parte.
Serve il sito in locale: python3 -m http.server 8765 --bind 127.0.0.1 (dentro public/)."""
import asyncio
from playwright.async_api import async_playwright
U = 'http://127.0.0.1:8765/'
OUT = '/opt/data/cache/scratch/home_senza_aula.png'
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
        body = await pg.inner_text('body')
        print('card aula presente:', await pg.query_selector('.aula-card') is not None, '| testo "in aula":', 'in aula' in body.lower())
        print('domande totali in home:', '513' in body)
        await pg.screenshot(path=OUT, full_page=True)
        await pg.click('[data-action="start"]'); await pg.wait_for_timeout(500)
        print('quiz avviato:', await pg.query_selector('.q-text') is not None)
        print('errori pagina:', errs)
        await b.close()
asyncio.run(main())
